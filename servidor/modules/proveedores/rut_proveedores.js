import { Router } from 'express';
import { requierePermiso } from '../../middlewares/mdw_autenticacion.js';
import { rutasContactos } from '../contactos/ctl_contactos.js';
import { asignarProducto, crear, editar, editarProducto, listar, obtener, quitarProducto, revisarProveedor } from './ctl_proveedores.js';

// Montado después de requiereSesion() en rut_principal.js.
// Los permisos ya son los efectivos: proveedores.* solo cuenta con el acceso a Proveedores y a Catálogos.
const router = Router();

router.get('/', requierePermiso('proveedores.ver'), listar);
router.get('/:id', requierePermiso('proveedores.ver'), obtener);
router.post('/', requierePermiso('proveedores.editar'), crear);
router.patch('/:id', requierePermiso('proveedores.editar'), editar);

router.use(
  '/:id/contactos',
  rutasContactos({ duenio: 'proveedor', tabla: 'tbl_proveedores', permisoEditar: 'proveedores.editar', revisarDuenio: revisarProveedor }),
);

router.post('/:id/productos', requierePermiso('proveedores.editar'), asignarProducto);
router.patch('/:id/productos/:idProducto', requierePermiso('proveedores.editar'), editarProducto);
router.delete('/:id/productos/:idProducto', requierePermiso('proveedores.editar'), quitarProducto);

export default router;
