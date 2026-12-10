import { pool, transaccion } from '../../db/bd_conexion.js';
import { ErrorApi } from '../../utils/utl_errores.js';
import { generarToken, hashToken, ponerRestante } from '../../utils/utl_token.js';
import { ipCliente } from '../../utils/utl_peticion.js';
import { MAX_CONTRASENA, problemaContrasena } from '../../utils/utl_contrasena.js';
import * as sql from './sql_auth.js';

const MENSAJE_CREDENCIALES = 'El usuario o la contraseña no son correctos.';

const texto = (valor) => (typeof valor === 'string' ? valor : '');

function bloqueado(minutos) {
  const tiempo = minutos === 1 ? '1 minuto' : `${minutos} minutos`;
  return new ErrorApi(423, `Demasiados intentos fallidos. El usuario está bloqueado; inténtalo de nuevo en ${tiempo}.`);
}

// Crea la sesión y arma la respuesta que reciben login y cambiar-contrasena.
async function abrirSesion(c, req, idUsuario, idSucursal) {
  const token = generarToken();
  const sesion = await sql.crearSesion(c, {
    idUsuario,
    idSucursal,
    tokenHash: hashToken(token),
    ip: ipCliente(req),
    dispositivo: (req.get('user-agent') ?? '').slice(0, 200) || null,
  });
  const usuario = await sql.obtenerPerfil(c, idUsuario, idSucursal);
  return { token, expiraEn: sesion.expira_en, usuario };
}

// ---------------------------------------------------------------------------
// POST /api/auth/login  { usuario, contrasena }  →  { token, expiraEn, usuario }
// ---------------------------------------------------------------------------
export async function login(req, res) {
  const usuario = texto(req.body?.usuario).trim();
  const contrasena = texto(req.body?.contrasena);
  if (!usuario || !contrasena) throw new ErrorApi(400, 'Escribe el usuario y la contraseña.');
  if (usuario.length > 40 || contrasena.length > MAX_CONTRASENA) throw new ErrorApi(401, MENSAJE_CREDENCIALES);
  const ip = ipCliente(req);

  // La transacción devuelve el error en lugar de lanzarlo: así el contador de fallos,
  // el bloqueo y la bitácora se guardan (COMMIT) aunque la respuesta sea un error.
  const resultado = await transaccion(async (c) => {
    const u = await sql.buscarUsuarioLogin(c, usuario, contrasena);

    if (!u) {
      await sql.simularVerificacion(c, contrasena);
      await sql.registrarBitacora(c, { accion: 'login_fallido', datos: { usuario, motivo: 'no_existe' }, ip });
      return { error: new ErrorApi(401, MENSAJE_CREDENCIALES) };
    }

    const bitacora = (accion, motivo) =>
      sql.registrarBitacora(c, { idUsuario: u.id, idSucursal: u.id_sucursal, accion, datos: motivo && { motivo }, ip });

    // Bloqueado: no se revisa la contraseña, para que no se pueda seguir probando durante el bloqueo.
    if (u.bloqueado) {
      await bitacora('login_fallido', 'bloqueado');
      return { error: bloqueado(u.minutos_bloqueo) };
    }

    if (!u.contrasena_ok) {
      const fallo = await sql.registrarFallo(c, u.id);
      await bitacora(fallo.bloqueado ? 'usuario_bloqueado' : 'login_fallido', 'contrasena');
      return { error: fallo.bloqueado ? bloqueado(fallo.minutos) : new ErrorApi(401, MENSAJE_CREDENCIALES) };
    }

    // Con la contraseña correcta ya se puede explicar por qué no entra.
    if (!u.activo) {
      await bitacora('login_fallido', 'inactivo');
      return { error: new ErrorApi(403, 'El usuario está desactivado. Consulta con el administrador.') };
    }
    if (!u.sucursal_activa) {
      await bitacora('login_fallido', 'sucursal_inactiva');
      return { error: new ErrorApi(403, 'La sucursal asignada al usuario está desactivada.') };
    }

    await sql.registrarAcceso(c, u.id);
    await bitacora('login');
    return abrirSesion(c, req, u.id, u.id_sucursal);
  });

  if (resultado.error) throw resultado.error;
  ponerRestante(res, resultado.expiraEn);
  res.json(resultado);
}

