import { ErrorApi } from '../utils/utl_errores.js';
import { mantenimiento } from '../utils/utl_respaldos.js';

// Rutas que siguen respondiendo durante el mantenimiento (no usan la base).
const LIBRES = new Set(['/mantenimiento']);

// Mientras se restaura un respaldo la base se está reemplazando: el backend no la toca y
// responde 503 con código 'mantenimiento'. El frontend muestra el aviso y consulta
// GET /api/mantenimiento hasta que termina. Va antes de todas las rutas de /api.
export async function bloquearEnMantenimiento(req, _res, next) {
  if (LIBRES.has(req.path)) return next();
  const m = await mantenimiento();
  if (m.activo) {
    throw new ErrorApi(503, 'El sistema está en mantenimiento: se está restaurando un respaldo. Espera unos minutos.', {
      codigo: 'mantenimiento',
    });
  }
  next();
}
