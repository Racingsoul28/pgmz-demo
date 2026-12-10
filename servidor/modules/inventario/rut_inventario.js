import { Router } from 'express';
import { requierePermiso } from '../../middlewares/mdw_autenticacion.js';
import * as existencias from './ctl_inventario.js';
import * as ajustes from './ctl_inventarioAjustes.js';
import * as traslados from './ctl_inventarioTraslados.js';

// Aplicativo Inventario (módulo Operación). Montado después de requiereSesion() en rut_principal.js.
// Los permisos ya son los efectivos: inventario.* solo cuenta con el acceso a Inventario y a Operación.
const router = Router();

router.get('/', requierePermiso('inventario.ver'), existencias.listar);
router.get('/buscar', requierePermiso('inventario.ver'), existencias.buscar);
router.get('/productos/:id', requierePermiso('inventario.ver'), existencias.obtenerProducto);
router.patch('/productos/:id/configuracion', requierePermiso('inventario.configurar'), existencias.configurar);

// Ajustes: se consultan con inventario.ver; se preparan con inventario.ajustes; se aplican o anulan con inventario.aplicar.
router.get('/ajustes', requierePermiso('inventario.ver'), ajustes.listar);
router.get('/ajustes/lotes/:idProducto', requierePermiso('inventario.ajustes'), ajustes.lotes);
router.get('/ajustes/:id', requierePermiso('inventario.ver'), ajustes.obtener);
router.post('/ajustes', requierePermiso('inventario.ajustes'), ajustes.crear);
router.patch('/ajustes/:id', requierePermiso('inventario.ajustes'), ajustes.editar);
router.delete('/ajustes/:id', requierePermiso('inventario.ajustes'), ajustes.borrar);
router.post('/ajustes/:id/lineas', requierePermiso('inventario.ajustes'), ajustes.agregarLinea);
router.patch('/ajustes/:id/lineas/:idLinea', requierePermiso('inventario.ajustes'), ajustes.editarLinea);
router.delete('/ajustes/:id/lineas/:idLinea', requierePermiso('inventario.ajustes'), ajustes.quitarLinea);
router.post('/ajustes/:id/productos', requierePermiso('inventario.ajustes'), ajustes.agregarProductos);
router.post('/ajustes/:id/limpiar', requierePermiso('inventario.ajustes'), ajustes.limpiar);
router.post('/ajustes/:id/aplicar', requierePermiso('inventario.aplicar'), ajustes.aplicar);
router.post('/ajustes/:id/anular', requierePermiso('inventario.aplicar'), ajustes.anular);

// Traslados entre sucursales: se consultan con inventario.ver; todo lo demás con inventario.traslados.
const trasladar = requierePermiso('inventario.traslados');
router.get('/traslados', requierePermiso('inventario.ver'), traslados.listar);
router.get('/traslados/:id', requierePermiso('inventario.ver'), traslados.obtener);
router.post('/traslados', trasladar, traslados.crear);
router.patch('/traslados/:id', trasladar, traslados.editar);
router.delete('/traslados/:id', trasladar, traslados.borrar);
router.post('/traslados/:id/lineas', trasladar, traslados.agregarLinea);
router.patch('/traslados/:id/lineas/:idLinea', trasladar, traslados.editarLinea);
router.delete('/traslados/:id/lineas/:idLinea', trasladar, traslados.quitarLinea);
router.post('/traslados/:id/enviar', trasladar, traslados.enviar);
router.post('/traslados/:id/recibir', trasladar, traslados.recibir);
router.post('/traslados/:id/anular', trasladar, traslados.anular);

export default router;
