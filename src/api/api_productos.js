import { apiDelete, apiGet, apiPatch, apiPost } from './api_cliente.js';

// Lista paginada de productos (requiere productos.ver). Precio y existencia: los de la sucursal de la sesión.
//   filtros: { buscar, categoria, marca, estado: 'activos' | 'inactivos' | 'todos', pagina, porPagina }
//   →  { productos: [...], total, pagina, porPagina, totales: { total, activos } }
export function listarProductos(filtros = {}) {
  const q = new URLSearchParams(Object.entries(filtros).filter(([, v]) => v !== '' && v != null));
  return apiGet(`/productos${q.size ? `?${q}` : ''}`);
}

// Un producto con listaCodigos, listaPrecios, historialPrecios, listaExistencias, listaProveedores y movimientos.
export async function obtenerProducto(id) {
  const { producto } = await apiGet(`/productos/${id}`);
  return producto;
}

// Crea un producto (requiere productos.editar; el precio, productos.precios). Devuelve el producto.
export async function crearProducto(datos) {
  const { producto } = await apiPost('/productos', datos);
  return producto;
}

// Edita los datos generales.  datos: { ...campos, activo, original }
export async function editarProducto(id, datos) {
  const { producto } = await apiPatch(`/productos/${id}`, datos);
  return producto;
}

// Códigos de barras (requieren productos.editar). Cada uno devuelve el producto actualizado.
export async function agregarCodigoBarras(id, datos) {
  const { producto } = await apiPost(`/productos/${id}/codigos`, datos);
  return producto;
}

export async function editarCodigoBarras(id, idCodigo, datos) {
  const { producto } = await apiPatch(`/productos/${id}/codigos/${idCodigo}`, datos);
  return producto;
}

export async function quitarCodigoBarras(id, idCodigo) {
  const { producto } = await apiDelete(`/productos/${id}/codigos/${idCodigo}`);
  return producto;
}
