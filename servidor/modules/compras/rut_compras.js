import { Router } from 'express';
import { requierePermiso } from '../../middlewares/mdw_autenticacion.js';
import * as compras from './ctl_compras.js';

// Aplicativo Compras (módulo Operación). Montado después de requiereSesion() en rut_principal.js.
// Se consultan con compras.ver; se preparan y reciben con compras.crear; se anulan con compras.anular;
// los pagos a proveedores se registran y anulan con compras.pagos.
const router = Router();

router.get('/', requierePermiso('compras.ver'), compras.listar);
router.get('/opciones', requierePermiso('compras.ver'), compras.opciones);
router.get('/productos', requierePermiso('compras.crear'), compras.buscarProductos);
router.get('/:id', requierePermiso('compras.ver'), compras.obtener);
router.post('/', requierePermiso('compras.crear'), compras.crear);
router.patch('/:id', requierePermiso('compras.crear'), compras.editar);
router.delete('/:id', requierePermiso('compras.crear'), compras.borrar);
router.post('/:id/lineas', requierePermiso('compras.crear'), compras.agregarLinea);
router.patch('/:id/lineas/:idLinea', requierePermiso('compras.crear'), compras.editarLinea);
router.patch('/:id/isv', requierePermiso('compras.crear'), compras.cambiarIsv);
router.delete('/:id/lineas/:idLinea',requierePermiso('compras.crear'), compras.quitarLinea);
router.post('/:id/recibir', requierePermiso('compras.crear'), compras.recibir);
router.post('/:id/anular', requierePermiso('compras.anular'), compras.anular);
router.post('/:id/pagos', requierePermiso('compras.pagos'), compras.pagar);
router.post('/:id/pagos/:idPago/anular', requierePermiso('compras.pagos'), compras.anularPago);

export default router;
