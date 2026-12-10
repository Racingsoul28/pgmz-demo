import { apiGet, apiPatch, apiPost } from './api_cliente.js';

// Tipo de usuario como lo devuelve el servidor:
//   { id, nombre, descripcion, activo, creadoEn, actualizadoEn, usuarios, usuariosActivos,
//     permisos: [idPermiso] }   ← solo los permisos activos de su perfil

// Todos los tipos de usuario, también los inactivos (requiere usuarios.ver).
export async function listarTiposUsuario() {
  const { tipos } = await apiGet('/usuarios-tipos');
  return tipos;
}

// Un tipo de usuario (requiere usuarios.ver).
export async function obtenerTipoUsuario(id) {
  const { tipo } = await apiGet(`/usuarios-tipos/${id}`);
  return tipo;
}

// Crea un tipo de usuario activo (requiere usuarios.permisos). Devuelve el tipo creado.
//   datos: { nombre, descripcion, permisos: [idPermiso] }
export async function crearTipoUsuario(datos) {
  const { tipo } = await apiPost('/usuarios-tipos', datos);
  return tipo;
}

// Edita un tipo de usuario (requiere usuarios.permisos). Devuelve el tipo actualizado.
//   datos: { nombre, descripcion, activo, permisos: [idPermiso], original }
//   original: datos editables como estaban al abrir; si otro los cambió, error 409 con codigo "modificado".
export async function editarTipoUsuario(id, datos) {
  const { tipo } = await apiPatch(`/usuarios-tipos/${id}`, datos);
  return tipo;
}