// ---------------------------------------------------------------------------
// GET /api/auth/sesion  →  { expiraEn, usuario }
// Para validar la sesión al recargar la página y refrescar permisos.
// ---------------------------------------------------------------------------
export async function sesion(req, res) {
  const usuario = await sql.obtenerPerfil(pool, req.usuario.id, req.sesion.idSucursal);
  res.json({ expiraEn: req.sesion.expiraEn, usuario });
}

// ---------------------------------------------------------------------------
// POST /api/auth/logout  →  204
// ---------------------------------------------------------------------------
export async function logout(req, res) {
  await transaccion(async (c) => {
    await sql.cerrarSesion(c, req.sesion.id);
    await sql.registrarBitacora(c, {
      idUsuario: req.usuario.id, idSucursal: req.sesion.idSucursal, accion: 'logout', ip: ipCliente(req),
    });
  });
  res.status(204).end();
}

// ---------------------------------------------------------------------------
// POST /api/auth/cambiar-contrasena  { contrasenaActual, contrasenaNueva }  →  { token, expiraEn, usuario }
// El cambio cierra todas las sesiones del usuario (también en otros equipos) y abre una nueva:
// el frontend debe reemplazar el token guardado por el que devuelve esta ruta.
// ---------------------------------------------------------------------------
export async function cambiarContrasena(req, res) {
  const actual = texto(req.body?.contrasenaActual);
  const nueva = texto(req.body?.contrasenaNueva);
  const { id: idUsuario, usuario } = req.usuario;
  const idSucursal = req.sesion.idSucursal;
  const ip = ipCliente(req);

  if (!actual || !nueva) throw new ErrorApi(400, 'Escribe la contraseña actual y la nueva.');
  const problema = problemaContrasena(nueva, usuario, 'La contraseña nueva');
  if (problema) throw new ErrorApi(400, problema, { campo: 'contrasenaNueva' });

  const resultado = await transaccion(async (c) => {
    const v = await sql.verificarContrasenas(c, idUsuario, actual.slice(0, MAX_CONTRASENA), nueva);

    // La contraseña actual incorrecta cuenta como intento fallido: quien tenga un token robado
    // no puede usar esta ruta para adivinar la contraseña. Al bloquearse se cierra la sesión.
    // Responde 400 (no 401) para que el frontend no lo confunda con una sesión vencida.
    if (!v.actual_ok) {
      const fallo = await sql.registrarFallo(c, idUsuario);
      await sql.registrarBitacora(c, {
        idUsuario, idSucursal, accion: fallo.bloqueado ? 'usuario_bloqueado' : 'cambio_contrasena_fallido',
        datos: { motivo: 'contrasena_actual' }, ip,
      });
      if (fallo.bloqueado) {
        await sql.cerrarSesion(c, req.sesion.id);
        return { error: bloqueado(fallo.minutos) };
      }
      return { error: new ErrorApi(400, 'La contraseña actual no es correcta.', { campo: 'contrasenaActual' }) };
    }
    if (v.nueva_igual) {
      return { error: new ErrorApi(400, 'La contraseña nueva debe ser distinta de la actual.', { campo: 'contrasenaNueva' }) };
    }

    await sql.guardarContrasena(c, idUsuario, nueva);
    await sql.registrarBitacora(c, { idUsuario, idSucursal, accion: 'cambio_contrasena', ip });
    return abrirSesion(c, req, idUsuario, idSucursal);
  });

  if (resultado.error) throw resultado.error;
  ponerRestante(res, resultado.expiraEn);
  res.json(resultado);
}
