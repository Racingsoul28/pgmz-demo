import { apiDelete, apiGet, apiPatch, apiPost } from './api_cliente.js';

// Cajas de una sucursal con su numeración de documentos (requiere sucursales.ver):
//   { cajas: [{ id, idSucursal, nombre, puntoEmision, activo, turnoAbierto, documentos,
//               numeraciones: [{ id, idDocumentoTipo, documento, esFiscal, cai, rangoInicial, rangoFinal,
//                                numeroActual, restantes, usados, fechaAutorizacion, fechaLimite,
//                                diasRestantes, vencida, agotada, alerta, activo }] }],
//     tiposDocumento: [{ id, codigo, codigoSar, nombre, esFiscal }] }
export function listarCajas(idSucursal) {
  return apiGet(`/cajas?idSucursal=${idSucursal}`);
}

// Todas devuelven la lista actualizada { cajas, tiposDocumento, caja }.
export const crearCaja = (datos) => apiPost('/cajas', datos); // sucursales.editar
export const editarCaja = (id, datos) => apiPatch(`/cajas/${id}`, datos); // sucursales.editar

// Numeración (sucursales.numeracion). crear: { idDocumentoTipo, cai, rangoInicial, rangoFinal,
// fechaAutorizacion, fechaLimite, reemplazar? }  → 409 codigo "hay_activa" si ya hay una activa.
export const crearNumeracion = (idCaja, datos) => apiPost(`/cajas/${idCaja}/numeraciones`, datos);
export const cambiarNumeracion = (idCaja, id, activo) => apiPatch(`/cajas/${idCaja}/numeraciones/${id}`, { activo });
export const borrarNumeracion = (idCaja, id) => apiDelete(`/cajas/${idCaja}/numeraciones/${id}`);
