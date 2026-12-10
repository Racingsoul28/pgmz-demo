import { pool, transaccion } from '../../db/bd_conexion.js';
import { ErrorApi } from '../../utils/utl_errores.js';
import { ipCliente } from '../../utils/utl_peticion.js';
import { validarPrecio } from '../productos/val_productos.js';
import * as sql from './sql_productosPrecios.js';

// Precios de venta por sucursal (ISV incluido).
// Reglas:
//   - Solo productos activos y sucursales activas reciben precios nuevos.
//   - Cada cambio guarda el precio anterior en el historial (el trigger cierra el vigente) y queda
//     en la bitácora (cambiar_precio).
//   - Se guardan varios a la vez: todos o ninguno. Cada cambio lleva el precio que se veía en
//     pantalla («anterior»); si otro lo cambió mientras tanto responde 409.
//   - Copiar precios de una sucursal a otra solo toca los productos cuyo precio es distinto.

const POR_PAGINA = 100;
const MAX_CAMBIOS = 500;

const leerId = (v) => {
  const n = Number(v);
  return Number.isInteger(n) && n > 0 ? n : null;
};

async function sucursalActiva(c, id, campo = 'idSucursal') {
  const sucursales = await sql.listarSucursales(c);
  const s = sucursales.find((x) => x.id === id);
  if (!s) throw new ErrorApi(400, 'La sucursal elegida no existe.', { campo });
  if (!s.activo) throw new ErrorApi(400, `La sucursal «${s.nombre}» está inactiva: no se le pueden registrar precios.`, { campo });
  return s;
}

// GET /api/productos-precios?sucursal=&referencia=&buscar=&categoria=&marca=&sinPrecio=1&pagina=
//   →  { sucursales, idSucursal, idReferencia, productos, total, pagina, porPagina, sinPrecio }
// sucursal por omisión: la de la sesión. referencia: otra sucursal para comparar (opcional).
export async function listar(req, res) {
  const q = req.query;
  const sucursales = await sql.listarSucursales(pool);
  const existe = (id) => sucursales.some((s) => s.id === id);
  const idSucursal = existe(leerId(q.sucursal)) ? leerId(q.sucursal) : req.sesion.idSucursal;
  const idReferencia = existe(leerId(q.referencia)) && leerId(q.referencia) !== idSucursal ? leerId(q.referencia) : null;
  const pagina = Math.max(1, Number.parseInt(q.pagina, 10) || 1);
  const porPagina = Math.min(200, Math.max(1, Number.parseInt(q.porPagina, 10) || POR_PAGINA));

  const [{ productos, total }, sinPrecio] = await Promise.all([
    sql.listarPrecios(pool, {
      idSucursal,
      idReferencia,
      buscar: typeof q.buscar === 'string' ? q.buscar.trim().slice(0, 80) : '',
      idCategoria: leerId(q.categoria),
      idMarca: leerId(q.marca),
      soloSinPrecio: q.sinPrecio === '1' || q.sinPrecio === 'true',
      limite: porPagina,
      desplazamiento: (pagina - 1) * porPagina,
    }),
    sql.contarSinPrecio(pool, idSucursal),
  ]);
  res.json({ sucursales, idSucursal, idReferencia, productos, total, pagina, porPagina, sinPrecio });
}

