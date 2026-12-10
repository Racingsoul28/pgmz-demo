// Apoyo para las cajas (puntos de emisión) y la numeración de documentos.
// Las mismas reglas las revisa el servidor (backend/src/modules/cajas/ctl_cajas.js).
import { formatoFechaCorta, formatoNumero } from './utl_formato.js';

export const PATRON_PUNTO = /^\d{3}$/;
export const PATRON_CAI = /^[A-Z0-9]+(-[A-Z0-9]+)+$/;
export const MAXIMO_CORRELATIVO = 99_999_999;

const normal = (t) => String(t ?? '').trim().replace(/\s+/g, ' ').toLowerCase();

// Errores del formulario de caja: { campo: mensaje }.
export function validarCaja(datos, cajas, idActual = null) {
  const e = {};
  const nombre = datos.nombre.trim();
  const punto = datos.puntoEmision.trim();
  const otras = cajas.filter((c) => c.id !== idActual);
  if (!nombre) e.nombre = 'Indica el nombre de la caja.';
  else if (nombre.length > 40) e.nombre = 'El nombre no puede pasar de 40 caracteres.';
  else if (otras.some((c) => normal(c.nombre) === normal(nombre))) e.nombre = 'Ya hay una caja con ese nombre en la sucursal.';
  if (!punto) e.puntoEmision = 'Indica el punto de emisión.';
  else if (!PATRON_PUNTO.test(punto)) e.puntoEmision = 'Son 3 dígitos, por ejemplo 002.';
  else {
    const otra = otras.find((c) => c.puntoEmision === punto);
    if (otra) e.puntoEmision = `«${otra.nombre}» ya usa el punto de emisión ${punto}.`;
  }
  return e;
}

// Siguiente punto de emisión libre (sugerido al agregar una caja).
export function siguientePunto(cajas) {
  const usados = new Set(cajas.map((c) => c.puntoEmision));
  for (let n = 1; n < 1000; n++) {
    const p = String(n).padStart(3, '0');
    if (!usados.has(p)) return p;
  }
  return '';
}

// Errores del formulario de numeración.
export function validarNumeracion(datos, tipo, hoy) {
  const e = {};
  if (!tipo) return { idDocumentoTipo: 'Elige el tipo de documento.' };
  const cai = datos.cai.trim().toUpperCase().replace(/\s/g, '');
  if (tipo.esFiscal) {
    if (!cai) e.cai = 'Indica el CAI que entregó el SAR.';
    else if (cai.length > 40 || !PATRON_CAI.test(cai)) e.cai = 'Escríbelo como sale en la resolución del SAR: grupos de letras y números separados por guiones.';
  }
  const ini = Number(datos.rangoInicial);
  const fin = Number(datos.rangoFinal);
  const enteroValido = (n, t) => t !== '' && Number.isInteger(n) && n >= 1 && n <= MAXIMO_CORRELATIVO;
  if (!enteroValido(ini, datos.rangoInicial)) e.rangoInicial = 'Un número entero de 1 a 99,999,999.';
  if (!enteroValido(fin, datos.rangoFinal)) e.rangoFinal = 'Un número entero de 1 a 99,999,999.';
  else if (!e.rangoInicial && fin < ini) e.rangoFinal = 'Debe ser mayor o igual que el número inicial.';
  if (tipo.esFiscal && !datos.fechaLimite) e.fechaLimite = 'Indica la fecha límite de emisión que dice la resolución.';
  else if (datos.fechaLimite && datos.fechaLimite < hoy) e.fechaLimite = 'La fecha límite ya pasó: con este rango no se podría emitir.';
  else if (datos.fechaLimite && datos.fechaAutorizacion && datos.fechaLimite < datos.fechaAutorizacion) {
    e.fechaLimite = 'No puede ser anterior a la fecha de autorización.';
  }
  return e;
}

// Número de documento como saldrá impreso (igual que fn_documentos_siguiente_numero).
export function numeroDocumento(establecimiento, punto, tipo, correlativo = 1) {
  const n = String(correlativo).padStart(8, '0');
  if (!tipo) return '';
  return tipo.esFiscal ? `${establecimiento}-${punto}-${tipo.codigoSar}-${n}` : `${tipo.codigo}-${punto}-${n}`;
}

// Estado de una numeración: { texto, clase } para la etiqueta.
export function estadoNumeracion(n) {
  if (!n.activo) return { texto: 'Inactiva', clase: 'suc_numInactiva' };
  if (n.vencida) return { texto: 'Vencida', clase: 'suc_numProblema' };
  if (n.agotada) return { texto: 'Agotada', clase: 'suc_numProblema' };
  if (n.alerta) return { texto: 'Por terminarse', clase: 'suc_numAlerta' };
  return { texto: 'Vigente', clase: 'suc_numVigente' };
}

// «Quedan 450 de 500 · vence el 1 dic 2027 (361 días)»
export function detalleNumeracion(n) {
  const partes = [`Usados ${formatoNumero(n.usados)} · quedan ${formatoNumero(n.restantes)}`];
  if (n.fechaLimite) {
    const dias = n.diasRestantes;
    partes.push(
      dias < 0
        ? `venció el ${formatoFechaCorta(n.fechaLimite)}`
        : `emitir hasta el ${formatoFechaCorta(n.fechaLimite)}${dias <= 60 ? ` (${dias === 0 ? 'hoy' : dias === 1 ? 'mañana' : `${dias} días`})` : ''}`,
    );
  }
  return partes.join(' · ');
}
