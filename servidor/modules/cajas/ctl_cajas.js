import { pool, transaccion } from '../../db/bd_conexion.js';
import { ErrorApi } from '../../utils/utl_errores.js';
import { ipCliente } from '../../utils/utl_peticion.js';
import { texto } from '../../utils/utl_validacion.js';
import * as sql from './sql_cajas.js';

// Cajas de cada sucursal (= puntos de emisión del SAR) y la numeración de sus documentos.
// Reglas:
//   - Nombre y punto de emisión no se repiten dentro de la sucursal.
//   - El punto de emisión no cambia si la caja ya emitió documentos.
//   - Una caja con un turno abierto no se desactiva.
//   - Al crear una caja se le crea la numeración de «Ticket interno» (no fiscal) para que pueda vender.
//   - Numeración: una activa por caja y tipo de documento. Los documentos fiscales exigen CAI y fecha
//     límite de emisión. Los rangos de una caja y tipo no comparten números. Registrar un rango nuevo
//     cuando ya hay uno activo exige reemplazarlo (el anterior queda inactivo). Un rango ya usado no se
//     edita ni se borra: solo se desactiva.

const PATRON_PUNTO = /^\d{3}$/;
const PATRON_CAI = /^[A-Z0-9]+(-[A-Z0-9]+)+$/; // grupos de letras y números separados por guiones
const PATRON_FECHA = /^\d{4}-\d{2}-\d{2}$/;
const MAXIMO_CORRELATIVO = 99_999_999; // el correlativo se imprime con 8 dígitos

function errorCampos(estado, campos, mensaje = 'Revisa los campos marcados.') {
  return new ErrorApi(estado, mensaje, { campos, campo: Object.keys(campos)[0] });
}

const leerId = (v, mensaje = 'La caja no existe.') => {
  const n = Number(v);
  if (!Number.isInteger(n) || n <= 0) throw new ErrorApi(404, mensaje);
  return n;
};

const bitacora = (c, req, accion, tabla, idRegistro, antes, despues) =>
  sql.registrarBitacora(c, { idActor: req.usuario.id, idSucursal: req.usuario.idSucursal, accion, tabla, idRegistro, antes, despues, ip: ipCliente(req) });

// Cajas de la sucursal con los tipos de documento (para registrar numeraciones).
async function respuesta(c, idSucursal, extra = {}) {
  const [cajas, tipos] = await Promise.all([sql.listarCajas(c, idSucursal), sql.tiposDocumento(c)]);
  return { cajas, tiposDocumento: tipos, ...extra };
}

// GET /api/cajas?idSucursal=  →  { cajas, tiposDocumento }
export async function listar(req, res) {
  const idSucursal = leerId(req.query.idSucursal, 'La sucursal no existe.');
  if (!(await sql.obtenerSucursalBasica(pool, idSucursal))) throw new ErrorApi(404, 'La sucursal no existe.');
  res.json(await respuesta(pool, idSucursal));
}

function validarCaja(cuerpo, { creando }) {
  const v = { nombre: texto(cuerpo.nombre), puntoEmision: texto(cuerpo.puntoEmision), activo: creando ? true : cuerpo.activo };
  const campos = {};
  if (!v.nombre) campos.nombre = 'Indica el nombre de la caja.';
  else if (v.nombre.length > 40) campos.nombre = 'El nombre no puede pasar de 40 caracteres.';
  if (!v.puntoEmision) campos.puntoEmision = 'Indica el punto de emisión.';
  else if (!PATRON_PUNTO.test(v.puntoEmision)) campos.puntoEmision = 'Son 3 dígitos, por ejemplo 002.';
  if (typeof v.activo !== 'boolean') campos.activo = 'Indica si la caja queda activa o inactiva.';
  if (Object.keys(campos).length) throw errorCampos(400, campos);
  return v;
}

