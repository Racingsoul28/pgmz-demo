// El backend real (servidor/, copia de backend/src) montado sobre sim_express.js.
// Equivale a srv_app.js sin CORS, JSON ni mantenimiento (no aplican dentro del navegador).
import { Router, crearPeticion, crearRespuesta } from './sim_express.js';
import rutas from '../servidor/routes/rut_principal.js';
import { rutaNoEncontrada, manejadorErrores } from '../servidor/middlewares/mdw_errores.js';

const app = Router();
app.use('/api', rutas);
app.use('/api', rutaNoEncontrada);
app.use(manejadorErrores);

// Atiende una petición: { metodo, url ('/api/…'), encabezados, cuerpo (objeto) } → { estado, encabezados, cuerpo (texto) }
export async function atender(peticion) {
  const req = crearPeticion(peticion);
  const res = crearRespuesta();
  const error = await app.__despachar(req, res, req.path, undefined);
  if (!res.terminada) {
    if (error) manejadorErrores(error, req, res, () => {});
    else res.status(404).json({ error: { mensaje: 'Ruta no encontrada en la demo.' } });
  }
  return { estado: res.statusCode, encabezados: res.encabezados, cuerpo: res.cuerpo ?? '' };
}
