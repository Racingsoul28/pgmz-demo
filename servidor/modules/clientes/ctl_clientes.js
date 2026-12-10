import { pool, transaccion } from '../../db/bd_conexion.js';
import { ErrorApi } from '../../utils/utl_errores.js';
import { ipCliente } from '../../utils/utl_peticion.js';
import { PATRON_IDENTIDAD, PATRON_RTN, revisarContacto, soloDigitos, texto, textoLargo } from '../../utils/utl_validacion.js';
import * as sql from './sql_clientes.js';
import { listarContactos } from '../contactos/sql_contactos.js';

// Clientes y sus contactos (rutas en ../contactos).
// Reglas:
//   - El código lo genera el sistema (CLI00001…). El nombre se puede repetir; RTN e identidad no.
//   - «Consumidor final» (código CF) es fijo: no se edita, no se desactiva y no lleva contactos.
//   - Crédito («fiado»): con permite_credito se exige límite mayor que cero y plazo de 1 a 365 días;
//     sin crédito, límite y plazo quedan en cero. Quitar el crédito o bajar el límite no cambia lo
//     que ya debe: solo impide nuevas ventas al crédito (las valida Ventas).
//   - Exonerado de ISV: requiere RTN.
//   - No se desactiva con saldo pendiente.

const CAMPOS = ['nombre', 'rtn', 'identidad', 'telefono', 'correo', 'direccion', 'permiteCredito', 'limiteCredito', 'diasCredito', 'esExonerado', 'observacion', 'activo'];
const editables = (o) => Object.fromEntries(CAMPOS.map((k) => [k, typeof o[k] === 'boolean' || typeof o[k] === 'number' ? o[k] : String(o[k] ?? '')]));

const lempiras = (n) => `L ${new Intl.NumberFormat('es-HN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n)}`;

function errorCampos(estado, campos, mensaje = 'Revisa los campos marcados.') {
  return new ErrorApi(estado, mensaje, { campos, campo: Object.keys(campos)[0] });
}

const leerId = (v) => {
  const n = Number(v);
  if (!Number.isInteger(n) || n <= 0) throw new ErrorApi(404, 'El cliente no existe.');
  return n;
};

// Número opcional: '' o null → 0; texto con coma decimal aceptado. NaN si no es número.
const leerNumero = (v) => (v === '' || v == null ? 0 : typeof v === 'number' ? v : Number(String(v).replace(',', '.')));

function validar(cuerpo, { creando }) {
  const permiteCredito = cuerpo.permiteCredito ?? false;
  const v = {
    nombre: texto(cuerpo.nombre),
    rtn: soloDigitos(cuerpo.rtn),
    identidad: soloDigitos(cuerpo.identidad),
    telefono: texto(cuerpo.telefono),
    correo: texto(cuerpo.correo).toLowerCase(),
    direccion: textoLargo(cuerpo.direccion),
    permiteCredito,
    limiteCredito: permiteCredito === true ? leerNumero(cuerpo.limiteCredito) : 0,
    diasCredito: permiteCredito === true ? leerNumero(cuerpo.diasCredito) : 0,
    esExonerado: cuerpo.esExonerado ?? false,
    observacion: textoLargo(cuerpo.observacion),
    activo: creando ? true : cuerpo.activo,
  };
  const campos = {};
  if (!v.nombre) campos.nombre = 'Indica el nombre del cliente.';
  else if (v.nombre.length > 150) campos.nombre = 'El nombre no puede pasar de 150 caracteres.';
  if (v.rtn && !PATRON_RTN.test(v.rtn)) campos.rtn = 'El RTN son 14 dígitos (puedes escribirlo con guiones).';
  if (v.identidad && !PATRON_IDENTIDAD.test(v.identidad)) campos.identidad = 'La identidad son 13 dígitos (puedes escribirla con guiones).';
  revisarContacto(v, campos);
  if (v.direccion.length > 300) campos.direccion = 'La dirección no puede pasar de 300 caracteres.';
  if (typeof v.permiteCredito !== 'boolean') campos.permiteCredito = 'Indica si se le puede vender al crédito.';
  else if (v.permiteCredito) {
    if (!Number.isFinite(v.limiteCredito) || v.limiteCredito <= 0 || v.limiteCredito > 9999999.99 || Math.round(v.limiteCredito * 100) !== v.limiteCredito * 100) {
      campos.limiteCredito = 'Indica el límite de crédito en lempiras, mayor que cero (hasta 2 decimales).';
    }
    if (!Number.isInteger(v.diasCredito) || v.diasCredito < 1 || v.diasCredito > 365) campos.diasCredito = 'Un número entero de días, de 1 a 365.';
  }
  if (typeof v.esExonerado !== 'boolean') campos.esExonerado = 'Indica si el cliente está exonerado del ISV.';
  else if (v.esExonerado && !v.rtn && !campos.rtn) campos.rtn = 'Un cliente exonerado del ISV debe tener RTN.';
  if (v.observacion.length > 1000) campos.observacion = 'La nota no puede pasar de 1000 caracteres.';
  if (typeof v.activo !== 'boolean') campos.activo = 'Indica si el cliente queda activo o inactivo.';
  if (Object.keys(campos).length) throw errorCampos(400, campos);
  return v;
}

