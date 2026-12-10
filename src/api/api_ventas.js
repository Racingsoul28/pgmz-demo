import { apiGet, apiPost } from './api_cliente.js';

const consulta = (params) => {
  const q = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== '' && v !== null && v !== undefined));
  return q.toString() ? `?${q}` : '';
};

// Datos del punto de venta: { turno, turnoOtraSucursal, documentos, formasPago, consumidorFinal, parametros }
export const puntoDeVenta = () => apiGet('/ventas/punto');
// { productos }  (con precio y existencia en la sucursal de la sesión)
export const buscarProductosVenta = (q) => apiGet(`/ventas/productos${consulta({ q })}`);
// { clientes }  conDeuda: solo los que deben
export const buscarClientesVenta = (q, conDeuda = false) => apiGet(`/ventas/clientes${consulta({ q, conDeuda: conDeuda ? 1 : '' })}`);
// Confirma la venta completa (líneas y pagos) en una sola transacción → { venta }
export const crearVenta = (datos) => apiPost('/ventas', datos);
// Filtros { idSucursal?, desde?, hasta?, estado?, idDocumentoTipo?, idCliente?, idTurno?, buscar?, pagina? }
export const listarVentas = (filtros = {}) => apiGet(`/ventas${consulta(filtros)}`);
export const obtenerVenta = (id) => apiGet(`/ventas/${id}`);
export const anularVenta = (id, motivo) => apiPost(`/ventas/${id}/anular`, { motivo });
// Devolución completa (ventas.devoluciones): { lineas: [{ idVentaDet, cantidad }], formaReembolso, regresaInventario, motivo } → { venta, devolucion }
export const devolverVenta = (id, datos) => apiPost(`/ventas/${id}/devoluciones`, datos);
