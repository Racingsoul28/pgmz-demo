import { Router } from 'express';
import { requiereAlguno, requierePermiso } from '../../middlewares/mdw_autenticacion.js';
import { crear, editar, listar } from './ctl_productosAuxiliares.js';

// Categorías, marcas, unidades e impuestos de los productos. Montado después de requiereSesion().
// Los consulta quien ve productos (para elegirlos) o quien los administra.
const router = Router();

router.get('/', requiereAlguno('productos.ver', 'productos.auxiliares'), listar);
router.post('/:tipo', requierePermiso('productos.auxiliares'), crear);
router.patch('/:tipo/:id', requierePermiso('productos.auxiliares'), editar);

export default router;
