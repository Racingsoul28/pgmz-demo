import { apiGet, apiPost } from './api_cliente.js';

const consulta = (params) => {
  const q = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== '' && v !== null && v !== undefined));
  return q.toString() ? `?${q}` : '';
};

// Turno abierto del usuario, cajas de la sucursal de la sesión y formas de pago: { turno, cajas, formasPago }
export const estadoCaja = () => apiGet('/caja');
// Historial (sin caja.supervisar, solo los propios): filtros { idSucursal?, estado?, desde?, hasta?, pagina? }
export const listarTurnos = (filtros = {}) => apiGet(`/caja/turnos${consulta(filtros)}`);
// { turno: { ..., movimientos, cobros, efectivo } }  (efectivo = null mientras está abierto, salvo a supervisores)
export const obtenerTurno = (id) => apiGet(`/caja/turnos/${id}`);

// Todas devuelven { turno }.
export const abrirTurno = (datos) => apiPost('/caja/turnos', datos); // { idCaja, montoInicial, observacion }
export const registrarMovimientoCaja = (id, datos) => apiPost(`/caja/turnos/${id}/movimientos`, datos); // { tipo, concepto, monto }
export const cerrarTurno = (id, datos) => apiPost(`/caja/turnos/${id}/cerrar`, datos); // { montoContado, observacion }

// Créditos de clientes (caja.abonos): { cliente, ventas: [... con abonos] }
export const creditosDeCliente = (idCliente) => apiGet(`/caja/creditos/${idCliente}`);
// { idVenta, idFormaPago, monto, referencia? } → { venta, recibo }
export const registrarAbono = (datos) => apiPost('/caja/abonos', datos);
// (caja.supervisar) → { venta }
export const anularAbono = (id, motivo) => apiPost(`/caja/abonos/${id}/anular`, { motivo });
