import { pool, transaccion } from '../../db/bd_conexion.js';
import { ErrorApi } from '../../utils/utl_errores.js';
import { ipCliente } from '../../utils/utl_peticion.js';
import { PATRON_RTN, revisarContacto, soloDigitos, texto, textoLargo } from '../../utils/utl_validacion.js';
import * as sql from './sql_proveedores.js';
import { listarContactos } from '../contactos/sql_contactos.js';

// Proveedores, sus contactos (rutas en ../contactos) y los productos que surten.
// Reglas:
//   - El código lo genera el sistema (PRV0001…). Nombre y RTN no se repiten.
//   - No se desactiva con compras en borrador o con saldo pendiente.
//   - Un producto tiene a lo sumo un proveedor preferido: marcar uno quita la marca del anterior.
//   - El último costo y la última compra de cada producto los actualizan las compras (no se editan).

// Días de visita: se guardan abreviados y en orden («Lun, Jue»).
export const DIAS = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];

const CAMPOS = ['nombre', 'razonSocial', 'rtn', 'telefono', 'correo', 'direccion', 'diasCredito', 'diasVisita', 'observacion', 'activo'];
const editables = (o) => Object.fromEntries(CAMPOS.map((k) => [k, typeof o[k] === 'boolean' || typeof o[k] === 'number' ? o[k] : String(o[k] ?? '')]));

const plural = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;
const lempiras = (n) => `L ${new Intl.NumberFormat('es-HN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n)}`;

function errorCampos(estado, campos, mensaje = 'Revisa los campos marcados.') {
  return new ErrorApi(estado, mensaje, { campos, campo: Object.keys(campos)[0] });
}

const leerId = (v, mensaje = 'El proveedor no existe.') => {
  const n = Number(v);
  if (!Number.isInteger(n) || n <= 0) throw new ErrorApi(404, mensaje);
  return n;
};

function leerDias(v) {
  const lista = Array.isArray(v) ? v : typeof v === 'string' ? v.split(',').map((d) => d.trim()).filter(Boolean) : null;
  if (!lista || lista.some((d) => !DIAS.includes(d))) return null;
  return DIAS.filter((d) => lista.includes(d)).join(', ');
}

function validar(cuerpo, { creando }) {
  const dias = cuerpo.diasCredito === '' || cuerpo.diasCredito == null ? 0 : Number(cuerpo.diasCredito);
  const v = {
    nombre: texto(cuerpo.nombre),
    razonSocial: texto(cuerpo.razonSocial),
    rtn: soloDigitos(cuerpo.rtn),
    telefono: texto(cuerpo.telefono),
    correo: texto(cuerpo.correo).toLowerCase(),
    direccion: textoLargo(cuerpo.direccion),
    diasCredito: dias,
    diasVisita: leerDias(cuerpo.diasVisita ?? ''),
    observacion: textoLargo(cuerpo.observacion),
    activo: creando ? true : cuerpo.activo,
  };
  const campos = {};
  if (!v.nombre) campos.nombre = 'Indica el nombre del proveedor.';
  else if (v.nombre.length > 150) campos.nombre = 'El nombre no puede pasar de 150 caracteres.';
  if (v.razonSocial.length > 150) campos.razonSocial = 'La razón social no puede pasar de 150 caracteres.';
  if (v.rtn && !PATRON_RTN.test(v.rtn)) campos.rtn = 'El RTN son 14 dígitos (puedes escribirlo con guiones).';
  revisarContacto(v, campos);
  if (v.direccion.length > 300) campos.direccion = 'La dirección no puede pasar de 300 caracteres.';
  if (!Number.isInteger(v.diasCredito) || v.diasCredito < 0 || v.diasCredito > 365) campos.diasCredito = 'Un número entero de días, de 0 a 365 (0 = de contado).';
  if (v.diasVisita === null) campos.diasVisita = 'Elige los días de la lista.';
  if (v.observacion.length > 1000) campos.observacion = 'La nota no puede pasar de 1000 caracteres.';
  if (typeof v.activo !== 'boolean') campos.activo = 'Indica si el proveedor queda activo o inactivo.';
  if (Object.keys(campos).length) throw errorCampos(400, campos);
  return v;
}

async function revisarRepetidos(c, v, idExcluir = null) {
  const r = await sql.buscarRepetidos(c, v, idExcluir);
  const campos = {};
  if (r.nombre) campos.nombre = 'Ya existe un proveedor con ese nombre.';
  if (r.rtn) campos.rtn = `El proveedor «${r.rtn}» ya tiene ese RTN.`;
  if (Object.keys(campos).length) throw errorCampos(409, campos, 'Hay datos que ya usa otro proveedor.');
}

async function detalle(c, id) {
  const proveedor = await sql.obtenerProveedor(c, id);
  if (!proveedor) return null;
  const [contactos, productos] = await Promise.all([listarContactos(c, 'proveedor', id), sql.productosDeProveedor(c, id)]);
  return { ...proveedor, listaContactos: contactos, listaProductos: productos };
}