async function revisarRepetidos(c, idSucursal, v, idExcluir = null) {
  const r = await sql.buscarRepetidos(c, idSucursal, v, idExcluir);
  const campos = {};
  if (r.nombre) campos.nombre = 'Ya hay una caja con ese nombre en la sucursal.';
  if (r.puntoEmision) campos.puntoEmision = `«${r.puntoEmision}» ya usa el punto de emisión ${v.puntoEmision}.`;
  if (Object.keys(campos).length) throw errorCampos(409, campos, 'Hay datos que ya usa otra caja.');
}

// POST /api/cajas  { idSucursal, nombre, puntoEmision }  →  201 { cajas, tiposDocumento, caja }
export async function crear(req, res) {
  const cuerpo = req.body ?? {};
  const idSucursal = leerId(cuerpo.idSucursal, 'La sucursal no existe.');
  const v = validarCaja(cuerpo, { creando: true });
  const r = await transaccion(async (c) => {
    await c.query('LOCK TABLE tbl_cajas IN SHARE ROW EXCLUSIVE MODE');
    const sucursal = await sql.obtenerSucursalBasica(c, idSucursal);
    if (!sucursal) throw new ErrorApi(404, 'La sucursal no existe.');
    if (!sucursal.activo) throw new ErrorApi(400, `«${sucursal.nombre}» está inactiva: actívala antes de agregarle cajas.`);
    await revisarRepetidos(c, idSucursal, v);
    const id = await sql.crearCaja(c, idSucursal, v, req.usuario.id);
    await bitacora(c, req, 'caja_creada', 'tbl_cajas', id, null, { idSucursal, ...v });
    const ticket = (await sql.tiposDocumento(c)).find((t) => t.codigo === 'TICKET');
    if (ticket) {
      const idNum = await sql.crearNumeracion(c, id, { idDocumentoTipo: ticket.id, rangoInicial: 1, rangoFinal: MAXIMO_CORRELATIVO }, req.usuario.id);
      await bitacora(c, req, 'numeracion_creada', 'tbl_documentos_numeracion', idNum, null, { idCaja: id, documento: ticket.nombre, rangoInicial: 1, rangoFinal: MAXIMO_CORRELATIVO });
    }
    return respuesta(c, idSucursal, { caja: await sql.obtenerCaja(c, id) });
  });
  res.status(201).json(r);
}

// PATCH /api/cajas/:id  { nombre, puntoEmision, activo }  →  { cajas, tiposDocumento, caja }
export async function editar(req, res) {
  const id = leerId(req.params.id);
  const v = validarCaja(req.body ?? {}, { creando: false });
  const r = await transaccion(async (c) => {
    await c.query('LOCK TABLE tbl_cajas IN SHARE ROW EXCLUSIVE MODE');
    const actual = await sql.bloquearCaja(c, id);
    if (!actual) throw new ErrorApi(404, 'La caja no existe.');
    const campos = {};
    if (v.puntoEmision !== actual.puntoEmision && actual.documentos > 0) {
      campos.puntoEmision = 'La caja ya emitió documentos con este punto de emisión: no se puede cambiar.';
    }
    if (actual.activo && !v.activo && actual.turnoAbierto) {
      campos.activo = `Tiene un turno abierto (${actual.turnoAbierto.usuario}): ciérralo antes de desactivarla.`;
    }
    if (Object.keys(campos).length) throw errorCampos(400, campos);
    await revisarRepetidos(c, actual.idSucursal, v, id);
    const antes = { nombre: actual.nombre, puntoEmision: actual.puntoEmision, activo: actual.activo };
    const cambiados = Object.keys(antes).filter((k) => antes[k] !== v[k]);
    if (cambiados.length) {
      await sql.guardarCaja(c, id, v, req.usuario.id);
      await bitacora(
        c, req, 'caja_editada', 'tbl_cajas', id,
        Object.fromEntries(cambiados.map((k) => [k, antes[k]])),
        Object.fromEntries(cambiados.map((k) => [k, v[k]])),
      );
    }
    return respuesta(c, actual.idSucursal, { caja: await sql.obtenerCaja(c, id) });
  });
  res.json(r);
}

