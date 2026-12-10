import { fileURLToPath } from 'node:url';

// Configuración leída de las variables de entorno (.env en la raíz del proyecto).
const entorno = process.env.NODE_ENV ?? 'development';

export const config = {
  entorno,
  esProduccion: entorno === 'production',
  puerto: Number(process.env.BACKEND_PORT ?? 3000),
  urlBaseDatos: process.env.DATABASE_URL,
  // Carpeta de respaldos compartida con el contenedor «respaldo» (pantalla Respaldos).
  // En producción la monta docker-compose.prod.yml en /respaldos; en desarrollo es
  // backups/desarrollo del proyecto (la misma que usa docker-compose.dev.yml).
  dirRespaldos: process.env.RESPALDO_RUTA || fileURLToPath(new URL('../../../backups/desarrollo/', import.meta.url)),
};

if (!config.urlBaseDatos) {
  throw new Error('Falta la variable de entorno DATABASE_URL.');
}
