import { Router } from 'express';
import { requierePermiso } from '../../middlewares/mdw_autenticacion.js';
import { listar, cambiarEstado, catalogos, crear, obtener, editar, permisos, agregarPermiso, retirarPermiso } from './ctl_usuarios.js';

// Montado después de requiereSesion() en rut_principal.js.
const router = Router();

router.get('/', requierePermiso('usuarios.ver'), listar);
router.get('/catalogos', requierePermiso('usuarios.editar'), catalogos);
router.post('/', requierePermiso('usuarios.editar'), crear);
router.get('/:id', requierePermiso('usuarios.ver'), obtener);
router.get('/:id/permisos', requierePermiso('usuarios.ver'), permisos);
router.post('/:id/permisos', requierePermiso('usuarios.permisos'), agregarPermiso);
router.delete('/:id/permisos/:idPermiso', requierePermiso('usuarios.permisos'), retirarPermiso);
router.patch('/:id', requierePermiso('usuarios.editar'), editar);
router.patch('/:id/estado', requierePermiso('usuarios.editar'), cambiarEstado);

export default router;