// GET /api/proveedores  →  { proveedores, dias }
export async function listar(_req, res) {
  res.json({ proveedores: await sql.listarProveedores(pool), dias: DIAS });
}

// GET /api/proveedores/:id  →  { proveedor: { ..., listaContactos, listaProductos }, dias }
export async function obtener(req, res) {
  const proveedor = await detalle(pool, leerId(req.params.id));
  if (!proveedor) throw new ErrorApi(404, 'El proveedor no existe.');
  res.json({ proveedor, dias: DIAS });
}

// POST /api/proveedores  { nombre, razonSocial?, rtn?, telefono?, correo?, direccion?, diasCredito?, diasVisita?, observacion? }
//   →  201 { proveedor }
export async function crear(req, res) {
  const v = validar(req.body ?? {}, { creando: true });
  const idActor = req.usuario.id;
  const proveedor = await transaccion(async (c) => {
    await c.query('LOCK TABLE tbl_proveedores IN SHARE ROW EXCLUSIVE MODE');
    await revisarRepetidos(c, v);
    const codigo = await sql.siguienteCodigo(c);
    const id = await sql.crearProveedor(c, codigo, v, idActor);
    await sql.registrarBitacora(c, {
      idActor, idSucursal: req.usuario.idSucursal, accion: 'proveedor_creado', idRegistro: id, despues: { codigo, ...v }, ip: ipCliente(req),
    });
    return detalle(c, id);
  });
  res.status(201).json({ proveedor });
}

// PATCH /api/proveedores/:id  { ...los mismos datos, activo, original }  →  { proveedor }
// original: datos al abrir la pantalla; si otro los cambió, 409 codigo "modificado" con detalles.proveedor.
export async function editar(req, res) {
  const id = leerId(req.params.id);
  const cuerpo = req.body ?? {};
  const v = validar(cuerpo, { creando: false });
  const idActor = req.usuario.id;

  const proveedor = await transaccion(async (c) => {
    await c.query('LOCK TABLE tbl_proveedores IN SHARE ROW EXCLUSIVE MODE');
    const actual = await sql.bloquearProveedor(c, id);
    if (!actual) throw new ErrorApi(404, 'El proveedor no existe.');
    const antes = editables(actual);
    if (cuerpo.original && JSON.stringify(editables({ ...cuerpo.original, diasVisita: leerDias(cuerpo.original.diasVisita ?? '') ?? '' })) !== JSON.stringify(antes)) {
      throw new ErrorApi(409, 'Otra persona modificó este proveedor mientras lo editabas. Carga los datos actuales y vuelve a hacer tus cambios.', {
        codigo: 'modificado',
        proveedor: await detalle(c, id),
      });
    }
    if (actual.activo && !v.activo) {
      if (actual.borradores > 0) {
        throw errorCampos(400, { activo: `Tiene ${plural(actual.borradores, 'compra en borrador', 'compras en borrador')}: recíbelas o anúlalas antes de desactivarlo.` });
      }
      if (actual.saldo > 0) throw errorCampos(400, { activo: `Se le deben ${lempiras(actual.saldo)} en compras al crédito: págalas antes de desactivarlo.` });
    }
    await revisarRepetidos(c, v, id);

    const despues = editables(v);
    const cambiados = Object.keys(antes).filter((k) => antes[k] !== despues[k]);
    if (cambiados.length) {
      await sql.guardarProveedor(c, id, v, idActor);
      await sql.registrarBitacora(c, {
        idActor,
        idSucursal: req.usuario.idSucursal,
        accion: 'proveedor_editado',
        idRegistro: id,
        antes: Object.fromEntries(cambiados.map((k) => [k, antes[k]])),
        despues: Object.fromEntries(cambiados.map((k) => [k, despues[k]])),
        ip: ipCliente(req),
      });
    }
    return detalle(c, id);
  });
  res.json({ proveedor });
}

// Para las rutas de contactos: el proveedor debe existir.
export async function revisarProveedor(c, id) {
  const { rowCount } = await c.query('SELECT 1 FROM tbl_proveedores WHERE id = $1', [id]);
  if (!rowCount) throw new ErrorApi(404, 'El proveedor no existe.');
}

// ---- Productos que surte --------------------------------------------------------------
// Un producto sin compras a este proveedor se quita de su lista; con compras solo se inactiva
// (conserva su último costo). Una relación inactiva no puede ser la preferida, y recibir una
// compra la vuelve a activar (trigger de la base).
function validarAsignacion(cuerpo, actual = null) {
  const v = {
    codigoProveedor: texto(cuerpo.codigoProveedor),
    esPreferido: cuerpo.esPreferido ?? false,
    activo: cuerpo.activo ?? actual?.activo ?? true,
  };
  const campos = {};
  if (v.codigoProveedor.length > 50) campos.codigoProveedor = 'El código no puede pasar de 50 caracteres.';
  if (typeof v.esPreferido !== 'boolean') campos.esPreferido = 'Indica si es el proveedor preferido.';
  if (typeof v.activo !== 'boolean') campos.activo = 'Indica si el producto sigue en la lista del proveedor.';
  if (Object.keys(campos).length) throw errorCampos(400, campos);
  if (!v.activo) v.esPreferido = false;
  return v;
}

