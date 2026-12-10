import { Router } from 'express';
import { requierePermiso } from '../../middlewares/mdw_autenticacion.js';
import { borrarAnterior, descargar, estado, respaldarAhora, restaurar, verificar } from './ctl_respaldos.js';

// Montado después de requiereSesion() en rut_principal.js.
// GET /api/mantenimiento (pública) está en rut_principal.js.
const router = Router();

router.get('/', requierePermiso('respaldos.ver'), estado);
router.post('/', requierePermiso('respaldos.crear'), respaldarAhora);
router.post('/:archivo/verificar', requierePermiso('respaldos.crear'), verificar);
router.get('/:archivo/descargar', requierePermiso('respaldos.descargar'), descargar);
router.post('/:archivo/restaurar', requierePermiso('respaldos.restaurar'), restaurar);
router.delete('/anteriores/:nombre', requierePermiso('respaldos.restaurar'), borrarAnterior);

export default router;
