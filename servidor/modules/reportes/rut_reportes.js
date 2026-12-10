import { Router } from 'express';
import { requierePermiso } from '../../middlewares/mdw_autenticacion.js';
import * as reportes from './ctl_reportes.js';

// Aplicativo Reportes (módulo Administración). Montado después de requiereSesion() en rut_principal.js.
// Ver reportes: reportes.ver. Libros fiscales: reportes.fiscales. Costos, utilidad, margen y valor
// del inventario solo se incluyen con reportes.costos (lo resuelve ctl_reportes.js).
// Cada reporte consulta la sucursal de la sesión o ?idSucursal= si el usuario la tiene asignada.
const router = Router();

router.get('/ventas', requierePermiso('reportes.ver'), reportes.ventas);
router.get('/productos', requierePermiso('reportes.ver'), reportes.productos);
router.get('/inventario', requierePermiso('reportes.ver'), reportes.inventario);
router.get('/cuentas', requierePermiso('reportes.ver'), reportes.cuentas);
router.get('/caja', requierePermiso('reportes.ver'), reportes.caja);
router.get('/fiscales', requierePermiso('reportes.fiscales'), reportes.fiscales);

export default router;
