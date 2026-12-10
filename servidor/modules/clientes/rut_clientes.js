import { Router } from 'express';
import { requierePermiso } from '../../middlewares/mdw_autenticacion.js';
import { rutasContactos } from '../contactos/ctl_contactos.js';
import { crear, editar, listar, obtener, revisarCliente } from './ctl_clientes.js';

// Montado después de requiereSesion() en rut_principal.js.
// Los permisos ya son los efectivos: clientes.* solo cuenta con el acceso a Clientes y a Catálogos.
const router = Router();

router.get('/', requierePermiso('clientes.ver'), listar);
router.get('/:id', requierePermiso('clientes.ver'), obtener);
router.post('/', requierePermiso('clientes.editar'), crear);
router.patch('/:id', requierePermiso('clientes.editar'), editar);

router.use(
  '/:id/contactos',
  rutasContactos({ duenio: 'cliente', tabla: 'tbl_clientes', permisoEditar: 'clientes.editar', revisarDuenio: revisarCliente }),
);

export default router;
