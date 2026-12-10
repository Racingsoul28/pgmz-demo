import { pool, transaccion } from '../../db/bd_conexion.js';
import { ErrorApi } from '../../utils/utl_errores.js';
import { ipCliente } from '../../utils/utl_peticion.js';
import { cantidadValida, productoOperacion } from '../../utils/utl_productosBuscar.js';
import { sucursalDeConsulta } from '../../utils/utl_sucursalesAcceso.js';
import { textoLargo, texto } from '../../utils/utl_validacion.js';
import * as sql from './sql_inventarioAjustes.js';
import { lotesDeProducto } from './sql_inventario.js';

// Ajustes de inventario. Se preparan en borrador (inventario.ajustes) y los aplica o anula quien
// tiene inventario.aplicar. Se registran en la sucursal de la sesión.
//   Motivos de conteo (conteo, inicial, correccion): cada línea dice cuánto hay (existencia física);
//     al aplicar se compara con la existencia de ese momento.
//   Motivos de baja (merma, danado, caducado): cada línea dice cuánto se da de baja (cantidad fija).
//   Productos con caducidad: cada línea es de un lote. En conteos se puede indicar un lote nuevo
//     (fecha de caducidad y nº de lote); en bajas, uno existente.
//   Las entradas necesitan costo: si el producto no tiene costo promedio (carga inicial) hay que indicarlo.

export const MOTIVOS = {
  inicial: { nombre: 'Carga de existencias iniciales', tipo: 'conteo' },
  conteo: { nombre: 'Conteo físico', tipo: 'conteo' },
  correccion: { nombre: 'Corrección', tipo: 'conteo' },
  merma: { nombre: 'Merma', tipo: 'baja' },
  danado: { nombre: 'Producto dañado', tipo: 'baja' },
  caducado: { nombre: 'Baja por caducidad', tipo: 'baja' },
};
const esBaja = (motivo) => MOTIVOS[motivo]?.tipo === 'baja';
const PATRON_FECHA = /^\d{4}-\d{2}-\d{2}$/;

function errorCampos(estado, campos, mensaje = 'Revisa los campos marcados.') {
  return new ErrorApi(estado, mensaje, { campos, campo: Object.keys(campos)[0] });
}
const leerId = (v, mensaje = 'El ajuste no existe.') => {
  const n = Number(v);
  if (!Number.isInteger(n) || n <= 0) throw new ErrorApi(404, mensaje);
  return n;
};
const bitacora = (c, req, accion, idRegistro, antes, despues) =>
  c.query(
    `INSERT INTO tbl_bitacora (id_usuario, id_sucursal, accion, tabla, id_registro, datos_antes, datos_despues, ip)
     VALUES ($1, $2, $3, 'tbl_inventario_ajustes', $4, $5, $6, $7)`,
    [req.usuario.id, req.sesion.idSucursal, accion, idRegistro, antes ?? null, despues ?? null, ipCliente(req)],
  );

async function detalle(c, id) {
  const ajuste = await sql.obtenerAjuste(c, id);
  if (!ajuste) return null;
  return { ...ajuste, listaLineas: await sql.lineasDeAjuste(c, id) };
}

// GET /api/inventario/ajustes?idSucursal&estado&pagina  →  { ajustes, total, pagina, porPagina, motivos, idSucursal, sucursales }
export async function listar(req, res) {
  const { idSucursal, sucursales } = await sucursalDeConsulta(pool, req);
  const estado = ['borrador', 'aplicado', 'anulado'].includes(req.query.estado) ? req.query.estado : '';
  const pagina = Math.max(1, Number.parseInt(req.query.pagina, 10) || 1);
  const porPagina = 50;
  const r = await sql.listarAjustes(pool, { idSucursal, estado, limite: porPagina, desplazamiento: (pagina - 1) * porPagina });
  res.json({ ...r, pagina, porPagina, motivos: MOTIVOS, idSucursal, sucursales });
}

// GET /api/inventario/ajustes/:id  →  { ajuste: { ..., listaLineas }, motivos }
// Se ve si es de una sucursal asignada al usuario.
export async function obtener(req, res) {
  const ajuste = await detalle(pool, leerId(req.params.id));
  if (!ajuste) throw new ErrorApi(404, 'El ajuste no existe.');
  req.query.idSucursal = String(ajuste.idSucursal);
  await sucursalDeConsulta(pool, req);
  res.json({ ajuste, motivos: MOTIVOS });
}

