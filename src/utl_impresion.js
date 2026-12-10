// Preferencias de impresión de este equipo (localStorage): cada caja puede tener una impresora
// distinta (térmica de 80 mm o carta), así que se eligen por equipo y no en Parámetros.
const CLAVE = 'pgmz.impresion';

export const FORMATOS_IMPRESION = {
  ticket: { nombre: 'Ticket 80 mm', ayuda: 'Impresora térmica de rollo.' },
  carta: { nombre: 'Carta', ayuda: 'Hoja tamaño carta en impresora normal.' },
};

const PREDETERMINADO = { formato: 'ticket', imprimirAlCobrar: true };

export function leerImpresion() {
  try {
    return { ...PREDETERMINADO, ...JSON.parse(localStorage.getItem(CLAVE)) };
  } catch {
    return { ...PREDETERMINADO };
  }
}
export function guardarImpresion(cambios) {
  const nuevo = { ...leerImpresion(), ...cambios };
  if (!FORMATOS_IMPRESION[nuevo.formato]) nuevo.formato = PREDETERMINADO.formato;
  localStorage.setItem(CLAVE, JSON.stringify(nuevo));
  return nuevo;
}
