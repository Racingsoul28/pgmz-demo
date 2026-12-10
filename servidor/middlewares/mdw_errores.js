import { config } from '../config/cfg_entorno.js';
import { ErrorApi } from '../utils/utl_errores.js';

// Errores de PostgreSQL que se pueden explicar al usuario.
// P0001 = RAISE EXCEPTION de nuestras funciones y triggers: sus mensajes ya están redactados para el usuario.
const ERRORES_POSTGRES = {
  P0001: { estado: 400 },
  '23505': { estado: 409, mensaje: 'Ya existe un registro con esos datos.' },
  '23503': { estado: 409, mensaje: 'El registro está relacionado con otros datos.' },
  '23502': { estado: 400, mensaje: 'Falta un dato obligatorio.' },
  '23514': { estado: 400, mensaje: 'Un dato no cumple las reglas permitidas.' },
  '22P02': { estado: 400, mensaje: 'Un dato tiene un formato no válido.' },
};

// Ruta de la API que no existe.
export function rutaNoEncontrada(req, _res, next) {
  next(new ErrorApi(404, `No existe la ruta ${req.method} ${req.originalUrl}.`));
}

// Manejador único: siempre responde { error: { mensaje, detalles? } } sin exponer detalles internos.
// Express lo reconoce como manejador de errores porque recibe 4 parámetros.
export function manejadorErrores(err, req, res, _next) {
  let estado = 500;
  let mensaje = 'Ocurrió un error inesperado. Inténtalo de nuevo.';
  let detalles;

  if (err instanceof ErrorApi) {
    ({ estado, message: mensaje, detalles } = err);
  } else if (err.type === 'entity.parse.failed') {
    estado = 400;
    mensaje = 'El cuerpo de la petición no es un JSON válido.';
  } else if (err.type === 'entity.too.large') {
    estado = 413;
    mensaje = 'La petición es demasiado grande.';
  } else if (err.code && ERRORES_POSTGRES[err.code]) {
    const conocido = ERRORES_POSTGRES[err.code];
    estado = conocido.estado;
    mensaje = conocido.mensaje ?? err.message;
  }

  if (estado >= 500) {
    console.error(`[${new Date().toISOString()}] ${req.method} ${req.originalUrl}`, err);
  } else if (!config.esProduccion && !(err instanceof ErrorApi)) {
    console.warn(`[${req.method} ${req.originalUrl}] ${err.code ?? ''} ${err.message}`);
  }

  res.status(estado).json({ error: { mensaje, ...(detalles && { detalles }) } });
}
