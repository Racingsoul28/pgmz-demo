import { apiGet } from './api_cliente.js';

// Panel de Inicio de la sucursal de la sesión: { ventas, reponer, avisos, movimientos }.
// Cada parte llega en null si el usuario no tiene el permiso que la respalda.
export const panelInicio = () => apiGet('/inicio');
