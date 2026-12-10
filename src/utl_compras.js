// Apoyo para el aplicativo Compras: estados, vencimiento de las compras al crédito e importes.
import { formatoDinero } from './utl_formato.js';

export const ESTADOS_COMPRA = {
  borrador: { texto: 'Borrador', clase: 'ope_estadoNeutro' },
  recibida: { texto: 'Recibida', clase: 'ope_estadoOk' },
  anulada: { texto: 'Anulada', clase: 'ope_estadoPeligro' },
};

// Estado del pago de una compra recibida: { texto, clase } (null si no aplica)
export function estadoPago(c) {
  if (c.estado !== 'recibida') return null;
  if (c.condicion === 'contado') return { texto: 'De contado', clase: 'ope_estadoOk' };
  if (c.saldo <= 0) return { texto: 'Pagada', clase: 'ope_estadoOk' };
  if (c.diasParaVencer === null || c.diasParaVencer === undefined) return { texto: 'Por pagar', clase: 'ope_estadoAlerta' };
  if (c.diasParaVencer < 0) return { texto: c.diasParaVencer === -1 ? 'Venció ayer' : `Venció hace ${-c.diasParaVencer} días`, clase: 'ope_estadoPeligro' };
  if (c.diasParaVencer === 0) return { texto: 'Vence hoy', clase: 'ope_estadoPeligro' };
  return { texto: c.diasParaVencer === 1 ? 'Vence mañana' : `Vence en ${c.diasParaVencer} días`, clase: c.diasParaVencer <= 7 ? 'ope_estadoAlerta' : 'ope_estadoNeutro' };
}

// Importe en la moneda de la compra: «L 1,250.00» o «$ 48.00»
export const importe = (valor, compra) => (compra?.monedaPrincipal === false ? `${compra.simboloMoneda} ${formatoDinero(valor).replace(/^[^\d-]+/, '')}` : formatoDinero(valor));

// Totales de las líneas por tasa de ISV (lo mismo que calcula la base al recibir).
export function totalesLineas(lineas) {
  const t = { subtotal: 0, descuento: 0, exento: 0, gravado15: 0, gravado18: 0, isv15: 0, isv18: 0, total: 0 };
  for (const l of lineas) {
    const base = l.total - l.impuesto;
    t.subtotal += Math.round(l.cantidad * l.costoUnitario * 100) / 100;
    t.descuento += l.descuento;
    if (l.porcentajeImpuesto === 15) {
      t.gravado15 += base;
      t.isv15 += l.impuesto;
    } else if (l.porcentajeImpuesto === 18) {
      t.gravado18 += base;
      t.isv18 += l.impuesto;
    } else t.exento += base;
    t.total += l.total;
  }
  return Object.fromEntries(Object.entries(t).map(([k, v]) => [k, Math.round(v * 100) / 100]));
}

// Monto de un pago en su moneda: «L 402.00» o «$ 15.00»
export const montoPago = (p) => (p.monedaPrincipal ? formatoDinero(p.monto) : `${p.simboloMoneda} ${formatoDinero(p.monto).replace(/^[^\d-]+/, '')}`);

// ISV que puede llevar una línea de compra (como venga en la factura del proveedor)
export const OPCIONES_ISV = [
  { valor: 0, nombre: 'Exento' },
  { valor: 15, nombre: 'ISV 15 %' },
  { valor: 18, nombre: 'ISV 18 %' },
];
