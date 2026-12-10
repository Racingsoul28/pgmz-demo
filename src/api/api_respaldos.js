import { apiDelete, apiDescargar, apiGet, apiPost } from './api_cliente.js';

const ruta = (archivo) => `/respaldos/${encodeURIComponent(archivo)}`;

// Estado del aplicativo Respaldos:
//   { servicio: { activo, ultimoLatido, horas, maxHoras, dias, minimo, migracionesPendientes },
//     carpeta, respaldos: [{ archivo, fecha, motivo, motivoTexto, tamano, verificacion }],
//     ordenes: [{ id, tipo, archivo, usuario, solicitada, estado, mensaje, fin, archivoCreado }],
//     anteriores: [{ nombre, tamano }], registro: ['[fecha] texto', …],
//     ultimaDescarga: { fecha, usuario, archivo } | null }
export const consultarRespaldos = () => apiGet('/respaldos');

// Las órdenes las ejecuta el servicio de respaldos: devuelven { orden } enseguida (202).
export const respaldarAhora = () => apiPost('/respaldos');
export const verificarRespaldo = (archivo) => apiPost(`${ruta(archivo)}/verificar`);
export const restaurarRespaldo = (archivo, datos) => apiPost(`${ruta(archivo)}/restaurar`, datos);

// → false si la persona canceló la ventana «Guardar como».
export const descargarRespaldo = (archivo) => apiDescargar(`${ruta(archivo)}/descargar`, archivo, { elegirDestino: true });
export const borrarBaseAnterior = (nombre) => apiDelete(`/respaldos/anteriores/${encodeURIComponent(nombre)}`);

// Pública (no exige sesión): { activo, orden, resultado } — se consulta durante el mantenimiento.
export const consultarMantenimiento = (idOrden) =>
  apiGet(`/mantenimiento${idOrden ? `?orden=${encodeURIComponent(idOrden)}` : ''}`, { conSesion: false });
