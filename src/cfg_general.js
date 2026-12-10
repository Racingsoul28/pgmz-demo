// Configuración general del frontend. Los valores se pueden sobrescribir en el .env (prefijo VITE_).
export const config = {
  // Nombre de fábrica del sistema; el que se muestra es el parámetro sistema_nombre (ctx_sistema.jsx).
  nombreSistema: import.meta.env.VITE_NOMBRE_SISTEMA ?? 'Pulpería Gomez',
  siglas: 'PGMZ',
  locale: import.meta.env.VITE_LOCALE ?? 'es-HN',
  moneda: import.meta.env.VITE_MONEDA ?? 'HNL',
};
