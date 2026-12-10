import { Router } from 'express';
import { consultar } from '../db/bd_conexion.js';
import { requiereSesion } from '../middlewares/mdw_autenticacion.js';
import rutasAuth from '../modules/auth/rut_auth.js';
import rutasUsuarios from '../modules/usuarios/rut_usuarios.js';
import rutasPermisos from '../modules/permisos/rut_permisos.js';
import rutasUsuariosTipos from '../modules/usuariosTipos/rut_usuariosTipos.js';
import rutasParametros from '../modules/parametros/rut_parametros.js';
import rutasSucursales from '../modules/sucursales/rut_sucursales.js';
import rutasProductos from '../modules/productos/rut_productos.js';
import rutasProductosPrecios from '../modules/productosPrecios/rut_productosPrecios.js';
import rutasProveedores from '../modules/proveedores/rut_proveedores.js';
import rutasClientes from '../modules/clientes/rut_clientes.js';
import rutasProductosAuxiliares from '../modules/productosAuxiliares/rut_productosAuxiliares.js';
import rutasCajas from '../modules/cajas/rut_cajas.js';
import rutasInventario from '../modules/inventario/rut_inventario.js';
import rutasCompras from '../modules/compras/rut_compras.js';
import rutasCaja from '../modules/caja/rut_caja.js';
import rutasVentas from '../modules/ventas/rut_ventas.js';
import rutasInicio from '../modules/inicio/rut_inicio.js';
import rutasRespaldos from '../modules/respaldos/rut_respaldos.js';
import rutasReportes from '../modules/reportes/rut_reportes.js';
import { estadoMantenimiento } from '../modules/respaldos/ctl_respaldos.js';
import { datosSistema } from '../modules/parametros/ctl_parametros.js';

const router = Router();

// ---- Rutas públicas -------------------------------------------------------
router.get('/health', async (_req, res) => {
  try {
    await consultar('SELECT 1');
    res.json({ status: 'ok', db: 'ok' }); // el frontend lee "status"
  } catch {
    res.status(503).json({ status: 'error', db: 'sin conexión' });
  }
});

// Estado del mantenimiento (restauración de un respaldo): no usa la base ni exige sesión.
router.get('/mantenimiento', estadoMantenimiento);

// Nombre del sistema: lo necesita el login, antes de iniciar sesión. Solo datos de presentación.
router.get('/sistema', datosSistema);

// /auth decide en cada ruta si exige sesión (login no la exige).
router.use('/auth', rutasAuth);

// ---- A partir de aquí todo exige sesión válida --------------------------------
// Cada módulo agrega sus permisos: router.post('/', requierePermiso('ventas.crear'), crear)
router.use(requiereSesion());

router.use('/usuarios', rutasUsuarios);
router.use('/permisos', rutasPermisos);
router.use('/usuarios-tipos', rutasUsuariosTipos);
router.use('/parametros', rutasParametros);
router.use('/sucursales', rutasSucursales);
router.use('/productos', rutasProductos);
router.use('/productos-auxiliares', rutasProductosAuxiliares);
router.use('/productos-precios', rutasProductosPrecios);
router.use('/proveedores', rutasProveedores);
router.use('/clientes', rutasClientes);
router.use('/cajas', rutasCajas);
router.use('/inventario', rutasInventario);
router.use('/compras', rutasCompras);
router.use('/caja', rutasCaja);
router.use('/ventas', rutasVentas);
router.use('/inicio', rutasInicio);
router.use('/respaldos', rutasRespaldos);
router.use('/reportes', rutasReportes);

export default router;
