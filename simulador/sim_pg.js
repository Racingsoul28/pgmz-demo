// Reemplazo de la librería «pg» sobre PGlite (PostgreSQL compilado a WebAssembly).
// La base es una sola conexión: sim_fetch.js atiende las peticiones de una en una, así que
// una transacción (pool.connect → BEGIN … COMMIT) nunca se mezcla con otra petición.
import { obtenerBase } from './sim_baseDatos.js';

// Igual que pg: rowCount es la cantidad de filas devueltas o afectadas.
function adaptar(r) {
  const rows = r?.rows ?? [];
  return { rows, rowCount: rows.length || r?.affectedRows || 0, fields: r?.fields ?? [] };
}

async function consultar(texto, valores) {
  const base = await obtenerBase();
  if (valores && valores.length) return adaptar(await base.query(texto, valores));
  // Sin parámetros pg usa el protocolo simple (admite varias sentencias): se usa exec.
  const resultados = await base.exec(texto);
  return adaptar(resultados[resultados.length - 1]);
}

class Pool {
  constructor() {}
  query(texto, valores) {
    return consultar(texto, valores);
  }
  async connect() {
    return { query: (texto, valores) => consultar(texto, valores), release() {} };
  }
  on() {
    return this;
  }
  async end() {}
}

const pg = { Pool, types: { setTypeParser() {} } };
export default pg;
export { Pool };
