import pg from 'pg';
import { config } from '../config/cfg_entorno.js';

export const pool = new pg.Pool({ connectionString: config.urlBaseDatos });

// Un cliente inactivo que pierde la conexión emite 'error'; sin este manejador el proceso se cae.
pool.on('error', (err) => {
  console.error('Error en una conexión inactiva de PostgreSQL:', err.message);
});

// Ejecuta una consulta parametrizada: consultar('SELECT ... WHERE id = $1', [id]).
export function consultar(texto, valores) {
  return pool.query(texto, valores);
}

// Ejecuta fn(cliente) dentro de una transacción: COMMIT si termina bien, ROLLBACK si lanza un error.
export async function transaccion(fn) {
  const cliente = await pool.connect();
  try {
    await cliente.query('BEGIN');
    const resultado = await fn(cliente);
    await cliente.query('COMMIT');
    return resultado;
  } catch (err) {
    await cliente.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    cliente.release();
  }
}
