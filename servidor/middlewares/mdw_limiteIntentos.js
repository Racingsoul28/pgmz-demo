import { ErrorApi } from '../utils/utl_errores.js';
import { ipCliente } from '../utils/utl_peticion.js';

// Límite de intentos fallidos por equipo (IP), en memoria y sin librerías.
// Complementa el bloqueo por usuario de la base (seguridad_intentos_bloqueo): ese protege una
// cuenta; este frena a un equipo que prueba muchas contraseñas o muchos usuarios distintos.
//   - Cuenta las respuestas con error (4xx/5xx) de las rutas donde se usa, por IP.
//   - Con `maximo` fallos dentro de `ventanaMin` minutos responde 429 hasta que se vencen.
//   - Una respuesta correcta desde esa IP borra sus fallos.
// Se reinicia con el backend (no hace falta guardarlo: es un freno, no un registro).
export function limitarIntentos({ maximo = 10, ventanaMin = 15 } = {}) {
  const ventanaMs = ventanaMin * 60_000;
  const fallos = new Map(); // ip → [marcas de tiempo]

  const vigentes = (ip, ahora) => (fallos.get(ip) ?? []).filter((t) => ahora - t < ventanaMs);

  // Limpieza periódica de IPs sin fallos recientes (no impide que el proceso termine).
  setInterval(() => {
    const ahora = Date.now();
    for (const ip of fallos.keys()) {
      const lista = vigentes(ip, ahora);
      if (lista.length) fallos.set(ip, lista);
      else fallos.delete(ip);
    }
  }, ventanaMs).unref();

  return (req, res, next) => {
    const ip = ipCliente(req) ?? 'desconocida';
    const ahora = Date.now();
    const lista = vigentes(ip, ahora);
    if (lista.length >= maximo) {
      const minutos = Math.max(1, Math.ceil((lista[0] + ventanaMs - ahora) / 60_000));
      return next(
        new ErrorApi(429, `Demasiados intentos fallidos desde este equipo. Espera ${minutos} minuto${minutos > 1 ? 's' : ''} e inténtalo de nuevo.`, {
          codigo: 'demasiados_intentos',
        }),
      );
    }
    res.on('finish', () => {
      if (res.statusCode >= 400) fallos.set(ip, [...vigentes(ip, Date.now()), Date.now()]);
      else fallos.delete(ip);
    });
    next();
  };
}
