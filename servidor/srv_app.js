import express from 'express';
import cors from 'cors';
import { ENCABEZADO_RESTANTE } from './utils/utl_token.js';
import rutas from './routes/rut_principal.js';
import { rutaNoEncontrada, manejadorErrores } from './middlewares/mdw_errores.js';
import { bloquearEnMantenimiento } from './middlewares/mdw_mantenimiento.js';

const app = express();
const produccion = process.env.NODE_ENV === 'production';

app.disable('x-powered-by');

// IP real del cliente (bitácora y límite de intentos). En producción nginx, en su propio
// contenedor, está siempre delante: se confía en un solo salto, el que nginx agrega a
// X-Forwarded-For (un cliente no puede falsearlo). En desarrollo no hay proxy.
app.set('trust proxy', produccion ? 1 : 'loopback');

// CORS: en producción el frontend y la API salen del mismo nginx (mismo origen) y no hace falta;
// en desarrollo Vite (localhost:5173) llama al backend en otro puerto. CORS_ORIGENES (separados
// por coma) agrega otros orígenes, p. ej. http://192.168.1.20:5173.
const origenes = (process.env.CORS_ORIGENES ?? '')
  .split(',')
  .map((o) => o.trim())
  .filter(Boolean);
const LOCAL = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;
app.use(
  cors({
    origin: (origen, listo) => listo(null, Boolean(origen) && (origenes.includes(origen) || (!produccion && LOCAL.test(origen)))),
    exposedHeaders: [ENCABEZADO_RESTANTE], // el frontend lee los segundos que le quedan a la sesión
  }),
);
app.use(express.json({ limit: '1mb' }));

app.use('/api', bloquearEnMantenimiento); // durante una restauración solo responde /api/mantenimiento
app.use('/api', rutas);
app.use('/api', rutaNoEncontrada);
app.use(manejadorErrores);

export default app;
