import { Router } from 'express';
import { requierePermiso } from '../../middlewares/mdw_autenticacion.js';
import { crear, editar, listar, obtener } from './ctl_usuariosTipos.js';

// Montado después de requiereSesion() en rut_principal.js.
// Consultar: usuarios.ver. Crear y editar: usuarios.permisos («Asignar tipos y permisos»).
const router = Router();

router.get('/', requierePermiso('usuarios.ver'), listar);
router.post('/', requierePermiso('usuarios.permisos'), crear);
router.get('/:id', requierePermiso('usuarios.ver'), obtener);
router.patch('/:id', requierePermiso('usuarios.permisos'), editar);

export default router;
