import { Router } from 'express';
import { requiereAlguno } from '../../middlewares/mdw_autenticacion.js';
import { guardar, listar } from './ctl_parametros.js';

// Montado después de requiereSesion() en rut_principal.js.
// Qué grupos ve y edita cada usuario lo decide ctl_parametros.js según el permiso de cada grupo.
const router = Router();

router.get('/', requiereAlguno('parametros.ver', 'parametros.editar', 'parametros.facturacion'), listar);
router.patch('/', requiereAlguno('parametros.editar', 'parametros.facturacion'), guardar);

export default router;
