import { apiDelete, apiGet, apiPatch, apiPost } from './api_cliente.js';

const consulta = (params) => {
  const q = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== '' && v !== null && v !== undefined));
  return q.toString() ? `?${q}` : '';
};

// Lista (compras.ver): filtros { idSucursal?, estado?, idProveedor?, buscar?, pagina? }
//   →  { compras, total, pagina, porPagina, resumen, idSucursal, sucursales }
export const listarCompras = (filtros = {}) => apiGet(`/compras${consulta(filtros)}`);
export const opcionesCompras = () => apiGet('/compras/opciones'); // { proveedores, monedas, formasPago, hoy }
export const obtenerCompra = (id) => apiGet(`/compras/${id}`); // { compra: { ..., listaLineas, pagos } }
// Productos para agregar, con el último costo de ese proveedor: { productos }
export const buscarProductosCompra = (q, idProveedor) => apiGet(`/compras/productos${consulta({ q, idProveedor })}`);

// Todas devuelven { compra }.
export const crearCompra = (datos) => apiPost('/compras', datos);
export const editarCompra = (id, datos) => apiPatch(`/compras/${id}`, datos);
export const borrarCompra = (id) => apiDelete(`/compras/${id}`);
export const agregarLineaCompra = (id, datos) => apiPost(`/compras/${id}/lineas`, datos);
export const editarLineaCompra = (id, idLinea, datos) => apiPatch(`/compras/${id}/lineas/${idLinea}`, datos);
export const quitarLineaCompra = (id, idLinea) => apiDelete(`/compras/${id}/lineas/${idLinea}`);
export const cambiarIsvCompra = (id, sinIsv) => apiPatch(`/compras/${id}/isv`, { sinIsv }); // todas las líneas exentas o con el ISV de su producto
export const recibirCompra = (id) => apiPost(`/compras/${id}/recibir`);
export const anularCompra = (id, motivo) => apiPost(`/compras/${id}/anular`, { motivo }); // compras.anular
export const pagarCompra = (id, datos) => apiPost(`/compras/${id}/pagos`, datos); // compras.pagos
export const anularPagoCompra = (id, idPago, motivo) => apiPost(`/compras/${id}/pagos/${idPago}/anular`, { motivo }); // compras.pagos
