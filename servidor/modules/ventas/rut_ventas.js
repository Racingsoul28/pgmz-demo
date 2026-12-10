import { Router } from 'express';
import { requierePermiso, requiereAlguno } from '../../middlewares/mdw_autenticacion.js';
import * as ventas from './ctl_ventas.js';
import { devolver } from './ctl_ventasDevoluciones.js';

// Aplicativo Ventas (módulo Operación). Montado después de requiereSesion() en rut_principal.js.
// Vender: ventas.crear (con turno de caja abierto). Consultar: ventas.ver (sin él, cada quien ve
// las que hizo desde el punto de venta). Anular: ventas.anular. Devoluciones: ventas.devoluciones.
const router = Router();
const vendeOConsulta = requiereAlguno('ventas.crear', 'ventas.ver');

router.get('/punto', requierePermiso('ventas.crear'), ventas.punto);
router.get('/productos', requierePermiso('ventas.crear'), ventas.buscarProductos);
router.get('/clientes', requiereAlguno('ventas.crear', 'caja.abonos'), ventas.buscarClientes);
router.get('/', requierePermiso('ventas.ver'), ventas.listar);
router.get('/:id', vendeOConsulta, ventas.obtener);
router.post('/', requierePermiso('ventas.crear'), ventas.crear);
router.post('/:id/anular', requierePermiso('ventas.anular'), ventas.anular);
router.post('/:id/devoluciones', requierePermiso('ventas.devoluciones'), devolver);

export default router;
