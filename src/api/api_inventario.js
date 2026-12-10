import { apiDelete, apiGet, apiPatch, apiPost } from './api_cliente.js';

const consulta = (params) => {
  const q = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== '' && v !== null && v !== undefined));
  return q.toString() ? `?${q}` : '';
};

// Existencias de una sucursal (requiere inventario.ver):
//   filtros: { idSucursal?, buscar?, categoria?, estado?: 'todos'|'bajo'|'agotados'|'conExistencia'|'caducidad', pagina?, porPagina? }
//   →  { productos, total, pagina, porPagina, resumen, idSucursal, sucursales, categorias }
export const listarExistencias = (filtros = {}) => apiGet(`/inventario${consulta(filtros)}`);

// Búsqueda para agregar productos a ajustes o traslados: { productos }
export const buscarProductosInventario = (q, idSucursal) => apiGet(`/inventario/buscar${consulta({ q, idSucursal })}`);

// Ficha de inventario: { producto, sucursales, lotes, kardex: { movimientos, total, pagina, porPagina, sinPermiso }, idSucursal }
//   opciones: { idSucursal?, desde?, hasta?, pagina?, agotados?: '1' }
export const obtenerInventarioProducto = (id, opciones = {}) => apiGet(`/inventario/productos/${id}${consulta(opciones)}`);

// Mínimo, máximo y ubicación en la sucursal de la sesión (inventario.configurar): { producto }
export const configurarInventario = (id, datos) => apiPatch(`/inventario/productos/${id}/configuracion`, datos);

// ---- Ajustes ---------------------------------------------------------------------
export const listarAjustes = (filtros = {}) => apiGet(`/inventario/ajustes${consulta(filtros)}`);
export const obtenerAjuste = (id) => apiGet(`/inventario/ajustes/${id}`); // { ajuste: { ..., listaLineas }, motivos }
export const lotesParaAjuste = (idProducto) => apiGet(`/inventario/ajustes/lotes/${idProducto}`); // { lotes }

// Todas devuelven { ajuste } (agregarProductos también agregados; limpiar, quitados).
export const crearAjuste = (datos) => apiPost('/inventario/ajustes', datos);
export const editarAjuste = (id, datos) => apiPatch(`/inventario/ajustes/${id}`, datos);
export const borrarAjuste = (id) => apiDelete(`/inventario/ajustes/${id}`);
export const agregarLineaAjuste = (id, datos) => apiPost(`/inventario/ajustes/${id}/lineas`, datos);
export const editarLineaAjuste = (id, idLinea, datos) => apiPatch(`/inventario/ajustes/${id}/lineas/${idLinea}`, datos);
export const quitarLineaAjuste = (id, idLinea) => apiDelete(`/inventario/ajustes/${id}/lineas/${idLinea}`);
export const agregarProductosAjuste = (id, datos) => apiPost(`/inventario/ajustes/${id}/productos`, datos);
export const limpiarAjuste = (id) => apiPost(`/inventario/ajustes/${id}/limpiar`);
export const aplicarAjuste = (id) => apiPost(`/inventario/ajustes/${id}/aplicar`); // inventario.aplicar
export const anularAjuste = (id, motivo) => apiPost(`/inventario/ajustes/${id}/anular`, { motivo }); // inventario.aplicar

// ---- Traslados entre sucursales ---------------------------------------------------
// filtros { idSucursal?, estado?: ''|'borrador'|'enviado'|'recibido'|'anulado'|'porRecibir', pagina? }
//   →  { traslados, total, porRecibir, destinos, pagina, porPagina, idSucursal, sucursales }
export const listarTraslados = (filtros = {}) => apiGet(`/inventario/traslados${consulta(filtros)}`);
export const obtenerTraslado = (id) => apiGet(`/inventario/traslados/${id}`); // { traslado: { ..., listaLineas }, destinos }

// Todas devuelven { traslado } (inventario.traslados).
export const crearTraslado = (datos) => apiPost('/inventario/traslados', datos); // { idDestino, observacion }
export const editarTraslado = (id, datos) => apiPatch(`/inventario/traslados/${id}`, datos);
export const borrarTraslado = (id) => apiDelete(`/inventario/traslados/${id}`);
export const agregarLineaTraslado = (id, datos) => apiPost(`/inventario/traslados/${id}/lineas`, datos); // { idProducto, idLote?, cantidad }
export const editarLineaTraslado = (id, idLinea, datos) => apiPatch(`/inventario/traslados/${id}/lineas/${idLinea}`, datos); // { cantidad }
export const quitarLineaTraslado = (id, idLinea) => apiDelete(`/inventario/traslados/${id}/lineas/${idLinea}`);
export const enviarTraslado = (id) => apiPost(`/inventario/traslados/${id}/enviar`);
export const recibirTraslado = (id) => apiPost(`/inventario/traslados/${id}/recibir`);
export const anularTraslado = (id, motivo) => apiPost(`/inventario/traslados/${id}/anular`, { motivo });
