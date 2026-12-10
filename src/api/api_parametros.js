import { apiGet, apiPatch } from './api_cliente.js';

// Parámetros que el usuario puede ver, por grupo:
//   { grupos: [{ id, titulo, descripcion, puedeEditar,
//                parametros: [{ id, clave, valor, tipoDato, nombre, descripcion, editable,
//                               actualizadoEn, actualizadoPor, reglas }] }] }
export async function listarParametros() {
  const { grupos } = await apiGet('/parametros');
  return grupos;
}

// Guarda varios parámetros a la vez. Devuelve los grupos actualizados.
//   cambios: [{ id, valor, anterior }]  (anterior = valor que se tenía en pantalla)
export async function guardarParametros(cambios) {
  const { grupos } = await apiPatch('/parametros', { cambios });
  return grupos;
}
