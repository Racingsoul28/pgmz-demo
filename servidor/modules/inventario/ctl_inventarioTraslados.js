import { pool, transaccion } from '../../db/bd_conexion.js';
import { ErrorApi } from '../../utils/utl_errores.js';
import { ipCliente } from '../../utils/utl_peticion.js';
import { cantidadValida, productoOperacion } from '../../utils/utl_productosBuscar.js';
import { sucursalDeConsulta } from '../../utils/utl_sucursalesAcceso.js';
import { textoLargo } from '../../utils/utl_validacion.js';
import * as sql from './sql_inventarioTraslados.js';

// Traslados de mercadería entre sucursales (inventario.traslados para prepararlos, enviarlos,
// recibirlos y anularlos; inventario.ver para consultarlos).
//   - Se preparan y envían desde la sucursal de origen (la de la sesión).
//   - Los recibe la sucursal destino (iniciando sesión en ella): entra todo lo enviado; si llegó
//     distinto, se recibe y la diferencia se registra con un ajuste.
//   - Un borrador se anula o borra; uno enviado se anula con motivo desde el origen antes de que
//     lo reciban, y la mercadería regresa.
//   - Productos con caducidad: se puede elegir el lote; si no, sale de los que vencen primero.

function errorCampos(estado, campos, mensaje = 'Revisa los campos marcados.') {
  return new ErrorApi(estado, mensaje, { campos, campo: Object.keys(campos)[0] });
}
const leerId = (v, mensaje = 'El traslado no existe.') => {
  const n = Number(v);
  if (!Number.isInteger(n) || n <= 0) throw new ErrorApi(404, mensaje);
  return n;
};
const bitacora = (c, req, accion, idRegistro, antes, despues) =>
  c.query(
    `INSERT INTO tbl_bitacora (id_usuario, id_sucursal, accion, tabla, id_registro, datos_antes, datos_despues, ip)
     VALUES ($1, $2, $3, 'tbl_inventario_traslados', $4, $5, $6, $7)`,
    [req.usuario.id, req.sesion.idSucursal, accion, idRegistro, antes ?? null, despues ?? null, ipCliente(req)],
  );

async function detalle(c, id) {
  const traslado = await sql.obtenerTraslado(c, id);
  if (!traslado) return null;
  return { ...traslado, listaLineas: await sql.lineasDeTraslado(c, id) };
}

// GET /api/inventario/traslados?idSucursal&estado&pagina  →  { traslados, total, porRecibir, destinos, pagina, porPagina, idSucursal, sucursales }
export async function listar(req, res) {
  const { idSucursal, sucursales } = await sucursalDeConsulta(pool, req);
  const estado = ['borrador', 'enviado', 'recibido', 'anulado', 'porRecibir'].includes(req.query.estado) ? req.query.estado : '';
  const pagina = Math.max(1, Number.parseInt(req.query.pagina, 10) || 1);
  const porPagina = 50;
  const r = await sql.listarTraslados(pool, { idSucursal, estado, limite: porPagina, desplazamiento: (pagina - 1) * porPagina });
  res.json({ ...r, destinos: await sql.destinos(pool, req.sesion.idSucursal), pagina, porPagina, idSucursal, sucursales });
}

// GET /api/inventario/traslados/:id  →  { traslado: { ..., listaLineas }, destinos }
// Se ve si el origen o el destino es una sucursal asignada al usuario.
export async function obtener(req, res) {
  const traslado = await detalle(pool, leerId(req.params.id));
  if (!traslado) throw new ErrorApi(404, 'El traslado no existe.');
  const { sucursales } = await sucursalDeConsulta(pool, req);
  if (!sucursales.some((s) => s.id === traslado.idOrigen || (s.id === traslado.idDestino && traslado.estado !== 'borrador'))) throw new ErrorApi(404, 'El traslado no existe.');
  res.json({ traslado, destinos: await sql.destinos(pool, traslado.idOrigen) });
}

async function validarEncabezado(c, cuerpo, idOrigen) {
  const v = { idDestino: Number(cuerpo.idDestino), observacion: textoLargo(cuerpo.observacion) };
  const campos = {};
  if (!(await sql.destinos(c, idOrigen)).some((s) => s.id === v.idDestino)) campos.idDestino = 'Elige la sucursal a la que se envía.';
  if (v.observacion.length > 500) campos.observacion = 'La nota no puede pasar de 500 caracteres.';
  if (Object.keys(campos).length) throw errorCampos(400, campos);
  return v;
}

