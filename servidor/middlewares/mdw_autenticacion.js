import { pool } from '../db/bd_conexion.js';
import { ErrorApi } from '../utils/utl_errores.js';
import { hashToken, ponerRestante } from '../utils/utl_token.js';
import { renovarSesion, motivoSesionInvalida } from '../modules/auth/sql_auth.js';

// Los tokens de utl_token.js son 43 caracteres base64url: lo demás se rechaza sin consultar la base.
const FORMATO_TOKEN = /^[A-Za-z0-9_-]{43}$/;

// Cada error lleva un código para que el frontend decida qué hacer (p. ej. volver al login).
const sinSesion = (codigo, mensaje) => new ErrorApi(401, mensaje, { codigo });

const MENSAJES_REVOCACION = {
  cierre: 'La sesión se cerró. Inicia sesión de nuevo.',
  expulsada: 'Un administrador cerró tu sesión. Inicia sesión de nuevo.',
  cambio_contrasena: 'La contraseña cambió. Inicia sesión de nuevo.',
  usuario_desactivado: 'El usuario está desactivado. Consulta con el administrador.',
  restauracion: 'Se restauró un respaldo de la base de datos. Inicia sesión de nuevo.',
};

function leerToken(req) {
  const [esquema, token] = (req.get('authorization') ?? '').split(' ');
  return esquema?.toLowerCase() === 'bearer' && FORMATO_TOKEN.test(token ?? '') ? token : null;
}

async function errorSesion(tokenHash) {
  const m = await motivoSesionInvalida(pool, tokenHash);
  if (!m) return sinSesion('sesion_invalida', 'Inicia sesión para continuar.');
  if (m.revocada) {
    return sinSesion('sesion_revocada', MENSAJES_REVOCACION[m.motivo_revocacion] ?? MENSAJES_REVOCACION.cierre);
  }
  if (m.usuario_inactivo) return sinSesion('usuario_inactivo', MENSAJES_REVOCACION.usuario_desactivado);
  if (m.vencida_maximo) {
    return sinSesion('sesion_vencida', 'La sesión llegó a su duración máxima. Inicia sesión de nuevo.');
  }
  if (m.vencida) return sinSesion('sesion_vencida', 'La sesión venció por inactividad. Inicia sesión de nuevo.');
  return sinSesion('sesion_invalida', 'Inicia sesión para continuar.');
}

// Exige una sesión válida y la renueva. Deja en la petición:
//   req.sesion  = { id, idSucursal, expiraEn }
//   req.usuario = { id, usuario, nombre, idSucursal, debeCambiarContrasena, permisos: Set }
// Mientras el usuario tenga pendiente el cambio de contraseña solo puede usar las rutas
// marcadas con { permitirCambioPendiente: true } (ver sesión, cerrar sesión, cambiar contraseña).
export function requiereSesion({ permitirCambioPendiente = false } = {}) {
  return async (req, res, next) => {
    const token = leerToken(req);
    if (!token) throw sinSesion('sin_token', 'Inicia sesión para continuar.');

    const tokenHash = hashToken(token);
    const s = await renovarSesion(pool, tokenHash);
    if (!s) throw await errorSesion(tokenHash);

    req.sesion = { id: s.id, idSucursal: s.id_sucursal, expiraEn: s.expira_en };
    ponerRestante(res, s.expira_en);
    req.usuario = {
      id: s.id_usuario,
      usuario: s.usuario,
      nombre: s.nombre,
      idSucursal: s.id_sucursal,
      debeCambiarContrasena: s.debe_cambiar_contrasena,
      permisos: new Set(s.permisos),
    };

    if (s.debe_cambiar_contrasena && !permitirCambioPendiente) {
      throw new ErrorApi(403, 'Debes cambiar tu contraseña antes de continuar.', { codigo: 'cambio_contrasena_pendiente' });
    }
    next();
  };
}

// Los permisos de req.usuario ya son los efectivos (vw_usuarios_permisos): una acción solo
// está si el usuario también tiene el acceso a su aplicativo y a su módulo.

// Exige al menos uno de los permisos indicados: requiereAlguno('administracion.acceso_permisos', 'usuarios.ver').
// Va después de requiereSesion.
export function requiereAlguno(...codigos) {
  return (req, _res, next) => {
    if (!codigos.some((c) => req.usuario?.permisos.has(c))) {
      throw new ErrorApi(403, 'No tienes permiso para realizar esta acción.', { codigo: 'sin_permiso', permisos: codigos });
    }
    next();
  };
}

// Exige todos los permisos indicados: requierePermiso('ventas.crear') o requierePermiso('ventas.ver', 'reportes.ver').
// Va después de requiereSesion.
export function requierePermiso(...codigos) {
  return (req, _res, next) => {
    const faltan = codigos.filter((c) => !req.usuario?.permisos.has(c));
    if (faltan.length) {
      throw new ErrorApi(403, 'No tienes permiso para realizar esta acción.', { codigo: 'sin_permiso', permisos: faltan });
    }
    next();
  };
}