async function enProveedor(req, fn) {
  const id = leerId(req.params.id);
  return transaccion(async (c) => {
    if (!(await sql.bloquearProveedor(c, id))) throw new ErrorApi(404, 'El proveedor no existe.');
    const extra = await fn(c, id);
    return { productos: await sql.productosDeProveedor(c, id), ...extra };
  });
}

const bitacoraProducto = (c, req, id, accion, antes, despues) =>
  sql.registrarBitacora(c, { idActor: req.usuario.id, idSucursal: req.usuario.idSucursal, accion, idRegistro: id, antes, despues, ip: ipCliente(req) });

// POST /api/proveedores/:id/productos  { idProducto, codigoProveedor?, esPreferido? }
//   →  201 { productos, preferidoAnterior }  (preferidoAnterior = proveedor que dejó de ser el preferido)
export async function asignarProducto(req, res) {
  const cuerpo = req.body ?? {};
  const idProducto = leerId(cuerpo.idProducto, 'El producto no existe.');
  const v = validarAsignacion(cuerpo);
  const r = await enProveedor(req, async (c, id) => {
    const producto = await sql.obtenerProductoBasico(c, idProducto);
    if (!producto) throw new ErrorApi(404, 'El producto no existe.');
    if (!producto.activo) throw errorCampos(400, { idProducto: `«${producto.nombre}» está inactivo.` });
    const existente = await sql.obtenerAsignacion(c, id, idProducto);
    if (existente) {
      throw errorCampos(409, {
        idProducto: existente.activo
          ? `«${producto.nombre}» ya está en la lista de este proveedor.`
          : `«${producto.nombre}» está inactivo en la lista de este proveedor: usa «Activar» en la lista.`,
      });
    }
    const preferidoAnterior = await sql.asignarProducto(c, id, idProducto, v);
    await bitacoraProducto(c, req, id, 'proveedor_producto_agregado', null, { idProducto, ...v });
    return { preferidoAnterior };
  });
  res.status(201).json(r);
}

// PATCH /api/proveedores/:id/productos/:idProducto  { codigoProveedor, esPreferido, activo? }  →  { productos, preferidoAnterior }
// activo = false inactiva la relación (y le quita la marca de preferido); true la vuelve a activar.
export async function editarProducto(req, res) {
  const idProducto = leerId(req.params.idProducto, 'El producto no existe.');
  const cuerpo = req.body ?? {};
  const r = await enProveedor(req, async (c, id) => {
    const actual = await sql.obtenerAsignacion(c, id, idProducto);
    if (!actual) throw new ErrorApi(404, 'El producto ya no está en la lista de este proveedor.');
    const v = validarAsignacion(cuerpo, actual);
    if (actual.codigoProveedor === v.codigoProveedor && actual.esPreferido === v.esPreferido && actual.activo === v.activo) {
      return { preferidoAnterior: null };
    }
    const preferidoAnterior = await sql.guardarAsignacion(c, id, idProducto, v);
    const accion = actual.activo === v.activo ? 'proveedor_producto_editado' : v.activo ? 'proveedor_producto_activado' : 'proveedor_producto_inactivado';
    const { compras: _c, ...antes } = actual;
    await bitacoraProducto(c, req, id, accion, { idProducto, ...antes }, { idProducto, ...v });
    return { preferidoAnterior };
  });
  res.json(r);
}

// DELETE /api/proveedores/:id/productos/:idProducto  →  { productos }
// Solo si el producto no tiene compras a este proveedor; si las tiene, se inactiva (PATCH activo = false).
export async function quitarProducto(req, res) {
  const idProducto = leerId(req.params.idProducto, 'El producto no existe.');
  const r = await enProveedor(req, async (c, id) => {
    const actual = await sql.obtenerAsignacion(c, id, idProducto);
    if (!actual) throw new ErrorApi(404, 'El producto ya no está en la lista de este proveedor.');
    if (actual.compras > 0) {
      throw new ErrorApi(
        400,
        `Tiene ${plural(actual.compras, 'compra registrada', 'compras registradas')} con este proveedor: no se puede quitar, solo inactivar.`,
        { codigo: 'con_compras' },
      );
    }
    const { compras: _c, ...antes } = actual;
    await sql.quitarAsignacion(c, id, idProducto);
    await bitacoraProducto(c, req, id, 'proveedor_producto_quitado', { idProducto, ...antes }, null);
    return {};
  });
  res.json(r);
}
