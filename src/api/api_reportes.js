import { apiGet } from './api_cliente.js';

const consulta = (params) => {
  const q = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== '' && v !== null && v !== undefined));
  return q.toString() ? `?${q}` : '';
};

// Todos devuelven además { idSucursal, sucursales, costos, generado } y, los que tienen rango, { desde, hasta }.
// costos = false → las filas no traen costo, utilidad, margen ni valor (falta reportes.costos).

// { idSucursal?, desde, hasta, agrupar: 'dia' | 'cajero' | 'forma' } → { filas }
export const reporteVentas = (filtros) => apiGet(`/reportes/ventas${consulta(filtros)}`);
// { idSucursal?, desde, hasta, agrupar: 'producto' | 'categoria' } → { filas, sinMovimiento }
export const reporteProductos = (filtros) => apiGet(`/reportes/productos${consulta(filtros)}`);
// { idSucursal? } → { existencias, categorias, reponer, caducar }
export const reporteInventario = (filtros) => apiGet(`/reportes/inventario${consulta(filtros)}`);
// { idSucursal?, tipo: 'cobrar' | 'pagar' } → { filas }
export const reporteCuentas = (filtros) => apiGet(`/reportes/cuentas${consulta(filtros)}`);
// { idSucursal?, desde, hasta } → { turnos, cajeros }
export const reporteCaja = (filtros) => apiGet(`/reportes/caja${consulta(filtros)}`);
// { idSucursal?, desde, hasta, libro: 'ventas' | 'compras' } → { filas }   (reportes.fiscales)
export const reporteFiscales = (filtros) => apiGet(`/reportes/fiscales${consulta(filtros)}`);
