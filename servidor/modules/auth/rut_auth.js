import { Router } from 'express';
import { requiereSesion } from '../../middlewares/mdw_autenticacion.js';
import { limitarIntentos } from '../../middlewares/mdw_limiteIntentos.js';
import { login, sesion, logout, cambiarContrasena } from './ctl_auth.js';

const router = Router();

// Estas rutas se permiten aunque el usuario tenga pendiente el cambio de contraseña.
const conSesion = requiereSesion({ permitirCambioPendiente: true });

// Contraseñas: 30 intentos fallidos por IP cada 15 minutos, aparte del bloqueo por usuario (5).
// Holgado a propósito: con Docker Desktop en Windows todos los equipos de la red llegan con la
// misma IP (la puerta de enlace de Docker), y unos errores de tecleo no deben dejar a nadie fuera;
// sí frena a quien prueba contraseñas por cientos.
const intentos = limitarIntentos({ maximo: 30, ventanaMin: 15 });

router.post('/login', intentos, login);
router.get('/sesion', conSesion, sesion);
router.post('/logout', conSesion, logout);
router.post('/cambiar-contrasena', intentos, conSesion, cambiarContrasena);

export default router;
