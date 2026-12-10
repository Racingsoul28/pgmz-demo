import app from './srv_app.js';
import { config } from './config/cfg_entorno.js';
import { pool } from './db/bd_conexion.js';

const servidor = app.listen(config.puerto, () => {
  console.log(`API escuchando en el puerto ${config.puerto} (${config.entorno})`);
});

// Cierre ordenado (docker stop envía SIGTERM): deja terminar las peticiones y cierra la base.
function cerrar(senal) {
  console.log(`${senal} recibido, cerrando…`);
  servidor.close(async () => {
    await pool.end();
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10_000).unref();
}
process.on('SIGTERM', cerrar);
process.on('SIGINT', cerrar);
