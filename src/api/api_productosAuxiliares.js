import { apiGet, apiPatch, apiPost } from './api_cliente.js';

// Datos auxiliares de los productos (requiere productos.ver o productos.auxiliares):
//   { categorias: [{ id, nombre, idCategoriaPadre, activo, productos, productosTotal, subcategorias, subcategoriasTotal, ... }],
//     marcas:     [{ id, nombre, activo, productos, productosTotal, ... }],
//     unidades:   [{ id, codigo, nombre, permiteDecimales, activo, productos, productosTotal, ... }],
//     impuestos:  [{ id, codigo, nombre, porcentaje, activo, productos, productosTotal }] }
//   productos = productos activos que lo usan; productosTotal = activos o no.
export function listarAuxiliares() {
  return apiGet('/productos-auxiliares');
}

// Crea una categoría, marca o unidad (requiere productos.auxiliares).
//   tipo: 'categorias' | 'marcas' | 'unidades'.  Devuelve { registro, ...todas las listas }.
export function crearAuxiliar(tipo, datos) {
  return apiPost(`/productos-auxiliares/${tipo}`, datos);
}

// Edita una categoría, marca o unidad.  datos: { ...campos, activo, original }
export function editarAuxiliar(tipo, id, datos) {
  return apiPatch(`/productos-auxiliares/${tipo}/${id}`, datos);
}
