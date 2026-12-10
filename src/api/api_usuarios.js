import { apiDelete, apiGet, apiPatch, apiPost } from './api_cliente.js';

// Lista de usuarios del sistema (requiere el permiso usuarios.ver).
export async function listarUsuarios() {
  const { usuarios } = await apiGet('/usuarios');
  return usuarios;
}

// Opciones para el formulario de alta (requiere usuarios.editar).
//   { tipos: [{ id, nombre, descripcion }], sucursales: [{ id, codigo, nombre, esPrincipal }] }
export function listarCatalogosUsuario() {
  return apiGet('/usuarios/catalogos');
}

// Crea un usuario con contraseña temporal (requiere usuarios.editar). Devuelve el usuario creado.
//   datos: { usuario, nombre, correo, contrasena, idTipo, idSucursal }
export async function crearUsuario(datos) {
  const { usuario } = await apiPost('/usuarios', datos);
  return usuario;
}

// Activa o desactiva un usuario (requiere usuarios.editar). Devuelve el usuario actualizado.
export async function cambiarEstadoUsuario(id, activo) {
  const { usuario } = await apiPatch(`/usuarios/${id}/estado`, { activo });
  return usuario;
}

// Un usuario (requiere usuarios.ver).
export async function obtenerUsuario(id) {
  const { usuario } = await apiGet(`/usuarios/${id}`);
  return usuario;
}

// Permisos de un usuario (requiere usuarios.ver).
//   { heredados: [{ id, codigo, modulo, nombre, descripcion }],
//     adicionales: [{ id, codigo, modulo, nombre, descripcion, activo, motivo, asignadoEn, asignadoPor,
//                     venceEn, vigente, heredado }] }
export function listarPermisosUsuario(id) {
  return apiGet(`/usuarios/${id}/permisos`);
}

// Asigna un permiso adicional (requiere usuarios.permisos). Devuelve los permisos del usuario actualizados.
//   datos: { idPermiso, motivo, venceEn? }   venceEn: fecha y hora ISO; sin ella no vence.
export function agregarPermisoUsuario(id, datos) {
  return apiPost(`/usuarios/${id}/permisos`, datos);
}

// Retira un permiso adicional (requiere usuarios.permisos). Devuelve los permisos del usuario actualizados.
// Si ya no lo tenía: error 404 con codigo "no_asignado" y detalles.permisos = permisos actuales.
export function retirarPermisoUsuario(id, idPermiso) {
  return apiDelete(`/usuarios/${id}/permisos/${idPermiso}`);
}

// Edita un usuario (requiere usuarios.editar). Devuelve el usuario actualizado.
//   datos: { usuario, nombre, correo, idTipo, idSucursal, activo, contrasena?, desbloquear?, original }
//   original: datos editables como estaban al abrir; si otro los cambió, error 409 con codigo "modificado".
export async function editarUsuario(id, datos) {
  const { usuario } = await apiPatch(`/usuarios/${id}`, datos);
  return usuario;
}