function validarEncabezado(cuerpo) {
  const v = { motivo: texto(cuerpo.motivo), observacion: textoLargo(cuerpo.observacion) };
  const campos = {};
  if (!MOTIVOS[v.motivo]) campos.motivo = 'Elige el motivo del ajuste.';
  if (v.observacion.length > 500) campos.observacion = 'La nota no puede pasar de 500 caracteres.';
  if (Object.keys(campos).length) throw errorCampos(400, campos);
  return v;
}

// POST /api/inventario/ajustes  { motivo, observacion? }  →  201 { ajuste }
export async function crear(req, res) {
  const v = validarEncabezado(req.body ?? {});
  const ajuste = await transaccion(async (c) => {
    const id = await sql.crearAjuste(c, { idSucursal: req.sesion.idSucursal, ...v, idUsuario: req.usuario.id });
    await bitacora(c, req, 'ajuste_creado', id, null, v);
    return detalle(c, id);
  });
  res.status(201).json({ ajuste });
}

// Abre el ajuste para modificarlo: existe, está en borrador y es de la sucursal de la sesión.
async function enBorrador(c, req) {
  const id = leerId(req.params.id);
  const ajuste = await sql.bloquearAjuste(c, id);
  if (!ajuste) throw new ErrorApi(404, 'El ajuste no existe.');
  if (ajuste.estado !== 'borrador') throw new ErrorApi(400, `El ajuste ${ajuste.folio} ya está ${ajuste.estado}: no se puede modificar.`, { codigo: 'no_borrador' });
  if (ajuste.idSucursal !== req.sesion.idSucursal) {
    throw new ErrorApi(400, `El ajuste es de «${ajuste.sucursal}»: inicia sesión en esa sucursal para modificarlo.`, { codigo: 'otra_sucursal' });
  }
  return ajuste;
}

// PATCH /api/inventario/ajustes/:id  { motivo, observacion }  →  { ajuste }
// Cambiar entre un motivo de conteo y uno de baja no se permite si ya tiene líneas (cambia lo que significan).
export async function editar(req, res) {
  const v = validarEncabezado(req.body ?? {});
  const ajuste = await transaccion(async (c) => {
    const actual = await enBorrador(c, req);
    if (actual.lineas > 0 && esBaja(actual.motivo) !== esBaja(v.motivo)) {
      throw errorCampos(400, {
        motivo: esBaja(actual.motivo)
          ? 'Ya tiene productos con cantidades a dar de baja: para un conteo, crea otro ajuste o quita los productos.'
          : 'Ya tiene productos contados: para una baja, crea otro ajuste o quita los productos.',
      });
    }
    if (actual.motivo !== v.motivo || actual.observacion !== v.observacion) {
      await sql.guardarAjuste(c, actual.id, v);
      await bitacora(c, req, 'ajuste_editado', actual.id, { motivo: actual.motivo, observacion: actual.observacion }, v);
    }
    return detalle(c, actual.id);
  });
  res.json({ ajuste });
}

