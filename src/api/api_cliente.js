// Cliente de la API: guarda la sesión, envía el token y unifica los errores.
const API_URL = import.meta.env.VITE_API_URL ?? '/api';
const CLAVE_SESION = 'pgmz.sesion';
const ENCABEZADO_RESTANTE = 'X-Sesion-Restante';

// ---- Sesión en sessionStorage: { token, usuario, venceEn } -------------------------
// venceEn se calcula con el reloj de este equipo a partir de los segundos que informa el servidor.
export function leerSesion() {
  try {
    return JSON.parse(sessionStorage.getItem(CLAVE_SESION));
  } catch {
    return null;
  }
}

export function guardarSesion(sesion) {
  sessionStorage.setItem(CLAVE_SESION, JSON.stringify(sesion));
}

export function borrarSesion() {
  sessionStorage.removeItem(CLAVE_SESION);
}

// ---- Avisos al contexto de autenticación ---------------------------------------
// ctx_auth.jsx registra qué hacer cuando la sesión se renueva, deja de ser válida,
// el servidor rechaza una acción por falta de permiso o está en mantenimiento (restaurando).
let oyentes = { renovada: () => {}, perdida: () => {}, sinPermiso: () => {}, mantenimiento: () => {} };
export function escucharSesion(nuevos) {
  oyentes = { ...oyentes, ...nuevos };
}

// Error con los datos que manda el backend: { error: { mensaje, detalles: { codigo, campo } } }
export class ErrorApi extends Error {
  constructor(estado, mensaje, detalles = {}) {
    super(mensaje);
    this.estado = estado;
    this.codigo = detalles.codigo;
    this.campo = detalles.campo;
    this.detalles = detalles;
  }
}

// Petición a la API. Con conSesion (por defecto) envía el token guardado.
export async function pedir(metodo, ruta, cuerpo, { conSesion = true } = {}) {
  const token = conSesion ? leerSesion()?.token : null;
  let respuesta;
  try {
    respuesta = await fetch(`${API_URL}${ruta}`, {
      method: metodo,
      headers: {
        ...(cuerpo !== undefined && { 'Content-Type': 'application/json' }),
        ...(token && { Authorization: `Bearer ${token}` }),
      },
      body: cuerpo !== undefined ? JSON.stringify(cuerpo) : undefined,
    });
  } catch {
    throw new ErrorApi(0, 'No se pudo conectar con el servidor. Revisa la conexión e inténtalo de nuevo.');
  }

  const restante = respuesta.headers.get(ENCABEZADO_RESTANTE);
  if (restante !== null) {
    const venceEn = Date.now() + Number(restante) * 1000;
    guardarSesion({ ...leerSesion(), venceEn });
    oyentes.renovada(venceEn);
  }

  const texto = await respuesta.text();
  let datos = null;
  try {
    datos = texto ? JSON.parse(texto) : null;
  } catch {
    // respuesta que no es JSON (p. ej. un proxy caído): se trata abajo como error genérico
  }

  if (!respuesta.ok) {
    const error = new ErrorApi(
      respuesta.status,
      datos?.error?.mensaje ?? 'El servidor no respondió correctamente. Inténtalo de nuevo.',
      datos?.error?.detalles,
    );
    // 401 = la sesión ya no sirve; 423 con sesión = el usuario se bloqueó y el servidor cerró la sesión.
    if (token && (respuesta.status === 401 || respuesta.status === 423)) oyentes.perdida(error.message);
    // 403 sin_permiso: se avisa en una ventana y se vuelven a pedir los permisos (pudieron cambiar).
    if (token && respuesta.status === 403 && error.codigo === 'sin_permiso') oyentes.sinPermiso(error.message);
    // 503 mantenimiento: se está restaurando un respaldo; se muestra el aviso a pantalla completa.
    if (respuesta.status === 503 && error.codigo === 'mantenimiento') oyentes.mantenimiento();
    throw error;
  }
  return datos;
}

// Descarga un archivo con la sesión (el token va en el encabezado, por eso no sirve un enlace
// común): lo baja completo y lo entrega al navegador con el nombre indicado.
// ¿El navegador deja elegir dónde guardar (USB, otra carpeta)? Edge y Chrome solo lo permiten
// en un sitio seguro (https o localhost); en la red local por http se descarga normal.
export const puedeElegirDestino = () => typeof window.showSaveFilePicker === 'function' && window.isSecureContext;

// Descarga un archivo de la API. Con { elegirDestino: true } y si el navegador lo permite, primero
// pregunta dónde guardarlo. Devuelve false si la persona cancela esa ventana.
export async function apiDescargar(ruta, nombreArchivo, { elegirDestino = false } = {}) {
  const token = leerSesion()?.token;
  let destino = null;
  if (elegirDestino && puedeElegirDestino()) {
    try {
      destino = await window.showSaveFilePicker({ suggestedName: nombreArchivo });
    } catch (e) {
      if (e?.name === 'AbortError') return false;
      destino = null; // el navegador no lo permitió: descarga normal
    }
  }
  let respuesta;
  try {
    respuesta = await fetch(`${API_URL}${ruta}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
  } catch {
    throw new ErrorApi(0, 'No se pudo conectar con el servidor. Revisa la conexión e inténtalo de nuevo.');
  }
  if (!respuesta.ok) {
    let datos = null;
    try {
      datos = await respuesta.json();
    } catch {
      // sin cuerpo JSON
    }
    const error = new ErrorApi(respuesta.status, datos?.error?.mensaje ?? 'No se pudo descargar el archivo.', datos?.error?.detalles);
    if (token && respuesta.status === 401) oyentes.perdida(error.message);
    if (token && respuesta.status === 403 && error.codigo === 'sin_permiso') oyentes.sinPermiso(error.message);
    if (respuesta.status === 503 && error.codigo === 'mantenimiento') oyentes.mantenimiento();
    throw error;
  }
  if (destino) {
    const escritura = await destino.createWritable();
    await respuesta.body.pipeTo(escritura); // cierra el archivo al terminar
    return true;
  }
  const enlace = document.createElement('a');
  enlace.href = URL.createObjectURL(await respuesta.blob());
  enlace.download = nombreArchivo;
  document.body.append(enlace);
  enlace.click();
  enlace.remove();
  setTimeout(() => URL.revokeObjectURL(enlace.href), 10_000);
  return true;
}

export const apiGet = (ruta, opciones) => pedir('GET', ruta, undefined, opciones);
export const apiPost = (ruta, cuerpo, opciones) => pedir('POST', ruta, cuerpo ?? {}, opciones);
export const apiPatch = (ruta, cuerpo, opciones) => pedir('PATCH', ruta, cuerpo ?? {}, opciones);
export const apiDelete = (ruta, opciones) => pedir('DELETE', ruta, undefined, opciones);
