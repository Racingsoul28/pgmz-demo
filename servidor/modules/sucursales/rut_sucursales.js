import { Router } from 'express';
import { requierePermiso } from '../../middlewares/mdw_autenticacion.js';
import { crear, editar, listar, obtener } from './ctl_sucursales.js';

// Montado después de requiereSesion() en rut_principal.js.
// Los permisos ya son los efectivos: sucursales.* solo cuenta con el acceso a Sucursales y a Administración.
const router = Router();

router.get('/', requierePermiso('sucursales.ver'), listar);
router.get('/:id', requierePermiso('sucursales.ver'), obtener);
router.post('/', requierePermiso('sucursales.editar'), crear);
router.patch('/:id', requierePermiso('sucursales.editar'), editar);

export default router;
