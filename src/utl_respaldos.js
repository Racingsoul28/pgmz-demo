import { formatoNumero } from './utl_formato.js';

const plural = (n, uno, varios) => `${formatoNumero(n)} ${n === 1 ? uno : varios}`;

// Tamaño de un archivo: «296 KB», «12.4 MB».
export function formatoTamano(bytes) {
  if (bytes == null) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 ** 2) return `${formatoNumero(Math.round(bytes / 1024))} KB`;
  if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
}

// Tiempo transcurrido: «hace 5 minutos», «hace 3 horas», «hace 2 días».
export function hace(fechaIso) {
  const minutos = Math.max(0, Math.round((Date.now() - new Date(fechaIso)) / 60000));
  if (minutos < 1) return 'hace un momento';
  if (minutos < 60) return `hace ${plural(minutos, 'minuto', 'minutos')}`;
  const horas = Math.round(minutos / 60);
  if (horas < 48) return `hace ${plural(horas, 'hora', 'horas')}`;
  return `hace ${plural(Math.round(horas / 24), 'día', 'días')}`;
}
