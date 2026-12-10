// Intercepta fetch: las llamadas a la API (VITE_API_URL = PREFIJO) las atiende el backend
// simulado en el navegador; lo demás sigue al fetch normal. Una petición a la vez (la base es
// una sola conexión y así las transacciones no se mezclan).
import { atender } from './sim_servidor.js';

export const PREFIJO = 'pgmz-demo:';

let cola = Promise.resolve();
const fetchOriginal = window.fetch.bind(window);

function leerCuerpo(body) {
  if (body == null || body === '') return undefined;
  try {
    return JSON.parse(body);
  } catch {
    return undefined;
  }
}

window.fetch = function fetchDemo(entrada, opciones = {}) {
  const url = typeof entrada === 'string' ? entrada : entrada?.url ?? String(entrada);
  if (!url.startsWith(PREFIJO)) return fetchOriginal(entrada, opciones);

  const encabezados = opciones.headers instanceof Headers ? Object.fromEntries(opciones.headers) : opciones.headers ?? {};
  const peticion = {
    metodo: (opciones.method ?? 'GET').toUpperCase(),
    url: url.slice(PREFIJO.length),
    encabezados,
    cuerpo: leerCuerpo(opciones.body),
  };
  const turno = cola.then(async () => {
    const r = await atender(peticion);
    const sinCuerpo = r.estado === 204 || r.estado === 304;
    return new Response(sinCuerpo ? null : r.cuerpo, { status: r.estado, headers: r.encabezados });
  });
  cola = turno.catch(() => {});
  return turno;
};
