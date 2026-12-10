import { pool, transaccion } from '../../db/bd_conexion.js';
import { ErrorApi } from '../../utils/utl_errores.js';
import { ipCliente } from '../../utils/utl_peticion.js';
import { buscarProductosOperacion, cantidadValida, productoOperacion } from '../../utils/utl_productosBuscar.js';
import { sucursalDeConsulta } from '../../utils/utl_sucursalesAcceso.js';
import { texto, textoLargo } from '../../utils/utl_validacion.js';
import { turnoAbiertoDeUsuario } from '../caja/sql_caja.js';
import * as sql from './sql_compras.js';

// Compras a proveedores. Se preparan en borrador y se reciben (compras.crear): al recibirlas la
// mercadería entra al inventario de la sucursal de la sesión, con lotes para los productos con
// caducidad, y se actualiza el último costo del proveedor. Se anulan con compras.anular.
// Las compras a crédito quedan con saldo; los pagos se registran con compras.pagos.
// Costos SIN ISV. El ISV de cada línea es el del producto salvo que se indique otro, como venga en
// la factura del proveedor (muchas traen los productos exentos aunque se vendan gravados).
const PORCENTAJES_ISV = [0, 15, 18]; // los que totaliza la compra (exento, 15 % y 18 %)

const PATRON_FECHA = /^\d{4}-\d{2}-\d{2}$/;
const PATRON_CAI = /^[A-Z0-9]+(-[A-Z0-9]+)+$/;
const fechaValida = (v) => PATRON_FECHA.test(v) && !Number.isNaN(Date.parse(v));