// POST /api/inventario/traslados  { idDestino, observacion? }  →  201 { traslado }
export async function crear(req, res) {
  const traslado = await transaccion(async (c) => {
    const v = await validarEncabezado(c, req.body ?? {}, req.sesion.idSucursal);
    const id = await sql.crearTraslado(c, { idOrigen: req.sesion.idSucursal, ...v, idUsuario: req.usuario.id });
    await bitacora(c, req, 'traslado_creado', id, null, v);
    return detalle(c, id);
  });
  res.status(201).json({ traslado });
}

// Abre el traslado para modificarlo: en borrador y desde la sucursal de origen.
async function enBorrador(c, req) {
  const t = await sql.bloquearTraslado(c, leerId(req.params.id));
  if (!t) throw new ErrorApi(404, 'El traslado no existe.');
  if (t.estado !== 'borrador') throw new ErrorApi(400, `El traslado ${t.folio} ya está ${t.estado}: no se puede modificar.`, { codigo: 'no_borrador' });
  if (t.idOrigen !== req.sesion.idSucursal) throw new ErrorApi(400, `El traslado sale de «${t.origen}»: inicia sesión en esa sucursal para modificarlo.`, { codigo: 'otra_sucursal' });
  return t;
}

// PATCH /api/inventario/traslados/:id  { idDestino, observacion }  →  { traslado }
export async function editar(req, res) {
  const traslado = await transaccion(async (c) => {
    const t = await enBorrador(c, req);
    const v = await validarEncabezado(c, req.body ?? {}, t.idOrigen);
    if (v.idDestino !== t.idDestino || v.observacion !== t.observacion) {
      await sql.guardarTraslado(c, t.id, v);
      await bitacora(c, req, 'traslado_editado', t.id, { idDestino: t.idDestino, observacion: t.observacion }, v);
    }
    return detalle(c, t.id);
  });
  res.json({ traslado });
}

// Valida la cantidad de una línea contra la existencia del origen (sumando las demás líneas del producto).
async function revisarCantidad(c, t, producto, idLote, cantidad, idExcluir = null) {
  const nombre = [producto.nombre, producto.presentacion].filter(Boolean).join(' ');
  if (!cantidadValida(cantidad, producto)) {
    throw errorCampos(400, { cantidad: producto.unidad.permiteDecimales ? 'Indica cuánto se envía (mayor que 0).' : `Indica cuánto se envía en ${producto.unidad.nombre.toLowerCase()} enteras.` });
  }
  const hay = await sql.existenciaOrigen(c, t.idOrigen, producto.id, idLote);
  if (hay === null) throw errorCampos(400, { idLote: 'El lote no es de este producto o de esta sucursal.' });
  const otras = await sql.cantidadEnOtrasLineas(c, t.id, producto.id, idLote, idExcluir);
  if (cantidad + otras > hay + 1e-9) {
    throw errorCampos(400, { cantidad: `Solo hay ${hay} ${producto.unidad.codigo} de «${nombre}»${idLote ? ' en ese lote' : ''}${otras ? ` (y ${otras} ya están en el traslado)` : ''}.` });
  }
}

// POST /api/inventario/traslados/:id/lineas  { idProducto, idLote?, cantidad }  →  201 { traslado }
export async function agregarLinea(req, res) {
  const b = req.body ?? {};
  const traslado = await transaccion(async (c) => {
    const t = await enBorrador(c, req);
    const producto = await productoOperacion(c, t.idOrigen, leerId(b.idProducto, 'El producto no existe.'));
    if (!producto) throw new ErrorApi(404, 'El producto no existe.');
    if (!producto.controlaExistencia) throw errorCampos(400, { idProducto: `«${producto.nombre}» no controla existencia.` });
    if (!producto.activo) throw errorCampos(400, { idProducto: `«${producto.nombre}» está inactivo.` });
    const idLote = producto.controlaCaducidad && b.idLote ? leerId(b.idLote, 'El lote no existe.') : null;
    if (await sql.lineaRepetida(c, t.id, producto.id, idLote)) {
      throw errorCampos(409, { idProducto: `«${producto.nombre}»${idLote ? ' (ese lote)' : ''} ya está en el traslado: cambia su cantidad en la lista.` });
    }
    const cantidad = Number(b.cantidad);
    await revisarCantidad(c, t, producto, idLote, cantidad);
    await sql.agregarLinea(c, t.id, { idProducto: producto.id, idLote, cantidad });
    return detalle(c, t.id);
  });
  res.status(201).json({ traslado });
}

