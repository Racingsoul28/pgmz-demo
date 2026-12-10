import { apiGet, apiPatch, apiPost } from './api_cliente.js';

// Permisos del sistema y tipos de usuario (requiere usuarios.ver).
//   { permisos: [{ id, codigo, modulo, nombre, descripcion, activo, tipos: [idTipo], adicionales }],
//     tipos: [{ id, nombre, descripcion }] }
export function listarPermisos() {
  return apiGet('/permisos');
}

// Crea un permiso (requiere permisos.editar). Devuelve el permiso creado.
//   datos: { modulo, accion, nombre, descripcion, tipos: [idTipo] }
export async function crearPermiso(datos) {
  const { permiso } = await apiPost('/permisos', datos);
  return permiso;
}

// Edita nombre, descripción y tipos de usuario de un permiso (requiere permisos.editar).
//   datos: { nombre, descripcion, tipos: [idTipo] }
export async function editarPermiso(id, datos) {
  const { permiso } = await apiPatch(`/permisos/${id}`, datos);
  return permiso;
}
