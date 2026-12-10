// Reemplaza servidor/utils/utl_respaldos.js: en la demo no hay servicio ni carpeta de respaldos.
// La pantalla Respaldos se ve, pero indica que el servicio no está funcionando.
import { ErrorApi } from '../../servidor/utils/utl_errores.js';

export const PATRON_ARCHIVO = /^bkp_[A-Za-z0-9_]+\.dump$/;

export async function estadoServicio() {
  return { activo: false, ultimoLatido: null, horas: [], maxHoras: null, dias: null, minimo: null, migracionesPendientes: null };
}
export async function listarRespaldos() {
  return { carpeta: false, respaldos: [] };
}
export async function rutaRespaldo() {
  return null;
}
export async function leerRegistro() {
  return ['La demo corre en el navegador: los respaldos no están disponibles.'];
}
export async function listarOrdenes() {
  return [];
}
export async function leerOrden() {
  return null;
}
export async function crearOrden() {
  throw new ErrorApi(409, 'Los respaldos no están disponibles en la demo.');
}
export async function mantenimiento() {
  return { activo: false, orden: null };
}
