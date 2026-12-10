// Apoyo para el aplicativo Inventario: textos de estado, lotes, kardex y ajustes.
import { formatoFechaCorta } from './utl_formato.js';
import { textoCantidad } from './utl_productos.js';

export const ESTADOS_EXISTENCIA = {
  agotado: { texto: 'Agotado', clase: 'ope_estadoPeligro' },
  bajo: { texto: 'Por reponer', clase: 'ope_estadoAlerta' },
  normal: { texto: 'Normal', clase: 'ope_estadoOk' },
};

export const ESTADOS_LOTE = {
  vencido: { texto: 'Vencido', clase: 'ope_estadoPeligro' },
  por_vencer: { texto: 'Por vencer', clase: 'ope_estadoAlerta' },
  vigente: { texto: 'Vigente', clase: 'ope_estadoOk' },
};

export const ESTADOS_DOCUMENTO = {
  borrador: { texto: 'Borrador', clase: 'ope_estadoNeutro' },
  aplicado: { texto: 'Aplicado', clase: 'ope_estadoOk' },
  anulado: { texto: 'Anulado', clase: 'ope_estadoPeligro' },
};

// «Vence hoy», «Venció hace 3 días», «Vence en 12 días»
export function textoVencimiento(dias) {
  if (dias === null || dias === undefined) return '';
  if (dias < 0) return dias === -1 ? 'Venció ayer' : `Venció hace ${-dias} días`;
  if (dias === 0) return 'Vence hoy';
  if (dias === 1) return 'Vence mañana';
  return `Vence en ${dias} días`;
}

// «Lote L1 · vence el 8 dic 2026» (o solo la fecha si no tiene número)
export const textoLote = (l) => [l.numeroLote && `Lote ${l.numeroLote}`, l.fechaCaducidad && `vence el ${formatoFechaCorta(l.fechaCaducidad)}`].filter(Boolean).join(' · ');

// Cantidad con signo para el kardex: «+12 UND», «−3 UND»
export const textoMovimiento = (n, unidad) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${textoCantidad(Math.abs(n), unidad)}`;

// Los motivos que dan de baja una cantidad fija (los demás son conteos: se indica cuánto hay).
export const esBaja = (motivo) => ['merma', 'danado', 'caducado'].includes(motivo);

export const AYUDA_MOTIVO = {
  inicial: 'Para empezar a usar el sistema: indica cuánto hay de cada producto y su costo sin ISV.',
  conteo: 'Cuenta lo que hay en el anaquel y la bodega: el sistema calcula la diferencia al aplicarlo.',
  correccion: 'Corrige una existencia equivocada indicando cuánto hay realmente.',
  merma: 'Da de baja lo que se perdió (robo, consumo, faltantes): indica la cantidad.',
  danado: 'Da de baja lo que se dañó y no se puede vender: indica la cantidad.',
  caducado: 'Da de baja lo que venció: elige el lote y la cantidad.',
};

// Número escrito por el usuario a número (acepta coma decimal). '' → null.
export function leerNumero(texto) {
  const t = String(texto ?? '').trim().replace(',', '.');
  if (t === '') return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : NaN;
}

// Error de una cantidad según la unidad ('' si está bien).
export function errorCantidad(texto, permiteDecimales, { permitirCero = false, nombre = 'la cantidad' } = {}) {
  const n = leerNumero(texto);
  if (n === null || Number.isNaN(n)) return `Indica ${nombre}.`;
  if (permitirCero ? n < 0 : n <= 0) return permitirCero ? 'Debe ser 0 o más.' : 'Debe ser mayor que 0.';
  if (!permiteDecimales && !Number.isInteger(n)) return 'Esta unidad no admite decimales.';
  if (Math.abs(Math.round(n * 1000) - n * 1000) > 1e-6) return 'Hasta 3 decimales.';
  return '';
}

export const ESTADOS_TRASLADO = {
  borrador: { texto: 'Borrador', clase: 'ope_estadoNeutro' },
  enviado: { texto: 'En camino', clase: 'ope_estadoAlerta' },
  recibido: { texto: 'Recibido', clase: 'ope_estadoOk' },
  anulado: { texto: 'Anulado', clase: 'ope_estadoPeligro' },
};
