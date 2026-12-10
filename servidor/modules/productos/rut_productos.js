import { Router } from 'express';
import { requierePermiso } from '../../middlewares/mdw_autenticacion.js';
import { agregarCodigo, crear, editar, editarCodigo, listar, obtener, quitarCodigo } from './ctl_productos.js';

// Montado después de requiereSesion() en rut_principal.js.
// Los permisos ya son los efectivos: productos.* solo cuenta con el acceso a Productos y a Catálogos.
const router = Router();

router.get('/', requierePermiso('productos.ver'), listar);
router.get('/:id', requierePermiso('productos.ver'), obtener);
router.post('/', requierePermiso('productos.editar'), crear);
router.patch('/:id', requierePermiso('productos.editar'), editar);
router.post('/:id/codigos', requierePermiso('productos.editar'), agregarCodigo);
router.patch('/:id/codigos/:idCodigo', requierePermiso('productos.editar'), editarCodigo);
router.delete('/:id/codigos/:idCodigo', requierePermiso('productos.editar'), quitarCodigo);

export default router;
