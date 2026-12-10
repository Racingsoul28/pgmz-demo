// Validaciones comunes de datos de contacto y fiscales (Honduras).

export const PATRON_TELEFONO = /^[0-9+()\- ]+$/;
export const PATRON_CORREO = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const PATRON_RTN = /^\d{14}$/; // Registro Tributario Nacional: 14 dígitos
export const PATRON_IDENTIDAD = /^\d{13}$/; // DNI: 13 dígitos

// Texto de una línea: recortado y con los espacios repetidos unidos. '' si no es texto.
export const texto = (v) => (typeof v === 'string' ? v.trim().replace(/\s+/g, ' ') : '');
// Texto de varias líneas: solo recortado.
export const textoLargo = (v) => (typeof v === 'string' ? v.trim() : '');
// RTN o identidad: solo los dígitos (se aceptan guiones o espacios al escribirlo).
export const soloDigitos = (v) => (typeof v === 'string' ? v.replace(/[\s-]/g, '') : '');

// Revisa teléfono y correo opcionales; agrega los errores a campos.
export function revisarContacto(v, campos) {
  if (v.telefono && (v.telefono.length > 30 || !PATRON_TELEFONO.test(v.telefono))) {
    campos.telefono = 'Solo números, espacios, guiones, paréntesis y «+» (máx. 30).';
  }
  if (v.correo && (v.correo.length > 120 || !PATRON_CORREO.test(v.correo))) {
    campos.correo = 'Escribe un correo válido, por ejemplo ventas@correo.com.';
  }
}