function errorCampos(estado, campos, mensaje = 'Revisa los campos marcados.') {
  return new ErrorApi(estado, mensaje, { campos, campo: Object.keys(campos)[0] });
}
const leerId = (v, mensaje = 'La compra no existe.') => {
  const n = Number(v);
  if (!Number.isInteger(n) || n <= 0) throw new ErrorApi(404, mensaje);
  return n;
};
const numero = (v) => (v === '' || v === null || v === undefined ? null : Number(v));
const bitacora = (c, req, accion, tabla, idRegistro, antes, despues) =>
  c.query(
    `INSERT INTO tbl_bitacora (id_usuario, id_sucursal, accion, tabla, id_registro, datos_antes, datos_despues, ip)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [req.usuario.id, req.sesion.idSucursal, accion, tabla, idRegistro, antes ?? null, despues ?? null, ipCliente(req)],
  );

async function detalle(c, id) {
  const compra = await sql.obtenerCompra(c, id);
  if (!compra) return null;
  // En secuencia: c puede ser el cliente de una transacción (una consulta a la vez por conexión).
  const listaLineas = await sql.lineasDeCompra(c, id);
  const pagos = await sql.pagosDeCompra(c, id);
  return { ...compra, listaLineas, pagos };
}

// GET /api/compras/opciones  →  { proveedores, monedas, formasPago, hoy }
export async function opciones(_req, res) {
  res.json({ ...(await sql.opciones(pool)), hoy: await sql.hoy(pool) });
}

// GET /api/compras?idSucursal&estado&idProveedor&buscar&pagina  →  { compras, total, pagina, porPagina, resumen, idSucursal, sucursales }
export async function listar(req, res) {
  const q = req.query;
  const { idSucursal, sucursales } = await sucursalDeConsulta(pool, req);
  const estado = ['borrador', 'recibida', 'anulada', 'porPagar', 'vencidas'].includes(q.estado) ? q.estado : '';
  const idProveedor = Number.isInteger(Number(q.idProveedor)) && Number(q.idProveedor) > 0 ? Number(q.idProveedor) : null;
  const buscar = typeof q.buscar === 'string' ? q.buscar.trim().slice(0, 60) : '';
  const pagina = Math.max(1, Number.parseInt(q.pagina, 10) || 1);
  const porPagina = 50;
  const [lista, resumen] = await Promise.all([
    sql.listarCompras(pool, { idSucursal, estado, idProveedor, buscar, limite: porPagina, desplazamiento: (pagina - 1) * porPagina }),
    sql.resumen(pool, idSucursal),
  ]);
  res.json({ ...lista, pagina, porPagina, resumen, idSucursal, sucursales });
}

// GET /api/compras/:id  →  { compra: { ..., listaLineas, pagos } }
export async function obtener(req, res) {
  const compra = await detalle(pool, leerId(req.params.id));
  if (!compra) throw new ErrorApi(404, 'La compra no existe.');
  req.query.idSucursal = String(compra.idSucursal);
  await sucursalDeConsulta(pool, req);
  res.json({ compra });
}

async function proveedorActivo(c, idProveedor, actual = null) {
  const p = await sql.proveedor(c, idProveedor);
  if (!p) throw errorCampos(400, { idProveedor: 'Elige el proveedor.' });
  if (!p.activo && p.id !== actual) throw errorCampos(400, { idProveedor: `«${p.nombre}» está desactivado.` });
  return p;
}

// POST /api/compras  { idProveedor }  →  201 { compra }   (en lempiras, de contado; se completa en su pantalla)
export async function crear(req, res) {
  const idProveedor = Number(req.body?.idProveedor);
  if (!Number.isInteger(idProveedor) || idProveedor <= 0) throw errorCampos(400, { idProveedor: 'Elige el proveedor.' });
  const compra = await transaccion(async (c) => {
    await proveedorActivo(c, idProveedor);
    const id = await sql.crearCompra(c, { idSucursal: req.sesion.idSucursal, idProveedor, idMoneda: await sql.monedaPrincipal(c), idUsuario: req.usuario.id });
    await bitacora(c, req, 'compra_creada', 'tbl_compras', id, null, { idProveedor });
    return detalle(c, id);
  });
  res.status(201).json({ compra });
}

// Abre la compra para modificarla: existe, está en borrador y es de la sucursal de la sesión.
async function enBorrador(c, req) {
  const compra = await sql.bloquearCompra(c, leerId(req.params.id));
  if (!compra) throw new ErrorApi(404, 'La compra no existe.');
  if (compra.estado !== 'borrador') throw new ErrorApi(400, `La compra ${compra.folio} ya está ${compra.estado}: no se puede modificar.`, { codigo: 'no_borrador' });
  if (compra.idSucursal !== req.sesion.idSucursal) {
    throw new ErrorApi(400, `La compra es de «${compra.sucursal}»: inicia sesión en esa sucursal para modificarla.`, { codigo: 'otra_sucursal' });
  }
  return compra;
}

// Datos generales: proveedor, factura, CAI, fecha, condición, vencimiento, moneda, tasa y nota.
async function validarEncabezado(c, cuerpo, actual) {
  const hoy = await sql.hoy(c);
  const v = {
    idProveedor: Number(cuerpo.idProveedor),
    numeroFactura: texto(cuerpo.numeroFactura).toUpperCase(),
    caiProveedor: texto(cuerpo.caiProveedor).toUpperCase(),
    fecha: texto(cuerpo.fecha) || hoy,
    condicion: cuerpo.condicion === 'credito' ? 'credito' : 'contado',
    fechaVencimiento: texto(cuerpo.fechaVencimiento),
    idMoneda: Number(cuerpo.idMoneda),
    tasaCambio: numero(cuerpo.tasaCambio),
    observacion: textoLargo(cuerpo.observacion),
  };
  const campos = {};
  if (!Number.isInteger(v.idProveedor) || v.idProveedor <= 0) campos.idProveedor = 'Elige el proveedor.';
  if (v.numeroFactura.length > 25) campos.numeroFactura = 'El número de factura no puede pasar de 25 caracteres.';
  if (v.caiProveedor && (v.caiProveedor.length > 40 || !PATRON_CAI.test(v.caiProveedor))) campos.caiProveedor = 'El CAI tiene grupos de letras y números separados por guiones.';
  if (!fechaValida(v.fecha)) campos.fecha = 'Indica la fecha de la factura.';
  else if (v.fecha > hoy) campos.fecha = 'La fecha no puede ser futura.';
  if (v.condicion === 'credito') {
    if (v.fechaVencimiento && !fechaValida(v.fechaVencimiento)) campos.fechaVencimiento = 'Fecha inválida.';
    else if (v.fechaVencimiento && v.fechaVencimiento < v.fecha) campos.fechaVencimiento = 'No puede ser antes de la fecha de la factura.';
  } else v.fechaVencimiento = '';
  if (v.observacion.length > 500) campos.observacion = 'La nota no puede pasar de 500 caracteres.';
  const moneda = Number.isInteger(v.idMoneda) && v.idMoneda > 0 ? await sql.moneda(c, v.idMoneda) : null;
  if (!moneda || (!moneda.activo && moneda.id !== actual?.idMoneda)) campos.idMoneda = 'Elige la moneda.';
  else if (moneda.principal) v.tasaCambio = 1;
  else if (v.tasaCambio === null || !Number.isFinite(v.tasaCambio) || v.tasaCambio <= 0 || v.tasaCambio >= 100000) campos.tasaCambio = 'Indica la tasa de cambio (lempiras por unidad).';
  if (Object.keys(campos).length) throw errorCampos(400, campos);
  await proveedorActivo(c, v.idProveedor, actual?.idProveedor);
  return v;
}

// PATCH /api/compras/:id  →  { compra }
export async function editar(req, res) {
  const compra = await transaccion(async (c) => {
    const actual = await enBorrador(c, req);
    const v = await validarEncabezado(c, req.body ?? {}, actual);
    await sql.guardarCompra(c, actual.id, v);
    await bitacora(c, req, 'compra_editada', 'tbl_compras', actual.id, null, v);
    return detalle(c, actual.id);
  });
  res.json({ compra });
}

// Valida una línea. cuerpo: { idProducto, cantidad, costoUnitario, descuento?, numeroLote?, fechaCaducidad?, porcentajeImpuesto? }
//   porcentajeImpuesto: 0, 15 o 18; sin él, la línea nueva toma el del producto y la que se edita conserva el suyo.
async function prepararLinea(c, compra, cuerpo, actual = null) {
  const idProducto = actual?.idProducto ?? leerId(cuerpo.idProducto, 'El producto no existe.');
  const producto = await productoOperacion(c, compra.idSucursal, idProducto);
  if (!producto) throw new ErrorApi(404, 'El producto no existe.');
  if (!actual && !producto.activo) throw errorCampos(400, { idProducto: `«${producto.nombre}» está inactivo.` });
  const l = {
    idProducto,
    cantidad: Number(cuerpo.cantidad ?? actual?.cantidad),
    costoUnitario: numero(cuerpo.costoUnitario ?? actual?.costoUnitario),
    descuento: numero(cuerpo.descuento ?? actual?.descuento) ?? 0,
    numeroLote: producto.controlaCaducidad ? texto(cuerpo.numeroLote ?? actual?.numeroLote).toUpperCase() : '',
    fechaCaducidad: producto.controlaCaducidad ? texto(cuerpo.fechaCaducidad ?? actual?.fechaCaducidad) : '',
    porcentajeImpuesto: numero(cuerpo.porcentajeImpuesto) ?? actual?.porcentajeImpuesto ?? null,
  };
  const campos = {};
  if (l.porcentajeImpuesto !== null && !PORCENTAJES_ISV.includes(l.porcentajeImpuesto)) campos.porcentajeImpuesto = 'El ISV de la línea es exento, 15 % o 18 %.';
  if (!cantidadValida(l.cantidad, producto)) {
    campos.cantidad = producto.unidad.permiteDecimales ? 'Indica la cantidad (mayor que 0, hasta 3 decimales).' : `Indica la cantidad en ${producto.unidad.nombre.toLowerCase()} enteras.`;
  }
  if (l.costoUnitario === null || !Number.isFinite(l.costoUnitario) || l.costoUnitario < 0 || l.costoUnitario >= 1e9) campos.costoUnitario = 'Indica el costo unitario sin ISV.';
  if (!Number.isFinite(l.descuento) || l.descuento < 0) campos.descuento = 'Un descuento de 0 o más.';
  else if (!campos.cantidad && !campos.costoUnitario && l.descuento > Math.round(l.cantidad * l.costoUnitario * 100) / 100) campos.descuento = 'El descuento no puede pasar del importe de la línea.';
  if (producto.controlaCaducidad) {
    if (!fechaValida(l.fechaCaducidad)) campos.fechaCaducidad = 'Indica la fecha de caducidad.';
    if (l.numeroLote.length > 40) campos.numeroLote = 'El número de lote no puede pasar de 40 caracteres.';
  }
  if (Object.keys(campos).length) throw errorCampos(400, campos);
  if (await sql.lineaRepetida(c, compra.id, l, actual?.id)) {
    throw errorCampos(409, { idProducto: producto.controlaCaducidad ? `Ese lote de «${producto.nombre}» ya está en la compra.` : `«${producto.nombre}» ya está en la compra: cambia su cantidad en la lista.` });
  }
  return l;
}

// POST /api/compras/:id/lineas  →  201 { compra }
export async function agregarLinea(req, res) {
  const compra = await transaccion(async (c) => {
    const actual = await enBorrador(c, req);
    await sql.agregarLinea(c, actual.id, await prepararLinea(c, actual, req.body ?? {}));
    return detalle(c, actual.id);
  });
  res.status(201).json({ compra });
}

// PATCH /api/compras/:id/lineas/:idLinea  →  { compra }
export async function editarLinea(req, res) {
  const idLinea = leerId(req.params.idLinea, 'La línea ya no está en la compra.');
  const compra = await transaccion(async (c) => {
    const actual = await enBorrador(c, req);
    const linea = await sql.obtenerLinea(c, actual.id, idLinea);
    if (!linea) throw new ErrorApi(404, 'La línea ya no está en la compra.');
    await sql.guardarLinea(c, idLinea, await prepararLinea(c, actual, req.body ?? {}, linea));
    return detalle(c, actual.id);
  });
  res.json({ compra });
}

// PATCH /api/compras/:id/isv  { sinIsv }  →  { compra }
//   sinIsv: todas las líneas exentas (la factura no trae ISV); false: cada una con el ISV de su producto.
export async function cambiarIsv(req, res) {
  if (typeof req.body?.sinIsv !== 'boolean') throw new ErrorApi(400, 'Indica si la factura trae ISV.');
  const compra = await transaccion(async (c) => {
    const actual = await enBorrador(c, req);
    await sql.cambiarIsvLineas(c, actual.id, req.body.sinIsv);
    return detalle(c, actual.id);
  });
  res.json({ compra });
}

// DELETE /api/compras/:id/lineas/:idLinea  →  { compra }
export async function quitarLinea(req, res) {
  const idLinea = leerId(req.params.idLinea, 'La línea ya no está en la compra.');
  const compra = await transaccion(async (c) => {
    const actual = await enBorrador(c, req);
    if (!(await sql.obtenerLinea(c, actual.id, idLinea))) throw new ErrorApi(404, 'La línea ya no está en la compra.');
    await sql.quitarLinea(c, idLinea);
    return detalle(c, actual.id);
  });
  res.json({ compra });
}

// POST /api/compras/:id/recibir  →  { compra }
// Revisa que no se repita la factura del proveedor; la base calcula totales y mueve el inventario.
export async function recibir(req, res) {
  const compra = await transaccion(async (c) => {
    const actual = await enBorrador(c, req);
    if (actual.lineas === 0) throw new ErrorApi(400, 'La compra no tiene productos.');
    const repetida = await sql.facturaRepetida(c, { idProveedor: actual.idProveedor, numeroFactura: actual.numeroFactura, idCompra: actual.id });
    if (repetida) throw errorCampos(409, { numeroFactura: `La factura ${actual.numeroFactura} de este proveedor ya está registrada en la compra ${repetida}.` });
    const p = await sql.proveedor(c, actual.idProveedor);
    if (!p.activo) throw errorCampos(400, { idProveedor: `«${p.nombre}» está desactivado: elige otro proveedor.` });
    await sql.recibirCompra(c, actual.id);
    const recibida = await detalle(c, actual.id);
    await bitacora(c, req, 'compra_recibida', 'tbl_compras', actual.id, { estado: 'borrador' }, { estado: 'recibida', total: recibida.total, condicion: recibida.condicion });
    return recibida;
  });
  res.json({ compra });
}

// POST /api/compras/:id/anular  { motivo }  →  { compra }   (compras.anular)
// Un borrador se anula sin motivo; una recibida exige motivo, no debe tener pagos y revierte el inventario.
export async function anular(req, res) {
  const motivo = textoLargo(req.body?.motivo);
  if (motivo.length > 500) throw errorCampos(400, { motivo: 'El motivo no puede pasar de 500 caracteres.' });
  const compra = await transaccion(async (c) => {
    const actual = await sql.bloquearCompra(c, leerId(req.params.id));
    if (!actual) throw new ErrorApi(404, 'La compra no existe.');
    if (actual.estado === 'anulada') throw new ErrorApi(400, `La compra ${actual.folio} ya está anulada.`);
    if (actual.idSucursal !== req.sesion.idSucursal) throw new ErrorApi(400, `La compra es de «${actual.sucursal}»: inicia sesión en esa sucursal para anularla.`);
    if (actual.estado === 'recibida') {
      if (!motivo) throw errorCampos(400, { motivo: 'Indica por qué se anula: la mercadería sale del inventario.' });
      const pagos = (await sql.pagosDeCompra(c, actual.id)).filter((p) => !p.anulado);
      if (pagos.length) throw new ErrorApi(400, 'La compra tiene pagos registrados: anúlalos primero.', { codigo: 'con_pagos' });
    }
    await sql.anularCompra(c, actual.id, req.usuario.id, motivo);
    if (actual.estado === 'borrador') await bitacora(c, req, 'compra_anulada', 'tbl_compras', actual.id, { estado: 'borrador' }, { estado: 'anulada', motivo });
    return detalle(c, actual.id);
  });
  res.json({ compra });
}

// DELETE /api/compras/:id  →  { borrada: true }   (borrador: quien lo creó o quien puede anular)
export async function borrar(req, res) {
  await transaccion(async (c) => {
    const actual = await enBorrador(c, req);
    if (actual.idUsuario !== req.usuario.id && !req.usuario.permisos.has('compras.anular')) {
      throw new ErrorApi(403, 'Solo quien la preparó o quien anula compras puede borrarla.', { codigo: 'sin_permiso' });
    }
    await sql.borrarCompra(c, actual.id);
    await bitacora(c, req, 'compra_borrada', 'tbl_compras', actual.id, { idProveedor: actual.idProveedor, lineas: actual.lineas }, null);
  });
  res.json({ borrada: true });
}

// GET /api/compras/productos?q&idProveedor  →  { productos }  (con el último costo de ese proveedor)
export async function buscarProductos(req, res) {
  const productos = await buscarProductosOperacion(pool, { idSucursal: req.sesion.idSucursal, buscar: req.query.q });
  const idProveedor = Number(req.query.idProveedor);
  const costos = Number.isInteger(idProveedor) && idProveedor > 0 ? await sql.costosDelProveedor(pool, idProveedor, productos.map((p) => p.id)) : new Map();
  res.json({
    productos: productos.map((p) => ({ ...p, ultimoCosto: costos.get(p.id)?.ultimoCosto ?? null, surte: costos.get(p.id)?.surte ?? false, isvAnterior: costos.get(p.id)?.isvAnterior ?? null })),
  });
}

// ---- Pagos --------------------------------------------------------------------------

// POST /api/compras/:id/pagos  { idFormaPago, idMoneda, tasaCambio?, monto, referencia?, desdeCaja? }  →  201 { compra }   (compras.pagos)
export async function pagar(req, res) {
  const b = req.body ?? {};
  const compra = await transaccion(async (c) => {
    const actual = await sql.bloquearCompra(c, leerId(req.params.id));
    if (!actual) throw new ErrorApi(404, 'La compra no existe.');
    if (actual.estado !== 'recibida' || actual.condicion !== 'credito') throw new ErrorApi(400, 'Solo se pagan compras al crédito ya recibidas.');
    if (actual.idSucursal !== req.sesion.idSucursal) throw new ErrorApi(400, `La compra es de «${actual.sucursal}»: inicia sesión en esa sucursal para registrar el pago.`);
    if (actual.saldo <= 0) throw new ErrorApi(400, 'La compra ya está pagada.');
    const v = { idFormaPago: Number(b.idFormaPago), idMoneda: Number(b.idMoneda), tasaCambio: numero(b.tasaCambio) ?? 1, monto: numero(b.monto), referencia: texto(b.referencia) };
    const campos = {};
    const forma = Number.isInteger(v.idFormaPago) && v.idFormaPago > 0 ? await sql.formaPago(c, v.idFormaPago) : null;
    if (!forma || !forma.activo || forma.esCredito) campos.idFormaPago = 'Elige cómo se paga.';
    else if (forma.requiereReferencia && !v.referencia) campos.referencia = `Indica la referencia de la ${forma.nombre.toLowerCase()}.`;
    if (v.referencia.length > 60) campos.referencia = 'La referencia no puede pasar de 60 caracteres.';
    const moneda = Number.isInteger(v.idMoneda) && v.idMoneda > 0 ? await sql.moneda(c, v.idMoneda) : null;
    if (!moneda || !moneda.activo || (!moneda.principal && moneda.id !== actual.idMoneda)) campos.idMoneda = 'Paga en lempiras o en la moneda de la compra.';
    else if (moneda.id === actual.idMoneda) v.tasaCambio = actual.tasaCambio;
    else if (moneda.principal) v.tasaCambio = 1;
    if (v.monto === null || !Number.isFinite(v.monto) || v.monto <= 0 || v.monto >= 1e10 || Math.abs(Math.round(v.monto * 100) - v.monto * 100) > 1e-6) campos.monto = 'Indica el monto (mayor que 0, hasta 2 decimales).';
    else if (Math.round((v.monto * v.tasaCambio) / actual.tasaCambio * 100) / 100 > actual.saldo) {
      campos.monto = `No puede pasar del saldo (${actual.simboloMoneda} ${actual.saldo.toFixed(2)}).`;
    }
    // Efectivo que sale de la caja: se registra en el turno abierto del usuario (cuenta en su cierre).
    let turno = null;
    if (b.desdeCaja === true && !campos.idFormaPago && !campos.idMoneda) {
      if (!forma.esEfectivo) campos.idFormaPago = 'Solo el efectivo sale de la caja.';
      else if (!moneda.principal) campos.idMoneda = 'De la caja solo se paga en lempiras.';
      else {
        turno = await turnoAbiertoDeUsuario(c, req.usuario.id);
        if (!turno || turno.idSucursal !== req.sesion.idSucursal) throw new ErrorApi(400, 'No tienes un turno de caja abierto en esta sucursal: ábrelo en Operación › Caja o desmarca «Sale de la caja».', { codigo: 'sin_turno' });
      }
    }
    if (Object.keys(campos).length) throw errorCampos(400, campos);
    const idPago = await sql.registrarPago(c, { ...v, idProveedor: actual.idProveedor, idCompra: actual.id, idUsuario: req.usuario.id, idCajaTurno: turno?.id ?? null });
    await bitacora(c, req, 'pago_proveedor', 'tbl_proveedores_pagos', idPago, null, { idCompra: actual.id, monto: v.monto, moneda: moneda.codigo, formaPago: forma.nombre, turno: turno?.folio });
    return detalle(c, actual.id);
  });
  res.status(201).json({ compra });
}

// POST /api/compras/:id/pagos/:idPago/anular  { motivo }  →  { compra }   (compras.pagos)
export async function anularPago(req, res) {
  const idPago = leerId(req.params.idPago, 'El pago no existe.');
  const motivo = textoLargo(req.body?.motivo);
  if (!motivo) throw errorCampos(400, { motivo: 'Indica por qué se anula el pago.' });
  if (motivo.length > 500) throw errorCampos(400, { motivo: 'El motivo no puede pasar de 500 caracteres.' });
  const compra = await transaccion(async (c) => {
    const actual = await sql.bloquearCompra(c, leerId(req.params.id));
    if (!actual) throw new ErrorApi(404, 'La compra no existe.');
    if (actual.idSucursal !== req.sesion.idSucursal) throw new ErrorApi(400, `La compra es de «${actual.sucursal}»: inicia sesión en esa sucursal para anular el pago.`);
    const pago = await sql.obtenerPago(c, actual.id, idPago);
    if (!pago) throw new ErrorApi(404, 'El pago no existe.');
    if (pago.anulado) throw new ErrorApi(400, 'El pago ya está anulado.');
    await sql.anularPago(c, idPago, req.usuario.id, motivo);
    await bitacora(c, req, 'pago_proveedor_anulado', 'tbl_proveedores_pagos', idPago, { anulado: false }, { anulado: true, motivo });
    return detalle(c, actual.id);
  });
  res.json({ compra });
}
