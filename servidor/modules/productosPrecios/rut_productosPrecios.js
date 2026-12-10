import { Router } from 'express';
import { requierePermiso } from '../../middlewares/mdw_autenticacion.js';
import { copiar, guardar, listar } from './ctl_productosPrecios.js';

// Precios de venta por sucursal. Montado después de requiereSesion().
// Consultar: productos.ver. Cambiar o copiar: productos.precios.
const router = Router();

router.get('/', requierePermiso('productos.ver'), listar);
router.patch('/', requierePermiso('productos.precios'), guardar);
router.post('/copiar', requierePermiso('productos.precios'), copiar);

export default router;
