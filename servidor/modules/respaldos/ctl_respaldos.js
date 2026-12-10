import { pool, transaccion } from '../../db/bd_conexion.js';
import { ErrorApi } from '../../utils/utl_errores.js';
import { ipCliente } from '../../utils/utl_peticion.js';
import { MAX_CONTRASENA } from '../../utils/utl_contrasena.js';
import {
  crearOrden, estadoServicio, leerOrden, leerRegistro, listarOrdenes, listarRespaldos, mantenimiento, rutaRespaldo,
} from '../../utils/utl_respaldos.js';
import { cerrarSesion, registrarFallo } from '../auth/sql_auth.js';
import * as sql from './sql_respaldos.js';

const PALABRA_RESTAURAR = 'RESTAURAR';
const PATRON_ANTERIOR = /^[A-Za-z0-9_]+_anterior_\d{8}_\d{6}$/;

const bitacora = (req, accion, datos) =>
  sql.registrarBitacora(pool, {
    idUsuario: req.usuario.id, idSucursal: req.usuario.idSucursal, accion, datos, ip: ipCliente(req),
  });

// El servicio debe estar funcionando y sin otra orden en curso.
async function revisarServicio({ tipoOcupado } = {}) {
  const servicio = await estadoServicio();
  if (!servicio.activo) {
    throw new ErrorApi(409, 'El servicio de respaldos no está funcionando. Revisa el contenedor «respaldo» en el servidor.', {
      codigo: 'servicio_detenido',
    });
  }
  const ocupada = (await listarOrdenes(50)).find(
    (o) => (o.estado === 'pendiente' || o.estado === 'en_curso') && (!tipoOcupado || tipoOcupado.includes(o.tipo)),
  );
  if (ocupada) {
    throw new ErrorApi(409, 'Ya hay una operación de respaldo en curso. Espera a que termine.', { codigo: 'ocupado' });
  }
}

async function respaldoExistente(archivo) {
  const ruta = await rutaRespaldo(archivo);
  if (!ruta) throw new ErrorApi(404, 'No existe ese respaldo. Actualiza la lista.');
  return ruta;
}

// ---------------------------------------------------------------------------
// GET /api/respaldos → { servicio, carpeta, respaldos, ordenes, anteriores, registro, ultimaDescarga }
// ---------------------------------------------------------------------------
export async function estado(_req, res) {
  const [servicio, { carpeta, respaldos }, ordenes, registro, anteriores, ultimaDescarga] = await Promise.all([
    estadoServicio(), listarRespaldos(), listarOrdenes(), leerRegistro(), sql.listarAnteriores(pool), sql.ultimaDescarga(pool),
  ]);
  res.json({ servicio, carpeta, respaldos, ordenes, anteriores, registro, ultimaDescarga });
}

// ---------------------------------------------------------------------------
// POST /api/respaldos → 202 { orden }   Respaldar ahora (lo ejecuta el servicio)
// ---------------------------------------------------------------------------
export async function respaldarAhora(req, res) {
  await revisarServicio();
  const orden = await crearOrden({ tipo: 'respaldo', usuario: req.usuario, ip: ipCliente(req) });
  await bitacora(req, 'respaldo_solicitado', { orden: orden.id });
  res.status(202).json({ orden });
}

// ---------------------------------------------------------------------------
// POST /api/respaldos/:archivo/verificar → 202 { orden }
// ---------------------------------------------------------------------------
export async function verificar(req, res) {
  await respaldoExistente(req.params.archivo);
  await revisarServicio();
  const orden = await crearOrden({ tipo: 'verificar', archivo: req.params.archivo, usuario: req.usuario, ip: ipCliente(req) });
  res.status(202).json({ orden });
}

// ---------------------------------------------------------------------------
// GET /api/respaldos/:archivo/descargar → el archivo .dump
// Se anota en la bitácora solo si el archivo se envió completo: la pantalla muestra la
// última descarga como la última copia fuera del servidor.
// ---------------------------------------------------------------------------
export async function descargar(req, res) {
  const ruta = await respaldoExistente(req.params.archivo);
  const enviado = await new Promise((resolver, rechazar) => {
    res.download(ruta, req.params.archivo, { dotfiles: 'deny' }, (err) => {
      if (err && !res.headersSent) rechazar(err);
      else resolver(!err);
    });
  });
  if (enviado) await bitacora(req, 'respaldo_descargado', { archivo: req.params.archivo });
}

