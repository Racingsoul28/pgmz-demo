import { pool, transaccion } from '../../db/bd_conexion.js';
import { ErrorApi } from '../../utils/utl_errores.js';
import { ipCliente } from '../../utils/utl_peticion.js';
import { buscarProductosOperacion, cantidadValida, productoOperacion } from '../../utils/utl_productosBuscar.js';
import { sucursalDeConsulta } from '../../utils/utl_sucursalesAcceso.js';
import { PATRON_RTN, soloDigitos, texto, textoLargo } from '../../utils/utl_validacion.js';
import { turnoAbiertoDeUsuario } from '../caja/sql_caja.js';
import * as sql from './sql_ventas.js';

// Ventas (punto de venta). Se vende con un turno de caja abierto en la sucursal de la sesión
// (ventas.crear). La venta se arma en la pantalla y se confirma de una vez con sus pagos; la base
// calcula totales e ISV, asigna el número del documento (factura con CAI o ticket interno), saca
// el inventario (FEFO) y deja el saldo como crédito si el cliente lo tiene (ventas.credito).
// Descuentos por línea con ventas.descuento; anulación con ventas.anular.

const PATRON_FECHA = /^\d{4}-\d{2}-\d{2}$/;
function errorCampos(estado, campos, mensaje = 'Revisa los datos de la venta.') {
  return new ErrorApi(estado, mensaje, { campos, campo: Object.keys(campos)[0] });
}
const leerId = (v, mensaje = 'La venta no existe.') => {
  const n = Number(v);
  if (!Number.isInteger(n) || n <= 0) throw new ErrorApi(404, mensaje);
  return n;
};
const dinero = (v) => {
  const n = v === '' || v === null || v === undefined ? NaN : Number(v);
  return Number.isFinite(n) && n >= 0 && n < 1e10 && Math.abs(Math.round(n * 100) - n * 100) < 1e-6 ? n : null;
};
const redondear = (n) => Math.round(n * 100) / 100;
const bitacora = (c, req, accion, tabla, idRegistro, antes, despues) =>
  c.query(
    `INSERT INTO tbl_bitacora (id_usuario, id_sucursal, accion, tabla, id_registro, datos_antes, datos_despues, ip)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [req.usuario.id, req.sesion.idSucursal, accion, tabla, idRegistro, antes ?? null, despues ?? null, ipCliente(req)],
  );

export async function detalle(c, id) {
  const venta = await sql.obtenerVenta(c, id);
  if (!venta) return null;
  // En secuencia: c puede ser el cliente de una transacción (una consulta a la vez por conexión).
  const listaLineas = await sql.lineasDeVenta(c, id);
  const pagos = await sql.pagosDeVenta(c, id);
  const abonos = await sql.abonosDeVenta(c, id);
  const devoluciones = await sql.devolucionesDeVenta(c, id);
  const parametros = await sql.parametros(c);
  return { ...venta, listaLineas, pagos, abonos, devoluciones, negocio: parametros.negocio, mensajeFactura: parametros.mensajeFactura };
}

// El turno abierto del usuario en la sucursal de la sesión (sin él no se vende).
async function turnoParaVender(c, req) {
  const turno = await turnoAbiertoDeUsuario(c, req.usuario.id);
  if (!turno || turno.idSucursal !== req.sesion.idSucursal) {
    throw new ErrorApi(400, turno ? `Tu turno ${turno.folio} es de «${turno.sucursal}»: inicia sesión en esa sucursal.` : 'Abre un turno de caja para vender (Operación › Caja).', { codigo: 'sin_turno' });
  }
  return turno;
}

// GET /api/ventas/punto  →  { turno, documentos, formasPago, consumidorFinal, parametros }
export async function punto(req, res) {
  const turno = await turnoAbiertoDeUsuario(pool, req.usuario.id);
  const valido = turno && turno.idSucursal === req.sesion.idSucursal ? turno : null;
  const [documentos, formasPago, consumidorFinal, parametros] = await Promise.all([
    valido ? sql.documentosDeCaja(pool, valido.idCaja) : [],
    sql.formasPago(pool),
    sql.consumidorFinal(pool),
    sql.parametros(pool),
  ]);
  res.json({ turno: valido, turnoOtraSucursal: turno && !valido ? turno : null, documentos, formasPago, consumidorFinal, parametros });
}

// GET /api/ventas/productos?q  →  { productos }  (con precio y existencia en la sucursal de la sesión)
export async function buscarProductos(req, res) {
  res.json({ productos: await buscarProductosOperacion(pool, { idSucursal: req.sesion.idSucursal, buscar: req.query.q, limite: 12 }) });
}

// GET /api/ventas/clientes?q&conDeuda  →  { clientes }
export async function buscarClientes(req, res) {
  const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 60) : '';
  res.json({ clientes: await sql.buscarClientes(pool, q, { conDeuda: req.query.conDeuda === '1' }) });
}

// POST /api/ventas  →  201 { venta }
//   { idCliente, idDocumentoTipo, nombreCliente?, rtnCliente?, credito?,
//     exonerada?: { ordenCompraExenta, constanciaExonerado, registroSag },
//     lineas: [{ idProducto, cantidad, descuento? }],
//     pagos: [{ idFormaPago, monto, referencia? }] }   (en efectivo, monto = lo recibido: la base calcula el vuelto)
export async function crear(req, res) {
  const b = req.body ?? {};
  const lineas = Array.isArray(b.lineas) ? b.lineas : [];
  const pagos = Array.isArray(b.pagos) ? b.pagos : [];
  if (lineas.length === 0) throw new ErrorApi(400, 'La venta no tiene productos.');
  if (lineas.length > 300) throw new ErrorApi(400, 'La venta tiene demasiados productos (máximo 300).');
  if (pagos.length > 10) throw new ErrorApi(400, 'Demasiadas formas de pago.');
  const permisos = req.usuario.permisos;

  const venta = await transaccion(async (c) => {
    const turno = await turnoParaVender(c, req);
    const idSucursal = turno.idSucursal;

    // Documento
    const idDocumentoTipo = Number(b.idDocumentoTipo);
    const doc = (await sql.documentosDeCaja(c, turno.idCaja)).find((d) => d.id === idDocumentoTipo);
    if (!doc) throw errorCampos(400, { idDocumentoTipo: 'Elige el tipo de documento (factura o ticket).' });
    if (!doc.disponible) {
      const motivo = !doc.esFiscal
        ? `La caja «${turno.caja}» no tiene numeración de tickets activa.`
        : !doc.numeracionVigente
          ? `La caja «${turno.caja}» no tiene un rango de facturas del SAR vigente: emite un ticket o registra el rango en Sucursales.`
          : 'Para facturar registra la razón social y el RTN del negocio en Parámetros → Negocio, o emite un ticket.';
      throw errorCampos(400, { idDocumentoTipo: motivo });
    }

    // Cliente
    const cliente = await sql.obtenerCliente(c, leerId(b.idCliente, 'El cliente no existe.'));
    if (!cliente || !cliente.activo) throw errorCampos(400, { idCliente: 'El cliente no existe o está desactivado.' });
    const nombreCliente = texto(b.nombreCliente);
    const rtnCliente = soloDigitos(b.rtnCliente ?? '');
    const campos = {};
    if (nombreCliente.length > 150) campos.nombreCliente = 'El nombre no puede pasar de 150 caracteres.';
    if (rtnCliente && !PATRON_RTN.test(rtnCliente)) campos.rtnCliente = 'El RTN tiene 14 dígitos.';
    const ex = b.exonerada ?? null;
    const exonerada = ex ? { ordenCompraExenta: texto(ex.ordenCompraExenta), constanciaExonerado: texto(ex.constanciaExonerado), registroSag: texto(ex.registroSag) } : null;
    if (exonerada) {
      if (!doc.esFiscal) campos.exonerada = 'Solo una factura puede ser exonerada.';
      else if (!exonerada.ordenCompraExenta && !exonerada.constanciaExonerado && !exonerada.registroSag) campos.exonerada = 'Indica la orden de compra exenta, la constancia de exonerado o el registro SAG.';
      else if ([exonerada.ordenCompraExenta, exonerada.constanciaExonerado, exonerada.registroSag].some((x) => x.length > 40)) campos.exonerada = 'Cada dato de exoneración tiene hasta 40 caracteres.';
    }
    if (Object.keys(campos).length) throw errorCampos(400, campos);

    const idVenta = await sql.crearVenta(c, {
      idSucursal,
      idTurno: turno.id,
      idDocumentoTipo,
      idCliente: cliente.id,
      nombreCliente,
      rtnCliente,
      idUsuario: req.usuario.id,
      idMoneda: await sql.monedaPrincipal(c),
      esExonerada: Boolean(exonerada),
      ordenCompraExenta: exonerada?.ordenCompraExenta ?? '',
      constanciaExonerado: exonerada?.constanciaExonerado ?? '',
      registroSag: exonerada?.registroSag ?? '',
    });

    // Líneas
    for (const [i, l] of lineas.entries()) {
      const producto = await productoOperacion(c, idSucursal, Number(l?.idProducto));
      if (!producto) throw new ErrorApi(400, `La línea ${i + 1} tiene un producto que no existe.`, { linea: i });
      const nombre = [producto.nombre, producto.presentacion].filter(Boolean).join(' ');
      if (!producto.activo) throw new ErrorApi(400, `«${nombre}» está desactivado.`, { linea: i });
      if (producto.precio === null) throw new ErrorApi(400, `«${nombre}» no tiene precio en esta sucursal.`, { linea: i });
      const cantidad = Number(l.cantidad);
      if (!cantidadValida(cantidad, producto)) throw new ErrorApi(400, producto.unidad.permiteDecimales ? `Revisa la cantidad de «${nombre}».` : `«${nombre}» se vende en ${producto.unidad.nombre.toLowerCase()} enteras.`, { linea: i });
      const descuento = dinero(l.descuento ?? 0);
      if (descuento === null) throw new ErrorApi(400, `Revisa el descuento de «${nombre}».`, { linea: i });
      if (descuento > 0 && !permisos.has('ventas.descuento')) throw new ErrorApi(403, 'No tienes permiso para dar descuentos.', { codigo: 'sin_permiso' });
      await sql.agregarLinea(c, idVenta, { idProducto: producto.id, cantidad, descuento });
    }
    const total = await sql.totalDetalle(c, idVenta);

    // Pagos: primero los que no son efectivo (no dan vuelto), luego el efectivo; lo que falte, a crédito.
    const formas = [];
    for (const p of pagos) {
      const forma = await sql.formaPago(c, Number(p?.idFormaPago));
      if (!forma || !forma.activo || forma.esCredito) throw errorCampos(400, { pagos: 'Elige una forma de pago válida.' });
      const monto = dinero(p.monto);
      if (!monto) throw errorCampos(400, { pagos: `Indica el monto pagado con ${forma.nombre.toLowerCase()}.` });
      const referencia = texto(p.referencia);
      if (forma.requiereReferencia && !referencia) throw errorCampos(400, { pagos: `Indica la referencia del pago con ${forma.nombre.toLowerCase()}.` });
      if (referencia.length > 60) throw errorCampos(400, { pagos: 'La referencia no puede pasar de 60 caracteres.' });
      formas.push({ forma, monto, referencia });
    }
    formas.sort((a, z) => Number(a.forma.esEfectivo) - Number(z.forma.esEfectivo));
    let restante = total;
    const idMoneda = await sql.monedaPrincipal(c);
    for (const { forma, monto, referencia } of formas) {
      if (!forma.esEfectivo && monto > restante + 0.001) throw errorCampos(400, { pagos: `El pago con ${forma.nombre.toLowerCase()} (L ${monto.toFixed(2)}) pasa de lo que falta cobrar (L ${restante.toFixed(2)}).` });
      const aplicado = forma.esEfectivo ? Math.min(monto, restante) : monto;
      if (aplicado <= 0) continue;
      await sql.agregarPago(c, idVenta, { idFormaPago: forma.id, idMoneda, montoRecibido: monto, montoAplicado: redondear(aplicado), referencia });
      restante = redondear(restante - aplicado);
    }
    if (restante > 0) {
      if (b.credito !== true) throw errorCampos(400, { pagos: `Falta cobrar L ${restante.toFixed(2)}.` });
      if (!permisos.has('ventas.credito')) throw new ErrorApi(403, 'No tienes permiso para vender al crédito.', { codigo: 'sin_permiso' });
      if (!cliente.permiteCredito) throw errorCampos(400, { idCliente: `«${cliente.nombre}» no tiene crédito: elige un cliente con crédito o cobra todo.` });
      const credito = (await sql.formasPago(c)).find((f) => f.esCredito);
      if (credito) await sql.agregarPago(c, idVenta, { idFormaPago: credito.id, idMoneda, montoRecibido: restante, montoAplicado: restante, referencia: '' });
    }

    await sql.confirmarVenta(c, idVenta);
    const confirmada = await detalle(c, idVenta);
    await bitacora(c, req, 'venta_confirmada', 'tbl_ventas', idVenta, null, { numero: confirmada.numeroDocumento, total: confirmada.total, saldo: confirmada.saldo });
    return confirmada;
  });
  res.status(201).json({ venta });
}

// GET /api/ventas?idSucursal&desde&hasta&estado&idDocumentoTipo&idCliente&idTurno&buscar&pagina
//   →  { ventas, total, resumen, pagina, porPagina, idSucursal, sucursales }
export async function listar(req, res) {
  const q = req.query;
  const { idSucursal, sucursales } = await sucursalDeConsulta(pool, req);
  const fecha = (v) => (typeof v === 'string' && PATRON_FECHA.test(v) && !Number.isNaN(Date.parse(v)) ? v : '');
  const entero = (v) => (Number.isInteger(Number(v)) && Number(v) > 0 ? Number(v) : null);
  const pagina = Math.max(1, Number.parseInt(q.pagina, 10) || 1);
  const porPagina = 50;
  const r = await sql.listarVentas(pool, {
    idSucursal,
    desde: fecha(q.desde),
    hasta: fecha(q.hasta),
    estado: ['pagada', 'pendiente', 'anulada'].includes(q.estado) ? q.estado : '',
    idDocumentoTipo: entero(q.idDocumentoTipo),
    idCliente: entero(q.idCliente),
    idTurno: entero(q.idTurno),
    buscar: typeof q.buscar === 'string' ? q.buscar.trim().slice(0, 60) : '',
    limite: porPagina,
    desplazamiento: (pagina - 1) * porPagina,
  });
  res.json({ ...r, pagina, porPagina, idSucursal, sucursales });
}

// GET /api/ventas/:id  →  { venta, turnoAbierto }   (turnoAbierto: el usuario puede devolver efectivo)
export async function obtener(req, res) {
  const venta = await detalle(pool, leerId(req.params.id));
  if (!venta || venta.estado === 'en_proceso') throw new ErrorApi(404, 'La venta no existe.');
  req.query.idSucursal = String(venta.idSucursal);
  await sucursalDeConsulta(pool, req);
  if (!req.usuario.permisos.has('ventas.ver') && venta.idUsuario !== req.usuario.id) throw new ErrorApi(404, 'La venta no existe.');
  const turno = await turnoAbiertoDeUsuario(pool, req.usuario.id);
  res.json({ venta, turnoAbierto: Boolean(turno && turno.idSucursal === req.sesion.idSucursal) });
}

// POST /api/ventas/:id/anular  { motivo }  →  { venta }   (ventas.anular)
// La mercadería regresa al inventario. No se anula si tiene abonos o devoluciones aplicadas (lo revisa la base).
export async function anular(req, res) {
  const motivo = textoLargo(req.body?.motivo);
  if (!motivo) throw errorCampos(400, { motivo: 'Indica por qué se anula la venta.' });
  if (motivo.length > 500) throw errorCampos(400, { motivo: 'El motivo no puede pasar de 500 caracteres.' });
  const venta = await transaccion(async (c) => {
    const v = await sql.bloquearVenta(c, leerId(req.params.id));
    if (!v || v.estado === 'en_proceso') throw new ErrorApi(404, 'La venta no existe.');
    if (v.estado === 'anulada') throw new ErrorApi(400, `La venta ${v.numeroDocumento} ya está anulada.`);
    if (v.idSucursal !== req.sesion.idSucursal) throw new ErrorApi(400, `La venta es de «${v.sucursal}»: inicia sesión en esa sucursal para anularla.`);
    await sql.anularVenta(c, v.id, req.usuario.id, motivo);
    await bitacora(c, req, 'venta_anulada', 'tbl_ventas', v.id, { estado: v.estado, total: v.total, saldo: v.saldo }, { estado: 'anulada', motivo });
    return detalle(c, v.id);
  });
  res.json({ venta });
}
