import { apiGet, apiPatch, apiPost } from './api_cliente.js';

// Sucursales con sus totales (requiere sucursales.ver):
//   { sucursales: [{ id, codigo, nombre, codigoEstablecimiento, direccion, municipio, departamento,
//                    telefono, correo, esPrincipal, activo, creadoEn, actualizadoEn, actualizadoPor,
//                    usuarios, cajas }],
//     departamentos: [texto] }
export function listarSucursales() {
  return apiGet('/sucursales');
}

// Una sucursal con sus usuarios asignados (listaUsuarios) y sus cajas (listaCajas).
//   { sucursal, departamentos }
export function obtenerSucursal(id) {
  return apiGet(`/sucursales/${id}`);
}

// Crea una sucursal (requiere sucursales.editar). Devuelve la sucursal creada.
export async function crearSucursal(datos) {
  const { sucursal } = await apiPost('/sucursales', datos);
  return sucursal;
}

// Edita una sucursal (requiere sucursales.editar).
//   datos: { ...campos, activo, original }  (original = datos al abrir la pantalla, para el 409)
export async function editarSucursal(id, datos) {
  const { sucursal } = await apiPatch(`/sucursales/${id}`, datos);
  return sucursal;
}
