import { apiDelete, apiGet, apiPatch, apiPost } from './api_cliente.js';

// Proveedores con totales (requiere proveedores.ver):
//   { proveedores: [{ id, codigo, nombre, razonSocial, rtn, telefono, correo, direccion, diasCredito, diasVisita,
//                     observacion, activo, productos, contactos, contacto, saldo, borradores, ... }], dias }
export function listarProveedores() {
  return apiGet('/proveedores');
}

// Un proveedor con listaContactos y listaProductos.  →  { proveedor, dias }
export function obtenerProveedor(id) {
  return apiGet(`/proveedores/${id}`);
}

// Crea (requiere proveedores.editar). Devuelve el proveedor.
export async function crearProveedor(datos) {
  const { proveedor } = await apiPost('/proveedores', datos);
  return proveedor;
}

// Edita.  datos: { ...campos, activo, original }
export async function editarProveedor(id, datos) {
  const { proveedor } = await apiPatch(`/proveedores/${id}`, datos);
  return proveedor;
}

// Contactos: cada uno devuelve la lista actualizada.
export const contactosProveedor = (id) => ({
  agregar: async (datos) => (await apiPost(`/proveedores/${id}/contactos`, datos)).contactos,
  editar: async (idContacto, datos) => (await apiPatch(`/proveedores/${id}/contactos/${idContacto}`, datos)).contactos,
  quitar: async (idContacto) => (await apiDelete(`/proveedores/${id}/contactos/${idContacto}`)).contactos,
});

// Productos que surte: devuelven { productos, preferidoAnterior? }.
export const asignarProducto = (id, datos) => apiPost(`/proveedores/${id}/productos`, datos);
export const editarAsignacion = (id, idProducto, datos) => apiPatch(`/proveedores/${id}/productos/${idProducto}`, datos);
export const quitarAsignacion = (id, idProducto) => apiDelete(`/proveedores/${id}/productos/${idProducto}`);
