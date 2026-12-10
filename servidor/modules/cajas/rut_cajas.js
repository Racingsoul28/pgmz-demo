import { Router } from 'express';
import { requierePermiso } from '../../middlewares/mdw_autenticacion.js';
import { borrarNumeracion, cambiarNumeracion, crear, crearNumeracion, editar, listar } from './ctl_cajas.js';

// Cajas y numeración de documentos (se administran desde la pantalla de cada sucursal).
// Montado después de requiereSesion() en rut_principal.js.
const router = Router();

router.get('/', requierePermiso('sucursales.ver'), listar);
router.post('/', requierePermiso('sucursales.editar'), crear);
router.patch('/:id', requierePermiso('sucursales.editar'), editar);
router.post('/:id/numeraciones', requierePermiso('sucursales.numeracion'), crearNumeracion);
router.patch('/:id/numeraciones/:idNumeracion', requierePermiso('sucursales.numeracion'), cambiarNumeracion);
router.delete('/:id/numeraciones/:idNumeracion', requierePermiso('sucursales.numeracion'), borrarNumeracion);

export default router;
