// Validaciones comunes de datos de contacto y fiscales (Honduras).
// El servidor revisa lo mismo (backend/src/utils/utl_validacion.js).

const PATRON_TELEFONO = /^[0-9+()\- ]+$/;
const PATRON_CORREO = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const limpio = (v) => String(v ?? '').trim().replace(/\s+/g, ' ');
export const soloDigitos = (v) => String(v ?? '').replace(/[\s-]/g, '');

// Cada una devuelve el mensaje de error o '' si está bien (vacío = bien: son opcionales).
export const errorTelefono = (v) =>
  limpio(v) && (limpio(v).length > 30 || !PATRON_TELEFONO.test(limpio(v))) ? 'Solo números, espacios, guiones, paréntesis y «+» (máx. 30).' : '';
export const errorCorreo = (v) =>
  limpio(v) && (limpio(v).length > 120 || !PATRON_CORREO.test(limpio(v))) ? 'Escribe un correo válido, por ejemplo ventas@correo.com.' : '';
export const errorRtn = (v) => (soloDigitos(v) && !/^\d{14}$/.test(soloDigitos(v)) ? 'El RTN son 14 dígitos (puedes escribirlo con guiones).' : '');
export const errorIdentidad = (v) =>
  soloDigitos(v) && !/^\d{13}$/.test(soloDigitos(v)) ? 'La identidad son 13 dígitos (puedes escribirla con guiones).' : '';
export const errorLargo = (v, max, nombre) => (String(v ?? '').trim().length > max ? `${nombre} no puede pasar de ${max} caracteres.` : '');

// "08011990123456" → "0801-1990-123456";  "0801199012345" → "0801-1990-12345"
export function textoRtn(v) {
  const d = soloDigitos(v);
  return /^\d{13,14}$/.test(d) ? `${d.slice(0, 4)}-${d.slice(4, 8)}-${d.slice(8)}` : String(v ?? '');
}
export const textoIdentidad = textoRtn;
