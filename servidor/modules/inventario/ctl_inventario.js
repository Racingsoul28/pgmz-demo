import { pool, transaccion } from '../../db/bd_conexion.js';
import { ErrorApi } from '../../utils/utl_errores.js';
import { ipCliente } from '../../utils/utl_peticion.js';
import { buscarProductosOperacion } from '../../utils/utl_productosBuscar.js';
import { sucursalDeConsulta } from '../../utils/utl_sucursalesAcceso.js';
import { texto } from '../../utils/utl_validacion.js';
import * as sql from './sql_inventario.js';

// Existencias por sucursal, ficha de inventario de un producto (lotes y kardex) y su configuración
// (mínimo, máximo y ubicación). Se consulta cualquier sucursal asignada al usuario (?idSucursal=).

const POR_PAGINA = 50;
const MAX_POR_PAGINA = 200;
const PATRON_FECHA = /^\d{4}-\d{2}-\d{2}$/;

const leerId = (v, mensaje = 'El producto no existe.') => {
  const n = Number(v);
  if (!Number.isInteger(n) || n <= 0) throw new ErrorApi(404, mensaje);
  return n;
};
const paginacion = (q, porDefecto = POR_PAGINA) => {
  const pagina = Math.max(1, Number.parseInt(q.pagina, 10) || 1);
  const porPagina = Math.min(MAX_POR_PAGINA, Math.max(1, Number.parseInt(q.porPagina, 10) || porDefecto));
  return { pagina, porPagina, limite: porPagina, desplazamiento: (pagina - 1) * porPagina };
};

// GET /api/inventario?idSucursal&buscar&categoria&estado&pagina&porPagina
//   →  { productos, total, pagina, porPagina, resumen, idSucursal, sucursales, categorias }
export async function listar(req, res) {
  const q = req.query;
  const { idSucursal, sucursales } = await sucursalDeConsulta(pool, req);
  const p = paginacion(q);
  const idCategoria = Number.isInteger(Number(q.categoria)) && Number(q.categoria) > 0 ? Number(q.categoria) : null;
  const estado = ['todos', 'bajo', 'agotados', 'conExistencia', 'caducidad'].includes(q.estado) ? q.estado : 'todos';
  const buscar = typeof q.buscar === 'string' ? q.buscar.trim().slice(0, 80) : '';
  const [lista, categorias] = await Promise.all([
    sql.listarExistencias(pool, { idSucursal, buscar, idCategoria, estado, limite: p.limite, desplazamiento: p.desplazamiento }),
    sql.categorias(pool),
  ]);
  res.json({ ...lista, pagina: p.pagina, porPagina: p.porPagina, idSucursal, sucursales, categorias });
}

// GET /api/inventario/buscar?q=&idSucursal  →  { productos }  (para agregar a ajustes y traslados)
export async function buscar(req, res) {
  const { idSucursal } = await sucursalDeConsulta(pool, req);
  res.json({ productos: await buscarProductosOperacion(pool, { idSucursal, buscar: req.query.q, soloExistencia: true }) });
}

// GET /api/inventario/productos/:id?idSucursal&desde&hasta&pagina
//   →  { producto, sucursales: [existencia por sucursal], lotes, kardex: { movimientos, total, pagina, porPagina }, idSucursal }
// El kardex requiere inventario.kardex (sin él llega vacío con sinPermiso = true).
export async function obtenerProducto(req, res) {
  const id = leerId(req.params.id);
  const { idSucursal } = await sucursalDeConsulta(pool, req);
  const producto = await sql.obtenerExistencia(pool, idSucursal, id);
  if (!producto) throw new ErrorApi(404, 'El producto no existe o no controla existencia.');
  const q = req.query;
  const desde = PATRON_FECHA.test(q.desde ?? '') ? q.desde : null;
  const hasta = PATRON_FECHA.test(q.hasta ?? '') ? q.hasta : null;
  const p = paginacion(q, 50);
  const verKardex = req.usuario.permisos.has('inventario.kardex');
  const [sucursales, lotes, kardex] = await Promise.all([
    sql.existenciasPorSucursal(pool, id, req.usuario.id),
    producto.controlaCaducidad ? sql.lotesDeProducto(pool, idSucursal, id, { conAgotados: q.agotados === '1' }) : [],
    verKardex ? sql.kardex(pool, { idSucursal, idProducto: id, desde, hasta, limite: p.limite, desplazamiento: p.desplazamiento }) : { movimientos: [], total: 0 },
  ]);
  res.json({ producto, sucursales, lotes, kardex: { ...kardex, pagina: p.pagina, porPagina: p.porPagina, sinPermiso: !verKardex }, idSucursal });
}

// PATCH /api/inventario/productos/:id/configuracion  { stockMinimo, stockMaximo?, ubicacion? }  →  { producto }
// Solo en la sucursal de la sesión (requiere inventario.configurar).
export async function configurar(req, res) {
  const id = leerId(req.params.id);
  const cuerpo = req.body ?? {};
  const numero = (v) => (v === '' || v == null ? null : Number(v));
  const v = { stockMinimo: numero(cuerpo.stockMinimo) ?? 0, stockMaximo: numero(cuerpo.stockMaximo), ubicacion: texto(cuerpo.ubicacion) };
  const campos = {};
  const valido = (n) => Number.isFinite(n) && n >= 0 && n < 1e9;
  if (!valido(v.stockMinimo)) campos.stockMinimo = 'Un número mayor o igual que 0.';
  if (v.stockMaximo !== null && !valido(v.stockMaximo)) campos.stockMaximo = 'Un número mayor o igual que 0, o déjalo vacío.';
  else if (v.stockMaximo !== null && !campos.stockMinimo && v.stockMaximo < v.stockMinimo) campos.stockMaximo = 'No puede ser menor que el mínimo.';
  if (v.ubicacion.length > 40) campos.ubicacion = 'La ubicación no puede pasar de 40 caracteres.';
  if (Object.keys(campos).length) throw new ErrorApi(400, 'Revisa los campos marcados.', { campos, campo: Object.keys(campos)[0] });

  const idSucursal = req.sesion.idSucursal;
  const producto = await transaccion(async (c) => {
    const actual = await sql.obtenerExistencia(c, idSucursal, id);
    if (!actual) throw new ErrorApi(404, 'El producto no existe o no controla existencia.');
    for (const k of ['stockMinimo', 'stockMaximo']) {
      if (v[k] !== null && !actual.permiteDecimales && !Number.isInteger(v[k])) campos[k] = `«${actual.unidad}» no admite decimales.`;
    }
    if (Object.keys(campos).length) throw new ErrorApi(400, 'Revisa los campos marcados.', { campos, campo: Object.keys(campos)[0] });
    const antes = { stockMinimo: actual.stockMinimo, stockMaximo: actual.stockMaximo, ubicacion: actual.ubicacion };
    if (JSON.stringify(antes) !== JSON.stringify(v)) {
      await sql.guardarConfiguracion(c, idSucursal, id, v);
      await sql.registrarBitacora(c, {
        idActor: req.usuario.id, idSucursal, accion: 'inventario_configurado', tabla: 'tbl_inventario', idRegistro: id, antes, despues: v, ip: ipCliente(req),
      });
    }
    return sql.obtenerExistencia(c, idSucursal, id);
  });
  res.json({ producto });
}
