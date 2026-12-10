import { Router } from 'express';
import { requierePermiso, requiereAlguno } from '../../middlewares/mdw_autenticacion.js';
import * as caja from './ctl_caja.js';
import * as abonos from '../ventas/ctl_ventasAbonos.js';

// Aplicativo Caja (módulo Operación): turnos, entradas y salidas de efectivo y cierre.
// Montado después de requiereSesion() en rut_principal.js.
const router = Router();
const operaOSupervisa = requiereAlguno('caja.operar', 'caja.supervisar');

router.get('/', operaOSupervisa, caja.estado);
router.get('/turnos', operaOSupervisa, caja.listar);
router.get('/turnos/:id', operaOSupervisa, caja.obtener);
router.post('/turnos', requierePermiso('caja.operar'), caja.abrir);
router.post('/turnos/:id/movimientos', requierePermiso('caja.movimientos'), caja.registrarMovimiento);
router.post('/turnos/:id/cerrar', operaOSupervisa, caja.cerrar);

// Cobro de créditos de clientes (abonos a ventas pendientes)
router.get('/creditos/:idCliente', requierePermiso('caja.abonos'), abonos.creditosDeCliente);
router.post('/abonos', requierePermiso('caja.abonos'), abonos.abonar);
router.post('/abonos/:id/anular', requierePermiso('caja.supervisar'), abonos.anularAbono);

export default router;
