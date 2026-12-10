import { Router } from 'express';
import { requiereAlguno, requierePermiso } from '../../middlewares/mdw_autenticacion.js';
import { crear, editar, listar } from './ctl_permisos.js';

// Montado después de requiereSesion() en rut_principal.js.
const router = Router();

// La lista la usa el aplicativo Permisos y también Usuarios (editor de tipos y permisos adicionales).
router.get('/', requiereAlguno('administracion.acceso_permisos', 'usuarios.ver'), listar);
router.post('/', requierePermiso('permisos.editar'), crear);
router.patch('/:id', requierePermiso('permisos.editar'), editar);

export default router;