// Valida una línea y calcula la existencia física que se guarda.
//   cuerpo: { idProducto, idLote?, numeroLote?, fechaCaducidad?, existenciaFisica (conteo) | cantidad (baja), costoUnitario? }
async function prepararLinea(c, ajuste, cuerpo, actual = null) {
  const idProducto = actual?.idProducto ?? leerId(cuerpo.idProducto, 'El producto no existe.');
  const producto = await productoOperacion(c, ajuste.idSucursal, idProducto);
  if (!producto) throw new ErrorApi(404, 'El producto no existe.');
  if (!producto.controlaExistencia) throw errorCampos(400, { idProducto: `«${producto.nombre}» no controla existencia.` });
  if (!actual && !producto.activo) throw errorCampos(400, { idProducto: `«${producto.nombre}» está inactivo.` });
  const baja = esBaja(ajuste.motivo);
  const campos = {};

  // Lote
  const l = { idProducto, idLote: null, numeroLote: '', fechaCaducidad: '' };
  if (actual) Object.assign(l, { idLote: actual.idLote, numeroLote: actual.numeroLote ?? '', fechaCaducidad: actual.fechaCaducidad ?? '' });
  else if (producto.controlaCaducidad) {
    if (cuerpo.idLote) l.idLote = leerId(cuerpo.idLote, 'El lote no existe.');
    else if (baja) campos.idLote = 'Elige el lote del que se da de baja.';
    else {
      l.numeroLote = texto(cuerpo.numeroLote);
      l.fechaCaducidad = texto(cuerpo.fechaCaducidad);
      if (!PATRON_FECHA.test(l.fechaCaducidad) || Number.isNaN(Date.parse(l.fechaCaducidad))) campos.fechaCaducidad = 'Indica la fecha de caducidad del lote.';
      if (l.numeroLote.length > 40) campos.numeroLote = 'El número de lote no puede pasar de 40 caracteres.';
    }
  }
  if (Object.keys(campos).length) throw errorCampos(400, campos);

  const sistema = await sql.existenciaSistema(c, ajuste.idSucursal, l);
  if (sistema === null) throw errorCampos(400, { idLote: 'El lote no es de este producto o de esta sucursal.' });
  if (!actual && (await sql.lineaRepetida(c, ajuste.id, l))) {
    throw errorCampos(409, { idProducto: producto.controlaCaducidad ? `Ese lote de «${producto.nombre}» ya está en el ajuste.` : `«${producto.nombre}» ya está en el ajuste: cambia su cantidad en la lista.` });
  }

  // Cantidad
  let existenciaFisica;
  if (baja) {
    const cantidad = Number(cuerpo.cantidad);
    if (!cantidadValida(cantidad, producto)) {
      campos.cantidad = producto.unidad.permiteDecimales ? 'Indica cuánto se da de baja (mayor que 0).' : `Indica cuánto se da de baja en ${producto.unidad.nombre.toLowerCase()} enteras.`;
    } else if (cantidad > sistema) campos.cantidad = `Solo hay ${sistema} ${producto.unidad.codigo}${producto.controlaCaducidad ? ' en ese lote' : ''}.`;
    existenciaFisica = sistema - cantidad;
  } else {
    existenciaFisica = Number(cuerpo.existenciaFisica);
    if (cuerpo.existenciaFisica === '' || cuerpo.existenciaFisica == null || !cantidadValida(existenciaFisica, producto, { permitirCero: true })) {
      campos.existenciaFisica = producto.unidad.permiteDecimales ? 'Indica cuánto hay (0 o más).' : 'Indica cuánto hay, en números enteros (0 o más).';
    }
  }

  // Costo: obligatorio en entradas cuando el producto no tiene costo promedio
  let costoUnitario = cuerpo.costoUnitario === '' || cuerpo.costoUnitario == null ? (actual?.costoUnitario ?? null) : Number(cuerpo.costoUnitario);
  if (costoUnitario !== null && (!Number.isFinite(costoUnitario) || costoUnitario < 0 || costoUnitario >= 1e9)) campos.costoUnitario = 'Un costo de 0 o más, sin ISV.';
  const entra = !campos.existenciaFisica && existenciaFisica > sistema;
  if (entra && !campos.costoUnitario && !(costoUnitario > 0) && !(producto.costoPromedio > 0)) {
    campos.costoUnitario = 'Indica el costo unitario sin ISV: el producto todavía no tiene costo.';
  }
  if (Object.keys(campos).length) throw errorCampos(400, campos);
  if (!entra) costoUnitario = null; // las salidas se valoran al costo promedio (el trigger lo pone cuando llega null)
  return { ...l, existenciaFisica, costoUnitario, producto };
}

// POST /api/inventario/ajustes/:id/lineas  →  201 { ajuste }
export async function agregarLinea(req, res) {
  const ajuste = await transaccion(async (c) => {
    const a = await enBorrador(c, req);
    const l = await prepararLinea(c, a, req.body ?? {});
    await sql.agregarLinea(c, a.id, l);
    return detalle(c, a.id);
  });
  res.status(201).json({ ajuste });
}

// PATCH /api/inventario/ajustes/:id/lineas/:idLinea  { existenciaFisica | cantidad, costoUnitario? }  →  { ajuste }
export async function editarLinea(req, res) {
  const idLinea = leerId(req.params.idLinea, 'La línea ya no está en el ajuste.');
  const ajuste = await transaccion(async (c) => {
    const a = await enBorrador(c, req);
    const actual = await sql.obtenerLinea(c, a.id, idLinea);
    if (!actual) throw new ErrorApi(404, 'La línea ya no está en el ajuste.');
    const l = await prepararLinea(c, a, req.body ?? {}, actual);
    await sql.guardarLinea(c, idLinea, l);
    return detalle(c, a.id);
  });
  res.json({ ajuste });
}

// DELETE /api/inventario/ajustes/:id/lineas/:idLinea  →  { ajuste }
export async function quitarLinea(req, res) {
  const idLinea = leerId(req.params.idLinea, 'La línea ya no está en el ajuste.');
  const ajuste = await transaccion(async (c) => {
    const a = await enBorrador(c, req);
    if (!(await sql.obtenerLinea(c, a.id, idLinea))) throw new ErrorApi(404, 'La línea ya no está en el ajuste.');
    await sql.quitarLinea(c, idLinea);
    return detalle(c, a.id);
  });
  res.json({ ajuste });
}