// ---- Numeración -----------------------------------------------------------------------
const entero = (v) => (v === '' || v == null ? NaN : Number(v));

function validarNumeracion(cuerpo, tipo) {
  const v = {
    idDocumentoTipo: tipo.id,
    cai: texto(cuerpo.cai).toUpperCase().replace(/\s/g, ''),
    rangoInicial: entero(cuerpo.rangoInicial),
    rangoFinal: entero(cuerpo.rangoFinal),
    fechaAutorizacion: texto(cuerpo.fechaAutorizacion),
    fechaLimite: texto(cuerpo.fechaLimite),
  };
  const campos = {};
  if (tipo.esFiscal) {
    if (!v.cai) campos.cai = 'Indica el CAI que entregó el SAR.';
    else if (v.cai.length > 40 || !PATRON_CAI.test(v.cai)) campos.cai = 'Escríbelo como sale en la resolución del SAR: grupos de letras y números separados por guiones.';
  } else {
    v.cai = '';
  }
  if (!Number.isInteger(v.rangoInicial) || v.rangoInicial < 1 || v.rangoInicial > MAXIMO_CORRELATIVO) campos.rangoInicial = 'Un número entero de 1 a 99,999,999.';
  if (!Number.isInteger(v.rangoFinal) || v.rangoFinal < 1 || v.rangoFinal > MAXIMO_CORRELATIVO) campos.rangoFinal = 'Un número entero de 1 a 99,999,999.';
  else if (!campos.rangoInicial && v.rangoFinal < v.rangoInicial) campos.rangoFinal = 'Debe ser mayor o igual que el número inicial.';
  for (const k of ['fechaAutorizacion', 'fechaLimite']) {
    if (v[k] && (!PATRON_FECHA.test(v[k]) || Number.isNaN(Date.parse(v[k])))) campos[k] = 'Elige una fecha válida.';
  }
  if (tipo.esFiscal && !v.fechaLimite) campos.fechaLimite = 'Indica la fecha límite de emisión que dice la resolución.';
  if (!campos.fechaLimite && v.fechaLimite && v.fechaAutorizacion && !campos.fechaAutorizacion && v.fechaLimite < v.fechaAutorizacion) {
    campos.fechaLimite = 'No puede ser anterior a la fecha de autorización.';
  }
  if (Object.keys(campos).length) throw errorCampos(400, campos);
  return v;
}

async function enCaja(req, fn) {
  const id = leerId(req.params.id);
  return transaccion(async (c) => {
    const caja = await sql.bloquearCaja(c, id);
    if (!caja) throw new ErrorApi(404, 'La caja no existe.');
    await fn(c, caja);
    return respuesta(c, caja.idSucursal, { caja: await sql.obtenerCaja(c, id) });
  });
}