// ---------------------------------------------------------------------------
// POST /api/respaldos/:archivo/restaurar { contrasena, motivo, confirmacion: 'RESTAURAR' } → 202 { orden }
// Pide la contraseña otra vez: una sesión abierta en un equipo descuidado no basta para
// regresar todo el sistema. Una contraseña incorrecta cuenta como intento fallido.
// A partir de aquí el sistema queda en mantenimiento hasta que el servicio termina.
// ---------------------------------------------------------------------------
export async function restaurar(req, res) {
  const { archivo } = req.params;
  const contrasena = typeof req.body?.contrasena === 'string' ? req.body.contrasena : '';
  const motivo = typeof req.body?.motivo === 'string' ? req.body.motivo.trim() : '';
  const confirmacion = typeof req.body?.confirmacion === 'string' ? req.body.confirmacion.trim() : '';

  if (motivo.length < 5) throw new ErrorApi(400, 'Explica el motivo de la restauración.', { campo: 'motivo' });
  if (motivo.length > 500) throw new ErrorApi(400, 'El motivo no puede tener más de 500 caracteres.', { campo: 'motivo' });
  if (!contrasena) throw new ErrorApi(400, 'Escribe tu contraseña.', { campo: 'contrasena' });
  if (confirmacion !== PALABRA_RESTAURAR) {
    throw new ErrorApi(400, `Escribe ${PALABRA_RESTAURAR} para confirmar.`, { campo: 'confirmacion' });
  }
  await respaldoExistente(archivo);
  await revisarServicio();

  const ip = ipCliente(req);
  const resultado = await transaccion(async (c) => {
    const ok = await sql.contrasenaCorrecta(c, req.usuario.id, contrasena.slice(0, MAX_CONTRASENA));
    const datos = { archivo, motivo };
    if (!ok) {
      const fallo = await registrarFallo(c, req.usuario.id);
      await sql.registrarBitacora(c, {
        idUsuario: req.usuario.id, idSucursal: req.usuario.idSucursal, ip,
        accion: fallo.bloqueado ? 'usuario_bloqueado' : 'restauracion_fallida', datos: { ...datos, motivoFallo: 'contrasena' },
      });
      if (fallo.bloqueado) {
        await cerrarSesion(c, req.sesion.id);
        return { error: new ErrorApi(423, 'Demasiados intentos fallidos. El usuario está bloqueado.') };
      }
      return { error: new ErrorApi(400, 'La contraseña no es correcta.', { campo: 'contrasena' }) };
    }
    await sql.registrarBitacora(c, {
      idUsuario: req.usuario.id, idSucursal: req.usuario.idSucursal, ip, accion: 'restauracion_solicitada', datos,
    });
    return {};
  });
  if (resultado.error) throw resultado.error;

  const orden = await crearOrden({ tipo: 'restaurar', archivo, usuario: req.usuario, ip, motivo });
  res.status(202).json({ orden });
}

// ---------------------------------------------------------------------------
// DELETE /api/respaldos/anteriores/:nombre → 204
// ---------------------------------------------------------------------------
export async function borrarAnterior(req, res) {
  const { nombre } = req.params;
  const actual = await sql.baseActual(pool);
  if (!PATRON_ANTERIOR.test(nombre) || !nombre.startsWith(`${actual}_anterior_`)) {
    throw new ErrorApi(400, 'Solo se pueden borrar las bases anteriores que deja una restauración.');
  }
  if (!(await sql.listarAnteriores(pool)).some((b) => b.nombre === nombre)) {
    throw new ErrorApi(404, 'Esa base ya no existe. Actualiza la lista.');
  }
  await sql.borrarBase(pool, nombre);
  await bitacora(req, 'base_anterior_borrada', { base: nombre });
  res.status(204).end();
}

// ---------------------------------------------------------------------------
// GET /api/mantenimiento[?orden=<id>] → { activo, orden, resultado }   (pública, no usa la base)
// El frontend la consulta mientras dura el mantenimiento. Con ?orden devuelve también cómo
// terminó esa orden (para quien pidió la restauración).
// ---------------------------------------------------------------------------
export async function estadoMantenimiento(req, res) {
  const m = await mantenimiento();
  const resultado = typeof req.query.orden === 'string' ? await leerOrden(req.query.orden) : null;
  res.json({
    activo: m.activo,
    orden: m.orden && { archivo: m.orden.archivo, usuario: m.orden.usuario, solicitada: m.orden.solicitada, estado: m.orden.estado },
    resultado: resultado && { estado: resultado.estado, mensaje: resultado.mensaje, fin: resultado.fin },
  });
}
