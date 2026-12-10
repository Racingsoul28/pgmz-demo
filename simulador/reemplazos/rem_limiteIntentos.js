// Reemplaza servidor/middlewares/mdw_limiteIntentos.js: en la demo hay un solo equipo
// (el navegador), así que el límite por IP no aplica. El bloqueo por usuario de la base sí funciona.
export function limitarIntentos() {
  return (_req, _res, next) => next();
}
