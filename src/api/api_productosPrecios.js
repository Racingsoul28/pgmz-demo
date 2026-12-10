import { apiGet, apiPatch, apiPost } from './api_cliente.js';

// Precios por sucursal de los productos activos (requiere productos.ver).
//   filtros: { sucursal, referencia, buscar, categoria, marca, sinPrecio, pagina, porPagina }
//   →  { sucursales, idSucursal, idReferencia, productos: [{ id, codigo, nombre, presentacion, marca, categoria,
//        categoriaPadre, unidad, porcentajeImpuesto, precio, vigenteDesde, precioReferencia, costoPromedio }],
//        total, pagina, porPagina, sinPrecio }
export function listarPrecios(filtros = {}) {
  const q = new URLSearchParams(Object.entries(filtros).filter(([, v]) => v !== '' && v != null && v !== false));
  return apiGet(`/productos-precios${q.size ? `?${q}` : ''}`);
}

// Guarda varios precios de una sucursal (requiere productos.precios). Todos o ninguno.
//   cambios: [{ idProducto, precio, anterior }]  (anterior = precio que se veía; null si no tenía)
//   →  { guardados, precios: [{ idProducto, precio }] }
export function guardarPrecios(idSucursal, cambios) {
  return apiPatch('/productos-precios', { idSucursal, cambios });
}

// Copia precios de una sucursal a otra. Sin aplicar solo cuenta cuántos cambiarían.
//   { origen, destino, idCategoria?, soloSinPrecio?, aplicar? }  →  { productos, aplicado }
export function copiarPrecios(datos) {
  return apiPost('/productos-precios/copiar', datos);
}
