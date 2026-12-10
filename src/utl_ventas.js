// Utilidades de Ventas: estados, cálculo del carrito (igual que la base) y el carrito guardado.

export const ESTADOS_VENTA = {
  pagada: { texto: 'Pagada', clase: 'ope_estadoOk' },
  pendiente: { texto: 'Al crédito', clase: 'ope_estadoAlerta' },
  anulada: { texto: 'Anulada', clase: 'ope_estadoPeligro' },
  en_proceso: { texto: 'En proceso', clase: 'ope_estadoNeutro' },
};

export const redondear = (n) => Math.round((n + Number.EPSILON) * 100) / 100;

// Importes de una línea, con la misma fórmula que fn_ventas_det_calcular():
//   precio con ISV incluido → total = bruto − descuento; impuesto = total − total / (1 + %)
//   precio sin ISV          → impuesto = (bruto − descuento) × %; total = bruto − descuento + impuesto
export function calcularLinea({ precio, cantidad, descuento = 0, porcentaje = 0 }, { incluyeIsv = true, exonerada = false } = {}) {
  const pct = exonerada ? 0 : porcentaje;
  const bruto = redondear(cantidad * precio);
  const neto = bruto - descuento;
  if (incluyeIsv) {
    const impuesto = redondear(neto - neto / (1 + pct / 100));
    return { bruto, total: redondear(neto), impuesto, porcentaje: pct };
  }
  const impuesto = redondear((neto * pct) / 100);
  return { bruto, total: redondear(neto + impuesto), impuesto, porcentaje: pct };
}

// Totales del carrito: { total, descuento, exento, gravado15, gravado18, isv15, isv18, articulos }
export function totalesCarrito(lineas, opciones) {
  const t = { total: 0, descuento: 0, exento: 0, gravado15: 0, gravado18: 0, isv15: 0, isv18: 0, articulos: 0 };
  for (const l of lineas) {
    const c = calcularLinea({ precio: l.producto.precio, cantidad: l.cantidad, descuento: l.descuento, porcentaje: l.producto.impuesto?.porcentaje ?? 0 }, opciones);
    t.total += c.total;
    t.descuento += l.descuento ?? 0;
    t.articulos += l.cantidad;
    const base = c.total - c.impuesto; // importe gravado (sin el ISV)
    if (c.porcentaje === 15) {
      t.gravado15 += base;
      t.isv15 += c.impuesto;
    } else if (c.porcentaje === 18) {
      t.gravado18 += base;
      t.isv18 += c.impuesto;
    } else t.exento += c.total;
  }
  for (const k of Object.keys(t)) t[k] = redondear(t[k]);
  return t;
}

// ---- Carrito guardado (sessionStorage): sobrevive a recargar la página o cambiar de pestaña ----
const clave = (idUsuario) => `pgmz.ventaCarrito.${idUsuario}`;

export function leerCarrito(idUsuario) {
  try {
    const c = JSON.parse(sessionStorage.getItem(clave(idUsuario)));
    return c && Array.isArray(c.lineas) ? c : null;
  } catch {
    return null;
  }
}
export function guardarCarrito(idUsuario, carrito) {
  if (!carrito || carrito.lineas.length === 0) sessionStorage.removeItem(clave(idUsuario));
  else sessionStorage.setItem(clave(idUsuario), JSON.stringify(carrito));
}

// Número de documento corto para listas: «TICKET-001-00000012» se deja igual; sin número, el folio V-.
export const numeroVenta = (v) => v.numeroDocumento || `V-${String(v.id).padStart(6, '0')}`;

// Formas de pago de una venta como texto: «Efectivo, Tarjeta»
export const textoPagos = (pagos = []) => [...new Set(pagos.map((p) => p.formaPago))].join(', ');

// Rango autorizado por el SAR como se imprime en la factura: «000-001-01-00000001 al 000-001-01-00000500»
export function rangoAutorizado(v) {
  if (!v.cai) return '';
  const n = (c) => `${v.establecimiento}-${v.puntoEmision}-${v.codigoSar}-${String(c).padStart(8, '0')}`;
  return `${n(v.rangoInicial)} al ${n(v.rangoFinal)}`;
}

// Dirección de la sucursal en una línea.
export const direccionSucursal = (v) => [v.direccionSucursal, v.municipio, v.departamento].filter(Boolean).join(', ');