// PATCH /api/inventario/traslados/:id/lineas/:idLinea  { cantidad }  →  { traslado }
export async function editarLinea(req, res) {
  const idLinea = leerId(req.params.idLinea, 'La línea ya no está en el traslado.');
  const traslado = await transaccion(async (c) => {
    const t = await enBorrador(c, req);
    const linea = await sql.obtenerLinea(c, t.id, idLinea);
    if (!linea) throw new ErrorApi(404, 'La línea ya no está en el traslado.');
    const producto = await productoOperacion(c, t.idOrigen, linea.idProducto);
    const cantidad = Number(req.body?.cantidad);
    await revisarCantidad(c, t, producto, linea.idLote, cantidad, idLinea);
    await sql.guardarLinea(c, idLinea, cantidad);
    return detalle(c, t.id);
  });
  res.json({ traslado });
}

// DELETE /api/inventario/traslados/:id/lineas/:idLinea  →  { traslado }
export async function quitarLinea(req, res) {
  const idLinea = leerId(req.params.idLinea, 'La línea ya no está en el traslado.');
  const traslado = await transaccion(async (c) => {
    const t = await enBorrador(c, req);
    if (!(await sql.obtenerLinea(c, t.id, idLinea))) throw new ErrorApi(404, 'La línea ya no está en el traslado.');
    await sql.quitarLinea(c, idLinea);
    return detalle(c, t.id);
  });
  res.json({ traslado });
}

// POST /api/inventario/traslados/:id/enviar  →  { traslado }   (sale del inventario del origen)
export async function enviar(req, res) {
  const traslado = await transaccion(async (c) => {
    const t = await enBorrador(c, req);
    if (t.lineas === 0) throw new ErrorApi(400, 'El traslado no tiene productos.');
    await sql.enviarTraslado(c, t.id, req.usuario.id);
    const enviado = await detalle(c, t.id);
    await bitacora(c, req, 'traslado_enviado', t.id, { estado: 'borrador' }, { estado: 'enviado', destino: t.destino, valor: enviado.valor });
    return enviado;
  });
  res.json({ traslado });
}

// POST /api/inventario/traslados/:id/recibir  →  { traslado }   (entra al inventario del destino)
export async function recibir(req, res) {
  const traslado = await transaccion(async (c) => {
    const t = await sql.bloquearTraslado(c, leerId(req.params.id));
    if (!t) throw new ErrorApi(404, 'El traslado no existe.');
    if (t.estado !== 'enviado') throw new ErrorApi(400, `El traslado ${t.folio} está ${t.estado}: solo se recibe uno enviado.`);
    if (t.idDestino !== req.sesion.idSucursal) throw new ErrorApi(400, `El traslado va para «${t.destino}»: inicia sesión en esa sucursal para recibirlo.`, { codigo: 'otra_sucursal' });
    await sql.recibirTraslado(c, t.id, req.usuario.id);
    await bitacora(c, req, 'traslado_recibido', t.id, { estado: 'enviado' }, { estado: 'recibido', origen: t.origen, valor: t.valor });
    return detalle(c, t.id);
  });
  res.json({ traslado });
}

// POST /api/inventario/traslados/:id/anular  { motivo }  →  { traslado }
// Desde el origen: un borrador sin motivo; uno enviado (sin recibir) con motivo, y la mercadería regresa.
export async function anular(req, res) {
  const motivo = textoLargo(req.body?.motivo);
  if (motivo.length > 500) throw errorCampos(400, { motivo: 'El motivo no puede pasar de 500 caracteres.' });
  const traslado = await transaccion(async (c) => {
    const t = await sql.bloquearTraslado(c, leerId(req.params.id));
    if (!t) throw new ErrorApi(404, 'El traslado no existe.');
    if (t.estado === 'anulado') throw new ErrorApi(400, `El traslado ${t.folio} ya está anulado.`);
    if (t.estado === 'recibido') throw new ErrorApi(400, `El traslado ${t.folio} ya se recibió: para regresar la mercadería haz otro traslado de vuelta.`);
    if (t.idOrigen !== req.sesion.idSucursal) throw new ErrorApi(400, `El traslado sale de «${t.origen}»: inicia sesión en esa sucursal para anularlo.`);
    if (t.estado === 'enviado' && !motivo) throw errorCampos(400, { motivo: 'Indica por qué se anula: la mercadería regresa a esta sucursal.' });
    await sql.anularTraslado(c, t.id, req.usuario.id, motivo);
    await bitacora(c, req, 'traslado_anulado', t.id, { estado: t.estado }, { estado: 'anulado', motivo });
    return detalle(c, t.id);
  });
  res.json({ traslado });
}

// DELETE /api/inventario/traslados/:id  →  { borrado: true }   (un borrador, desde el origen)
export async function borrar(req, res) {
  await transaccion(async (c) => {
    const t = await enBorrador(c, req);
    await sql.borrarTraslado(c, t.id);
    await bitacora(c, req, 'traslado_borrado', t.id, { destino: t.destino, lineas: t.lineas }, null);
  });
  res.json({ borrado: true });
}
