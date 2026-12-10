import { randomBytes, createHash } from 'node:crypto';

// Token de sesión: 32 bytes aleatorios en base64url (43 caracteres). Solo lo conoce el cliente.
export function generarToken() {
  return randomBytes(32).toString('base64url');
}

// En la base solo se guarda el hash SHA-256 del token: si alguien lee la tabla no puede usar las sesiones.
export function hashToken(token) {
  return createHash('sha256').update(token).digest('hex');
}

// Encabezado con los segundos que le quedan a la sesión. Se envía en segundos (no la hora)
// para que no importe si el reloj del equipo del usuario está desfasado del servidor.
export const ENCABEZADO_RESTANTE = 'X-Sesion-Restante';

export function ponerRestante(res, expiraEn) {
  const segundos = Math.max(0, Math.floor((new Date(expiraEn) - Date.now()) / 1000));
  res.set(ENCABEZADO_RESTANTE, String(segundos));
}