async function revisarRepetidos(c, v, idExcluir = null) {
  const r = await sql.buscarRepetidos(c, v, idExcluir);
  const campos = {};
  if (r.rtn) campos.rtn = `El cliente «${r.rtn}» ya tiene ese RTN.`;
  if (r.identidad) campos.identidad = `El cliente «${r.identidad}» ya tiene esa identidad.`;
  if (Object.keys(campos).length) throw errorCampos(409, campos, 'Hay datos que ya usa otro cliente.');
}

async function detalle(c, id) {
  const cliente = await sql.obtenerCliente(c, id);
  if (!cliente) return null;
  return { ...cliente, listaContactos: await listarContactos(c, 'cliente', id) };
}

// GET /api/clientes  →  { clientes }
export async function listar(_req, res) {
  res.json({ clientes: await sql.listarClientes(pool) });
}

// GET /api/clientes/:id  →  { cliente: { ..., listaContactos } }
export async function obtener(req, res) {
  const cliente = await detalle(pool, leerId(req.params.id));
  if (!cliente) throw new ErrorApi(404, 'El cliente no existe.');
  res.json({ cliente });
}

// POST /api/clientes  { nombre, rtn?, identidad?, telefono?, correo?, direccion?, permiteCredito?,
//                       limiteCredito?, diasCredito?, esExonerado?, observacion? }  →  201 { cliente }
export async function crear(req, res) {
  const v = validar(req.body ?? {}, { creando: true });
  const idActor = req.usuario.id;
  const cliente = await transaccion(async (c) => {
    await c.query('LOCK TABLE tbl_clientes IN SHARE ROW EXCLUSIVE MODE');
    await revisarRepetidos(c, v);
    const codigo = await sql.siguienteCodigo(c);
    const id = await sql.crearCliente(c, codigo, v, idActor);
    await sql.registrarBitacora(c, {
      idActor, idSucursal: req.usuario.idSucursal, accion: 'cliente_creado', idRegistro: id, despues: { codigo, ...v }, ip: ipCliente(req),
    });
    return detalle(c, id);
  });
  res.status(201).json({ cliente });
}

// PATCH /api/clientes/:id  { ...los mismos datos, activo, original }  →  { cliente }
// original: datos al abrir la pantalla; si otro los cambió, 409 codigo "modificado" con detalles.cliente.
export async function editar(req, res) {
  const id = leerId(req.params.id);
  const cuerpo = req.body ?? {};
  const v = validar(cuerpo, { creando: false });
  const idActor = req.usuario.id;

  const cliente = await transaccion(async (c) => {
    await c.query('LOCK TABLE tbl_clientes IN SHARE ROW EXCLUSIVE MODE');
    const actual = await sql.bloquearCliente(c, id);
    if (!actual) throw new ErrorApi(404, 'El cliente no existe.');
    if (actual.esFijo) throw new ErrorApi(400, '«Consumidor final» es un cliente fijo del sistema: no se modifica.');
    const antes = editables(actual);
    if (cuerpo.original) {
      const original = editables({ ...cuerpo.original, rtn: soloDigitos(cuerpo.original.rtn), identidad: soloDigitos(cuerpo.original.identidad) });
      if (JSON.stringify(original) !== JSON.stringify(antes)) {
        throw new ErrorApi(409, 'Otra persona modificó este cliente mientras lo editabas. Carga los datos actuales y vuelve a hacer tus cambios.', {
          codigo: 'modificado',
          cliente: await detalle(c, id),
        });
      }
    }
    if (actual.activo && !v.activo && actual.saldo > 0) {
      throw errorCampos(400, { activo: `Debe ${lempiras(actual.saldo)} en ventas al crédito: que lo pague antes de desactivarlo.` });
    }
    await revisarRepetidos(c, v, id);

    const despues = editables(v);
    const cambiados = Object.keys(antes).filter((k) => antes[k] !== despues[k]);
    if (cambiados.length) {
      await sql.guardarCliente(c, id, v, idActor);
      await sql.registrarBitacora(c, {
        idActor,
        idSucursal: req.usuario.idSucursal,
        accion: 'cliente_editado',
        idRegistro: id,
        antes: Object.fromEntries(cambiados.map((k) => [k, antes[k]])),
        despues: Object.fromEntries(cambiados.map((k) => [k, despues[k]])),
        ip: ipCliente(req),
      });
    }
    return detalle(c, id);
  });
  res.json({ cliente });
}

// Para las rutas de contactos: el cliente debe existir y no ser el fijo.
export async function revisarCliente(c, id) {
  const { rows } = await c.query('SELECT codigo FROM tbl_clientes WHERE id = $1', [id]);
  if (!rows[0]) throw new ErrorApi(404, 'El cliente no existe.');
  if (rows[0].codigo === sql.CODIGO_CONSUMIDOR_FINAL) throw new ErrorApi(400, '«Consumidor final» no lleva contactos.');
}