// POST /api/inventario/ajustes/:id/productos  { idCategoria?, sinExistencia? }  →  { ajuste, agregados }
// Solo en conteos: agrega los productos sin lotes que falten, con lo que dice el sistema, para contarlos.
export async function agregarProductos(req, res) {
  const cuerpo = req.body ?? {};
  const idCategoria = cuerpo.idCategoria ? leerId(cuerpo.idCategoria, 'La categoría no existe.') : null;
  const r = await transaccion(async (c) => {
    const a = await enBorrador(c, req);
    if (esBaja(a.motivo)) throw new ErrorApi(400, 'En las bajas se agrega cada producto con la cantidad que se da de baja.');
    const agregados = await sql.agregarProductos(c, a.id, a.idSucursal, { idCategoria, sinExistencia: cuerpo.sinExistencia === true });
    return { ajuste: await detalle(c, a.id), agregados };
  });
  res.json(r);
}

// POST /api/inventario/ajustes/:id/limpiar  →  { ajuste, quitados }   (quita las líneas sin diferencia)
export async function limpiar(req, res) {
  const r = await transaccion(async (c) => {
    const a = await enBorrador(c, req);
    const quitados = await sql.quitarSinDiferencia(c, a.id);
    return { ajuste: await detalle(c, a.id), quitados };
  });
  res.json(r);
}

// POST /api/inventario/ajustes/:id/aplicar  →  { ajuste }   (inventario.aplicar)
export async function aplicar(req, res) {
  const ajuste = await transaccion(async (c) => {
    const a = await enBorrador(c, req);
    if (a.lineas === 0) throw new ErrorApi(400, 'El ajuste no tiene productos.');
    const sinCosto = await sql.entradasSinCosto(c, a.id);
    if (sinCosto.length) throw new ErrorApi(400, `Indica el costo de lo que entra: ${sinCosto.map((n) => `«${n}»`).join(', ')}.`, { codigo: 'sin_costo' });
    await sql.aplicarAjuste(c, a.id, req.usuario.id);
    const aplicado = await detalle(c, a.id);
    await bitacora(c, req, 'ajuste_aplicado', a.id, { estado: 'borrador' }, { estado: 'aplicado', motivo: a.motivo, valor: aplicado.valor });
    return aplicado;
  });
  res.json({ ajuste });
}

// POST /api/inventario/ajustes/:id/anular  { motivo }  →  { ajuste }   (inventario.aplicar)
// Un borrador se anula sin motivo; uno aplicado exige motivo y revierte sus movimientos.
export async function anular(req, res) {
  const motivo = textoLargo(req.body?.motivo);
  if (motivo.length > 500) throw errorCampos(400, { motivo: 'El motivo no puede pasar de 500 caracteres.' });
  const ajuste = await transaccion(async (c) => {
    const a = await sql.bloquearAjuste(c, leerId(req.params.id));
    if (!a) throw new ErrorApi(404, 'El ajuste no existe.');
    if (a.estado === 'anulado') throw new ErrorApi(400, `El ajuste ${a.folio} ya está anulado.`);
    if (a.idSucursal !== req.sesion.idSucursal) throw new ErrorApi(400, `El ajuste es de «${a.sucursal}»: inicia sesión en esa sucursal para anularlo.`);
    if (a.estado === 'aplicado' && !motivo) throw errorCampos(400, { motivo: 'Indica por qué se anula: sus movimientos se revierten.' });
    await sql.anularAjuste(c, a.id, req.usuario.id, motivo);
    await bitacora(c, req, 'ajuste_anulado', a.id, { estado: a.estado }, { estado: 'anulado', motivo });
    return detalle(c, a.id);
  });
  res.json({ ajuste });
}

// DELETE /api/inventario/ajustes/:id  →  { borrado: true }
// Un borrador lo borra quien lo creó o quien puede aplicar ajustes.
export async function borrar(req, res) {
  await transaccion(async (c) => {
    const a = await enBorrador(c, req);
    if (a.idUsuario !== req.usuario.id && !req.usuario.permisos.has('inventario.aplicar')) {
      throw new ErrorApi(403, 'Solo quien lo preparó o quien aplica ajustes puede borrarlo.', { codigo: 'sin_permiso' });
    }
    await sql.borrarAjuste(c, a.id);
    await bitacora(c, req, 'ajuste_borrado', a.id, { motivo: a.motivo, lineas: a.lineas }, null);
  });
  res.json({ borrado: true });
}

// GET /api/inventario/ajustes/lotes/:idProducto  →  { lotes }  (lotes con existencia en la sucursal de la sesión)
export async function lotes(req, res) {
  const idProducto = leerId(req.params.idProducto, 'El producto no existe.');
  res.json({ lotes: await lotesDeProducto(pool, req.sesion.idSucursal, idProducto) });
}
