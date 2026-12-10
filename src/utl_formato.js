import { config } from './cfg_general.js';

const dinero = new Intl.NumberFormat(config.locale, { style: 'currency', currency: config.moneda });
const numero = new Intl.NumberFormat(config.locale);
const fechaLarga = new Intl.DateTimeFormat(config.locale, { weekday: 'long', day: 'numeric', month: 'long' });

export const formatoDinero = (valor) => dinero.format(valor);
export const formatoNumero = (valor) => numero.format(valor);
export const formatoFecha = (fecha) => {
  const texto = fechaLarga.format(fecha);
  return texto.charAt(0).toUpperCase() + texto.slice(1);
};

export function saludo(fecha = new Date()) {
  const hora = fecha.getHours();
  if (hora < 12) return 'Buenos días';
  if (hora < 19) return 'Buenas tardes';
  return 'Buenas noches';
}

const fechaHora = new Intl.DateTimeFormat(config.locale, { dateStyle: 'medium', timeStyle: 'short' });
export const formatoFechaHora = (fecha) => fechaHora.format(new Date(fecha));

// Fecha de hoy en este equipo como «2026-12-04» (se compara como texto con las del servidor).
export function hoyIso(fecha = new Date()) {
  const dos = (n) => String(n).padStart(2, '0');
  return `${fecha.getFullYear()}-${dos(fecha.getMonth() + 1)}-${dos(fecha.getDate())}`;
}

// Fecha sin hora que manda el servidor como «2026-12-04» (sin pasar por la zona horaria).
const fechaCorta = new Intl.DateTimeFormat(config.locale, { dateStyle: 'medium' });
export function formatoFechaCorta(texto) {
  const [a, m, d] = String(texto).split('-').map(Number);
  return a && m && d ? fechaCorta.format(new Date(a, m - 1, d)) : '';
}
