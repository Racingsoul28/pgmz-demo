import { Router } from 'express';
import { panel } from './ctl_inicio.js';

// Panel de Inicio. Montado después de requiereSesion(): cualquier usuario con sesión lo ve; cada
// parte del panel depende de sus permisos (ctl_inicio.js).
const router = Router();

router.get('/', panel);

export default router;
