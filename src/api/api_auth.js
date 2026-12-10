// Llamadas al módulo de autenticación del backend (/api/auth).
import { apiGet, apiPost, guardarSesion, borrarSesion, leerSesion } from './api_cliente.js';

// login y cambiar-contrasena devuelven { token, usuario }; el vencimiento (venceEn) ya lo guardó
// api_cliente.js al leer el encabezado X-Sesion-Restante.
function guardarRespuesta({ token, usuario }) {
  const sesion = { ...leerSesion(), token, usuario };
  guardarSesion(sesion);
  return sesion;
}

export async function iniciarSesion(usuario, contrasena) {
  borrarSesion();
  const respuesta = await apiPost('/auth/login', { usuario, contrasena }, { conSesion: false });
  return guardarRespuesta(respuesta);
}

// Valida la sesión guardada y trae el perfil actualizado (permisos, sucursal…).
export async function consultarSesion() {
  const { usuario } = await apiGet('/auth/sesion');
  const sesion = { ...leerSesion(), usuario };
  guardarSesion(sesion);
  return sesion;
}

// El servidor cierra todas las sesiones del usuario y devuelve un token nuevo para este equipo.
export async function cambiarContrasena(contrasenaActual, contrasenaNueva) {
  const respuesta = await apiPost('/auth/cambiar-contrasena', { contrasenaActual, contrasenaNueva });
  return guardarRespuesta(respuesta);
}

export async function cerrarSesion() {
  try {
    if (leerSesion()?.token) await apiPost('/auth/logout');
  } catch {
    // si el servidor no responde o la sesión ya había vencido, igual se cierra en este equipo
  } finally {
    borrarSesion();
  }
}