// PATCH /api/productos-precios  { idSucursal, cambios: [{ idProducto, precio, anterior }] }
//   →  { guardados: n, precios: [{ idProducto, precio }] }
// anterior = precio vigente que se veía (null si no tenía). Errores por producto en detalles.campos
// (clave = idProducto); 409 codigo "conflicto" con detalles.actuales = [{ idProducto, precio }].
export async function guardar(req, res) {
  const cuerpo = req.body ?? {};
  const idSucursal = leerId(cuerpo.idSucursal);
  if (!idSucursal) throw new ErrorApi(400, 'Indica la sucursal.', { campo: 'idSucursal' });
  if (!Array.isArray(cuerpo.cambios) || cuerpo.cambios.length === 0) throw new ErrorApi(400, 'No hay precios para guardar.');
  if (cuerpo.cambios.length > MAX_CAMBIOS) throw new ErrorApi(400, `Se guardan como máximo ${MAX_CAMBIOS} precios a la vez.`);

  const campos = {};
  const cambios = [];
  const vistos = new Set();
  for (const c of cuerpo.cambios) {
    const idProducto = leerId(c?.idProducto);
    if (!idProducto || vistos.has(idProducto)) throw new ErrorApi(400, 'La lista de cambios no es válida.');
    vistos.add(idProducto);
    const r = validarPrecio(c.precio);
    if (r.error) campos[idProducto] = r.error;
    const anterior = c.anterior === null || c.anterior === undefined || c.anterior === '' ? null : Number(c.anterior);
    cambios.push({ idProducto, precio: r.precio, anterior });
  }
  if (Object.keys(campos).length) throw new ErrorApi(400, 'Revisa los precios marcados.', { campos });

  const idActor = req.usuario.id;
  const resultado = await transaccion(async (c) => {
    await sucursalActiva(c, idSucursal);
    const actuales = new Map((await sql.bloquearPrecios(c, idSucursal, cambios.map((x) => x.idProducto))).map((p) => [p.id, p]));
    const reglas = {};
    const conflictos = [];
    for (const x of cambios) {
      const p = actuales.get(x.idProducto);
      if (!p) reglas[x.idProducto] = 'El producto ya no existe.';
      else if (!p.activo) reglas[x.idProducto] = 'El producto está inactivo: actívalo para cambiar su precio.';
      else if (p.precio !== x.anterior) conflictos.push({ idProducto: x.idProducto, precio: p.precio });
    }
    if (Object.keys(reglas).length) throw new ErrorApi(400, 'Revisa los precios marcados.', { campos: reglas });
    if (conflictos.length) {
      throw new ErrorApi(
        409,
        conflictos.length === 1
          ? 'Otra persona cambió uno de estos precios mientras lo editabas. Revisa el precio actual y vuelve a guardar.'
          : `Otra persona cambió ${conflictos.length} de estos precios mientras los editabas. Revisa los precios actuales y vuelve a guardar.`,
        { codigo: 'conflicto', actuales: conflictos },
      );
    }
    const guardados = [];
    for (const x of cambios) {
      if (actuales.get(x.idProducto).precio === x.precio) continue; // sin cambio real
      await sql.registrarPrecio(c, { idProducto: x.idProducto, idSucursal, precio: x.precio, idActor });
      guardados.push({ idProducto: x.idProducto, precio: x.precio });
    }
    return guardados;
  });

  res.json({ guardados: resultado.length, precios: resultado });
}

// POST /api/productos-precios/copiar  { origen, destino, idCategoria?, soloSinPrecio?, aplicar? }
//   →  { productos: n, aplicado }
// Sin aplicar (o aplicar = false) solo cuenta cuántos precios cambiarían (vista previa).
export async function copiar(req, res) {
  const cuerpo = req.body ?? {};
  const origen = leerId(cuerpo.origen);
  const destino = leerId(cuerpo.destino);
  if (!origen) throw new ErrorApi(400, 'Elige la sucursal de la que se copian los precios.', { campo: 'origen' });
  if (!destino) throw new ErrorApi(400, 'Elige la sucursal a la que se copian los precios.', { campo: 'destino' });
  if (origen === destino) throw new ErrorApi(400, 'Elige dos sucursales distintas.', { campo: 'destino' });
  const filtro = { idOrigen: origen, idDestino: destino, idCategoria: leerId(cuerpo.idCategoria), soloSinPrecio: cuerpo.soloSinPrecio === true };
  const idActor = req.usuario.id;

  const resultado = await transaccion(async (c) => {
    const sucursales = await sql.listarSucursales(c);
    if (!sucursales.some((s) => s.id === origen)) throw new ErrorApi(400, 'La sucursal de origen no existe.', { campo: 'origen' });
    const sDestino = await sucursalActiva(c, destino, 'destino');
    if (cuerpo.aplicar === true) {
      await c.query('LOCK TABLE tbl_productos_precios IN SHARE ROW EXCLUSIVE MODE');
    }
    const lista = await sql.preciosParaCopiar(c, filtro);
    if (cuerpo.aplicar !== true || lista.length === 0) return { productos: lista.length, aplicado: false };
    for (const x of lista) await sql.registrarPrecio(c, { idProducto: x.idProducto, idSucursal: destino, precio: x.precio, idActor });
    await sql.registrarBitacora(c, {
      idActor,
      idSucursal: req.usuario.idSucursal,
      accion: 'precios_copiados',
      tabla: 'tbl_productos_precios',
      idRegistro: destino,
      despues: { origen, destino: sDestino.id, idCategoria: filtro.idCategoria, soloSinPrecio: filtro.soloSinPrecio, productos: lista.length },
      ip: ipCliente(req),
    });
    return { productos: lista.length, aplicado: true };
  });

  res.json(resultado);
}
