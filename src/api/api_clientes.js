import { apiDelete, apiGet, apiPatch, apiPost } from './api_cliente.js';

// Clientes con su cuenta (requiere clientes.ver):
//   { clientes: [{ id, codigo, nombre, rtn, identidad, telefono, correo, direccion, permiteCredito, limiteCredito,
//                  diasCredito, esExonerado, observacion, activo, esFijo, saldo, saldoVencido, ventasPendientes,
//                  vencimientoMasAntiguo, contactos, contacto, ultimaCompra, ... }] }
export function listarClientes() {
  return apiGet('/clientes');
}

// Un cliente con listaContactos.  →  { cliente }
export function obtenerCliente(id) {
  return apiGet(`/clientes/${id}`);
}

// Crea (requiere clientes.editar). Devuelve el cliente.
export async function crearCliente(datos) {
  const { cliente } = await apiPost('/clientes', datos);
  return cliente;
}

// Edita.  datos: { ...campos, activo, original }
export async function editarCliente(id, datos) {
  const { cliente } = await apiPatch(`/clientes/${id}`, datos);
  return cliente;
}

// Contactos: cada uno devuelve la lista actualizada.
export const contactosCliente = (id) => ({
  agregar: async (datos) => (await apiPost(`/clientes/${id}/contactos`, datos)).contactos,
  editar: async (idContacto, datos) => (await apiPatch(`/clientes/${id}/contactos/${idContacto}`, datos)).contactos,
  quitar: async (idContacto) => (await apiDelete(`/clientes/${id}/contactos/${idContacto}`)).contactos,
});