// POST /api/cajas/:id/numeraciones
//   { idDocumentoTipo, cai?, rangoInicial, rangoFinal, fechaAutorizacion?, fechaLimite?, reemplazar? }
//   →  201 { cajas, tiposDocumento, caja }
// Si ya hay una activa del mismo tipo: 409 codigo "hay_activa" salvo que venga reemplazar = true.
export async function crearNumeracion(req, res) {
  const cuerpo = req.body ?? {};
  const r = await enCaja(req, async (c, caja) => {
    if (!caja.activo) throw new ErrorApi(400, `«${caja.nombre}» está inactiva.`);
    const tipo = (await sql.tiposDocumento(c)).find((t) => t.id === Number(cuerpo.idDocumentoTipo));
    if (!tipo) throw errorCampos(400, { idDocumentoTipo: 'Elige el tipo de documento.' });
    const v = validarNumeracion(cuerpo, tipo);
    if (v.fechaLimite && v.fechaLimite < (await sql.hoy(c))) {
      throw errorCampos(400, { fechaLimite: 'La fecha límite ya pasó: con este rango no se podría emitir.' });
    }
    const cruce = await sql.rangoCruzado(c, caja.id, tipo.id, v.rangoInicial, v.rangoFinal);
    if (cruce) {
      throw errorCampos(409, { rangoInicial: `Se cruza con el rango ${cruce.rangoInicial}–${cruce.rangoFinal} ya registrado en esta caja.` });
    }
    const activa = await sql.numeracionActiva(c, caja.id, tipo.id);
    if (activa) {
      if (cuerpo.reemplazar !== true) {
        throw new ErrorApi(409, `La caja ya tiene una numeración activa de «${tipo.nombre}» (${activa.rangoInicial}–${activa.rangoFinal}). Si registras esta, la anterior queda inactiva.`, {
          codigo: 'hay_activa',
        });
      }
      await sql.cambiarActivoNumeracion(c, activa.id, false);
      await bitacora(c, req, 'numeracion_desactivada', 'tbl_documentos_numeracion', activa.id, { activo: true }, { activo: false, motivo: 'reemplazada' });
    }
    const id = await sql.crearNumeracion(c, caja.id, v, req.usuario.id);
    await bitacora(c, req, 'numeracion_creada', 'tbl_documentos_numeracion', id, null, { idCaja: caja.id, documento: tipo.nombre, ...v });
  });
  res.status(201).json(r);
}

// PATCH /api/cajas/:id/numeraciones/:idNumeracion  { activo }  →  { cajas, tiposDocumento, caja }
// Activar exige que no haya otra activa del mismo tipo y que el rango no esté vencido ni agotado.
export async function cambiarNumeracion(req, res) {
  const idNumeracion = leerId(req.params.idNumeracion, 'La numeración no existe.');
  const { activo } = req.body ?? {};
  if (typeof activo !== 'boolean') throw errorCampos(400, { activo: 'Indica si la numeración queda activa o inactiva.' });
  const r = await enCaja(req, async (c, caja) => {
    const n = await sql.obtenerNumeracion(c, caja.id, idNumeracion);
    if (!n) throw new ErrorApi(404, 'La numeración no existe.');
    if (n.activo === activo) return;
    if (activo) {
      if (!caja.activo) throw new ErrorApi(400, `«${caja.nombre}» está inactiva.`);
      if (await sql.numeracionActiva(c, caja.id, n.idDocumentoTipo)) {
        throw new ErrorApi(409, `Ya hay otra numeración activa de «${n.documento}» en esta caja: desactívala primero.`);
      }
      if (n.fechaLimite && n.fechaLimite < (await sql.hoy(c))) throw new ErrorApi(400, 'La fecha límite de emisión de este rango ya pasó.');
      if (n.numeroActual >= n.rangoFinal) throw new ErrorApi(400, 'Este rango ya se usó completo.');
    }
    await sql.cambiarActivoNumeracion(c, n.id, activo);
    await bitacora(c, req, activo ? 'numeracion_activada' : 'numeracion_desactivada', 'tbl_documentos_numeracion', n.id, { activo: !activo }, { activo });
  });
  res.json(r);
}

// DELETE /api/cajas/:id/numeraciones/:idNumeracion  →  { cajas, tiposDocumento, caja }
// Solo si todavía no se usó ningún número (para corregir un rango mal escrito).
export async function borrarNumeracion(req, res) {
  const idNumeracion = leerId(req.params.idNumeracion, 'La numeración no existe.');
  const r = await enCaja(req, async (c, caja) => {
    const n = await sql.obtenerNumeracion(c, caja.id, idNumeracion);
    if (!n) throw new ErrorApi(404, 'La numeración no existe.');
    if (n.numeroActual >= n.rangoInicial) throw new ErrorApi(400, 'Ya se emitieron documentos con este rango: no se puede borrar, solo desactivar.');
    const { numeroActual: _n, ...antes } = n;
    await sql.borrarNumeracion(c, n.id);
    await bitacora(c, req, 'numeracion_borrada', 'tbl_documentos_numeracion', n.id, antes, null);
  });
  res.json(r);
}
