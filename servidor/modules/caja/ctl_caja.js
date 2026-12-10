import { pool, transaccion } from '../../db/bd_conexion.js';
import { ErrorApi } from '../../utils/utl_errores.js';
import { ipCliente } from '../../utils/utl_peticion.js';
import { sucursalDeConsulta } from '../../utils/utl_sucursalesAcceso.js';
import { texto, textoLargo } from '../../utils/utl_validacion.js';
import * as sql from './sql_caja.js';
import { formasPago } from '../ventas/sql_ventas.js';

// Turnos de caja. Cada usuario abre un turno en una caja de la sucursal de su sesión (caja.operar):
// con él vende, registra entradas y salidas de efectivo (caja.movimientos) y al final lo cierra
// contando el efectivo. El cierre es a ciegas: el cajero no ve el efectivo esperado hasta cerrar;
// quien tiene caja.supervisar lo ve siempre, consulta todos los turnos y puede cerrar el de otro.

const PATRON_FECHA = /^\d{4}-\d{2}-\d{2}$/;
function errorCampos(estado, campos, mensaje = 'Revisa los campos marcados.') {
  return new ErrorApi(estado, mensaje, { campos, campo: Object.keys(campos)[0] });
}
const leerId = (v, mensaje = 'El turno no existe.') => {
  const n = Number(v);
  if (!Number.isInteger(n) || n <= 0) throw new ErrorApi(404, mensaje);
  return n;
};
const dinero = (v) => {
  const n = v === '' || v === null || v === undefined ? NaN : Number(v);
  return Number.isFinite(n) && n >= 0 && n < 1e10 && Math.abs(Math.round(n * 100) - n * 100) < 1e-6 ? n : null;
};
const bitacora = (c, req, accion, tabla, idRegistro, antes, despues) =>
  c.query(
    `INSERT INTO tbl_bitacora (id_usuario, id_sucursal, accion, tabla, id_registro, datos_antes, datos_despues, ip)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [req.usuario.id, req.sesion.idSucursal, accion, tabla, idRegistro, antes ?? null, despues ?? null, ipCliente(req)],
  );
const supervisa = (req) => req.usuario.permisos.has('caja.supervisar');

// Detalle de un turno. El efectivo esperado se muestra si el turno está cerrado o a un supervisor.
async function detalle(c, req, id) {
  const turno = await sql.obtenerTurno(c, id);
  if (!turno) return null;
  const verEsperado = turno.estado === 'cerrado' || supervisa(req);
  // En secuencia: c puede ser el cliente de una transacción (una consulta a la vez por conexión).
  const movimientos = await sql.movimientos(c, id);
  const cobros = await sql.cobrosPorForma(c, id);
  const efectivo = verEsperado ? await sql.efectivo(c, id) : null;
  return { ...turno, movimientos, cobros, efectivo };
}

// GET /api/caja  →  { turno, cajas }
// turno: el turno abierto del usuario (con su detalle) o null; cajas: las de la sucursal de la sesión.
export async function estado(req, res) {
  const abierto = await sql.turnoAbiertoDeUsuario(pool, req.usuario.id);
  const [turno, cajas, formas] = await Promise.all([abierto ? detalle(pool, req, abierto.id) : null, sql.cajasDeSucursal(pool, req.sesion.idSucursal), formasPago(pool)]);
  res.json({ turno, cajas, formasPago: formas });
}

// GET /api/caja/turnos?idSucursal&estado&desde&hasta&pagina  →  { turnos, total, pagina, porPagina, idSucursal, sucursales }
// Sin caja.supervisar solo se ven los turnos propios.
export async function listar(req, res) {
  const q = req.query;
  const { idSucursal, sucursales } = await sucursalDeConsulta(pool, req);
  const estadoTurno = ['abierto', 'cerrado'].includes(q.estado) ? q.estado : '';
  const fecha = (v) => (typeof v === 'string' && PATRON_FECHA.test(v) && !Number.isNaN(Date.parse(v)) ? v : '');
  const pagina = Math.max(1, Number.parseInt(q.pagina, 10) || 1);
  const porPagina = 50;
  const r = await sql.listarTurnos(pool, {
    idSucursal,
    estado: estadoTurno,
    idUsuario: supervisa(req) ? null : req.usuario.id,
    desde: fecha(q.desde),
    hasta: fecha(q.hasta),
    limite: porPagina,
    desplazamiento: (pagina - 1) * porPagina,
  });
  res.json({ ...r, pagina, porPagina, idSucursal, sucursales });
}

// GET /api/caja/turnos/:id  →  { turno: { ..., movimientos, cobros, efectivo } }
export async function obtener(req, res) {
  const turno = await detalle(pool, req, leerId(req.params.id));
  if (!turno || (turno.idUsuario !== req.usuario.id && !supervisa(req))) throw new ErrorApi(404, 'El turno no existe.');
  req.query.idSucursal = String(turno.idSucursal);
  await sucursalDeConsulta(pool, req);
  res.json({ turno });
}

// POST /api/caja/turnos  { idCaja, montoInicial, observacion? }  →  201 { turno }
export async function abrir(req, res) {
  const b = req.body ?? {};
  const idCaja = Number(b.idCaja);
  const montoInicial = dinero(b.montoInicial ?? 0);
  const observacion = textoLargo(b.observacion);
  const campos = {};
  if (!Number.isInteger(idCaja) || idCaja <= 0) campos.idCaja = 'Elige la caja.';
  if (montoInicial === null) campos.montoInicial = 'Indica el efectivo con que empieza (0 o más, hasta 2 decimales).';
  if (observacion.length > 500) campos.observacion = 'La nota no puede pasar de 500 caracteres.';
  if (Object.keys(campos).length) throw errorCampos(400, campos);

  const turno = await transaccion(async (c) => {
    const cj = await sql.caja(c, idCaja);
    if (!cj || cj.idSucursal !== req.sesion.idSucursal) throw errorCampos(400, { idCaja: 'Esa caja no es de la sucursal de tu sesión.' });
    if (!cj.activo) throw errorCampos(400, { idCaja: `«${cj.nombre}» está desactivada.` });
    const propio = await sql.turnoAbiertoDeUsuario(c, req.usuario.id);
    if (propio) throw new ErrorApi(409, `Ya tienes abierto el turno ${propio.folio} en «${propio.caja}» (${propio.sucursal}): ciérralo antes.`, { codigo: 'turno_propio' });
    const ocupada = (await sql.cajasDeSucursal(c, cj.idSucursal)).find((x) => x.id === cj.id && x.idTurno);
    if (ocupada) throw errorCampos(409, { idCaja: `«${cj.nombre}» ya la está atendiendo ${ocupada.usuarioTurno}.` });
    const id = await sql.abrirTurno(c, { idCaja, idUsuario: req.usuario.id, montoInicial, observacion });
    await bitacora(c, req, 'turno_abierto', 'tbl_cajas_turnos', id, null, { caja: cj.nombre, montoInicial });
    return detalle(c, req, id);
  });
  res.status(201).json({ turno });
}

// Abre el turno para registrar algo: abierto, de la sucursal de la sesión y propio (o supervisor).
async function turnoAbierto(c, req) {
  const turno = await sql.bloquearTurno(c, leerId(req.params.id));
  if (!turno || (turno.idUsuario !== req.usuario.id && !supervisa(req))) throw new ErrorApi(404, 'El turno no existe.');
  if (turno.estado !== 'abierto') throw new ErrorApi(400, `El turno ${turno.folio} ya está cerrado.`, { codigo: 'turno_cerrado' });
  if (turno.idSucursal !== req.sesion.idSucursal) throw new ErrorApi(400, `El turno es de «${turno.sucursal}»: inicia sesión en esa sucursal.`, { codigo: 'otra_sucursal' });
  return turno;
}

// POST /api/caja/turnos/:id/movimientos  { tipo: 'entrada'|'salida', concepto, monto }  →  201 { turno }   (caja.movimientos)
export async function registrarMovimiento(req, res) {
  const b = req.body ?? {};
  const v = { tipo: b.tipo, concepto: texto(b.concepto), monto: dinero(b.monto) };
  const campos = {};
  if (!['entrada', 'salida'].includes(v.tipo)) campos.tipo = 'Indica si entra o sale efectivo.';
  if (!v.concepto) campos.concepto = 'Indica el motivo.';
  else if (v.concepto.length > 120) campos.concepto = 'El motivo no puede pasar de 120 caracteres.';
  if (!v.monto) campos.monto = 'Indica el monto (mayor que 0, hasta 2 decimales).';
  if (Object.keys(campos).length) throw errorCampos(400, campos);
  const turno = await transaccion(async (c) => {
    const t = await turnoAbierto(c, req);
    const id = await sql.registrarMovimiento(c, { idTurno: t.id, ...v, idUsuario: req.usuario.id });
    await bitacora(c, req, `caja_${v.tipo}`, 'tbl_cajas_movimientos', id, null, { turno: t.folio, ...v });
    return detalle(c, req, t.id);
  });
  res.status(201).json({ turno });
}

// POST /api/caja/turnos/:id/cerrar  { montoContado, observacion? }  →  { turno }
// Lo cierra quien lo abrió o un supervisor. No se cierra con ventas en proceso.
export async function cerrar(req, res) {
  const montoContado = dinero(req.body?.montoContado);
  const observacion = textoLargo(req.body?.observacion);
  const campos = {};
  if (montoContado === null) campos.montoContado = 'Indica el efectivo contado (0 o más, hasta 2 decimales).';
  if (observacion.length > 500) campos.observacion = 'La nota no puede pasar de 500 caracteres.';
  if (Object.keys(campos).length) throw errorCampos(400, campos);
  const turno = await transaccion(async (c) => {
    const t = await turnoAbierto(c, req);
    if (t.idUsuario !== req.usuario.id && !observacion) throw errorCampos(400, { observacion: `Indica por qué cierras el turno de ${t.usuario}.` });
    const enProceso = await sql.ventasEnProceso(c, t.id);
    if (enProceso) throw new ErrorApi(400, `Hay ${enProceso === 1 ? 'una venta' : `${enProceso} ventas`} sin terminar en este turno: termínalas o anúlalas antes de cerrar.`, { codigo: 'ventas_en_proceso' });
    await sql.cerrarTurno(c, t.id, { montoContado, observacion, idUsuario: req.usuario.id });
    const cerrado = await detalle(c, req, t.id);
    await bitacora(c, req, 'turno_cerrado', 'tbl_cajas_turnos', t.id, { estado: 'abierto' }, { estado: 'cerrado', montoContado, montoEsperado: cerrado.montoEsperado, diferencia: cerrado.diferencia });
    return cerrado;
  });
  res.json({ turno });
}
