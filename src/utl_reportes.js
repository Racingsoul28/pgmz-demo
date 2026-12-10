import { formatoDinero, formatoFechaCorta, formatoFechaHora, formatoNumero, hoyIso } from './utl_formato.js';

// Los seis reportes de Administración › Reportes. Cada uno se abre en su propia pestaña (reportes/<ruta>).
//   permiso → el que pide el servidor para consultarlo
export const REPORTES = [
  { ruta: 'ventas', nombre: 'Ventas', icono: 'ventas', permiso: 'reportes.ver',
    descripcion: 'Venta bruta, devoluciones y venta neta por día, por cajero o por forma de pago.' },
  { ruta: 'productos', nombre: 'Productos y utilidad', icono: 'productos', permiso: 'reportes.ver',
    descripcion: 'Lo más vendido, la utilidad y el margen por producto o categoría, y lo que no se movió.' },
  { ruta: 'inventario', nombre: 'Inventario', icono: 'inventario', permiso: 'reportes.ver',
    descripcion: 'Valor del inventario, productos por reponer y por caducar.' },
  { ruta: 'cuentas', nombre: 'Cuentas por cobrar y por pagar', icono: 'clientes', permiso: 'reportes.ver',
    descripcion: 'Saldos de clientes y proveedores según cuánto tiempo llevan vencidos.' },
  { ruta: 'caja', nombre: 'Cierres de caja', icono: 'caja', permiso: 'reportes.ver',
    descripcion: 'Turnos de caja: esperado, contado y diferencia; faltantes y sobrantes por cajero.' },
  { ruta: 'fiscales', nombre: 'Libros fiscales', icono: 'reportes', permiso: 'reportes.fiscales',
    descripcion: 'Libro de ventas y libro de compras para la declaración del ISV.' },
];

export const buscarReporte = (ruta) => REPORTES.find((r) => r.ruta === ruta);

// ---------------------------------------------------------------------------
// Rangos de fecha rápidos (en la fecha de este equipo)
// ---------------------------------------------------------------------------
const dia = (fecha, sumar = 0) => {
  const f = new Date(fecha);
  f.setDate(f.getDate() + sumar);
  return f;
};

export const RANGOS = [
  { clave: 'hoy', nombre: 'Hoy', calcular: (h) => [hoyIso(h), hoyIso(h)] },
  { clave: 'ayer', nombre: 'Ayer', calcular: (h) => [hoyIso(dia(h, -1)), hoyIso(dia(h, -1))] },
  { clave: 'semana', nombre: 'Esta semana', calcular: (h) => [hoyIso(dia(h, -((h.getDay() + 6) % 7))), hoyIso(h)] },
  { clave: 'mes', nombre: 'Este mes', calcular: (h) => [hoyIso(new Date(h.getFullYear(), h.getMonth(), 1)), hoyIso(h)] },
  {
    clave: 'mesAnterior',
    nombre: 'Mes anterior',
    calcular: (h) => [hoyIso(new Date(h.getFullYear(), h.getMonth() - 1, 1)), hoyIso(new Date(h.getFullYear(), h.getMonth(), 0))],
  },
  { clave: 'anio', nombre: 'Este año', calcular: (h) => [hoyIso(new Date(h.getFullYear(), 0, 1)), hoyIso(h)] },
];

export function calcularRango(clave, hoy = new Date()) {
  const r = RANGOS.find((x) => x.clave === clave) ?? RANGOS[0];
  const [desde, hasta] = r.calcular(hoy);
  return { desde, hasta };
}

export const textoRango = (desde, hasta) =>
  desde === hasta ? formatoFechaCorta(desde) : `${formatoFechaCorta(desde)} al ${formatoFechaCorta(hasta)}`;

// ---------------------------------------------------------------------------
// Columnas
//   { clave, titulo, tipo, total, ocultarMovil, valor(fila), clase(fila) }
//   tipo:  'texto' (por defecto) | 'dinero' | 'numero' | 'porcentaje' | 'fecha' | 'fechaHora' | 'mono'
//   total: true → se suma en el pie de la tabla
//   valor: texto o número que se muestra en lugar de fila[clave] (también se exporta)
// ---------------------------------------------------------------------------
export const esNumerica = (c) => ['dinero', 'numero', 'porcentaje'].includes(c.tipo);

export const valorDe = (c, fila) => (c.valor ? c.valor(fila) : fila[c.clave]);

export function formatear(c, v) {
  if (v === null || v === undefined || v === '') return '—';
  switch (c.tipo) {
    case 'dinero':
      return formatoDinero(v);
    case 'numero':
      return formatoNumero(v);
    case 'porcentaje':
      return `${formatoNumero(v)} %`;
    case 'fecha':
      return formatoFechaCorta(v);
    case 'fechaHora':
      return formatoFechaHora(v);
    default:
      return String(v);
  }
}

// Sumas de las columnas con total: true. «sobrescribir» reemplaza las que no son una suma
// (margen, ticket promedio...).
export function calcularTotales(columnas, filas, sobrescribir = {}) {
  const totales = {};
  for (const c of columnas) {
    if (c.total) totales[c.clave] = Math.round(filas.reduce((s, f) => s + (Number(valorDe(c, f)) || 0), 0) * 1000) / 1000;
  }
  return { ...totales, ...sobrescribir };
}

// Margen % = utilidad / venta sin ISV (en el pie de las tablas).
export const margenTotal = (filas) => {
  const sinIsv = filas.reduce((s, f) => s + (f.ventaSinIsv ?? 0), 0);
  const utilidad = filas.reduce((s, f) => s + (f.utilidad ?? 0), 0);
  return sinIsv ? Math.round((utilidad / sinIsv) * 1000) / 10 : null;
};

// ---------------------------------------------------------------------------
// Exportar a CSV (se abre con Excel): UTF-8 con BOM para las tildes, coma como separador,
// números sin formato (punto decimal) para que Excel los sume. Un texto que empieza con
// = + - @ se antepone con ' para que Excel no lo tome como fórmula.
//   secciones: [{ titulo, columnas, filas, totales }]
// ---------------------------------------------------------------------------
const celda = (v, numerica) => {
  if (v === null || v === undefined) return '';
  if (numerica && typeof v === 'number') return String(v);
  let t = String(v);
  if (/^[=+\-@\t\r]/.test(t)) t = `'${t}`;
  return /[",\n\r]/.test(t) ? `"${t.replaceAll('"', '""')}"` : t;
};

export function exportarCsv(nombreArchivo, encabezado, secciones) {
  const lineas = encabezado.map((t) => celda(t));
  for (const s of secciones) {
    lineas.push('');
    if (s.titulo) lineas.push(celda(s.titulo));
    lineas.push(s.columnas.map((c) => celda(c.titulo)).join(','));
    for (const f of s.filas) lineas.push(s.columnas.map((c) => celda(valorDe(c, f), esNumerica(c))).join(','));
    if (s.totales) {
      lineas.push(s.columnas.map((c, i) => (i === 0 ? celda('Total') : celda(s.totales[c.clave], esNumerica(c)))).join(','));
    }
  }
  const archivo = new Blob([`﻿${lineas.join('\r\n')}\r\n`], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(archivo);
  const enlace = document.createElement('a');
  enlace.href = url;
  enlace.download = nombreArchivo;
  document.body.append(enlace);
  enlace.click();
  enlace.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
