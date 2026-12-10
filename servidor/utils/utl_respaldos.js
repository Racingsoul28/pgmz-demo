// Carpeta de respaldos compartida con el contenedor «respaldo» (database/scripts/).
// El backend no respalda ni restaura por su cuenta: lee lo que hay en la carpeta y deja
// órdenes que el servicio ejecuta (ver scr_respaldoServicio.sh):
//   bkp_*.dump               respaldos
//   registro.log             historial del servicio
//   .verificaciones          resultado de cada verificación (archivo|ok|fecha|detalle)
//   .servicio                señal de vida y configuración del servicio (clave=valor)
//   .ordenes/<id>.orden      orden pendiente (la escribe el backend)
//   .ordenes/<id>.enproceso  orden en ejecución
//   .ordenes/<id>.resultado  orden terminada (ok, mensaje, fin + los datos de la orden)
// Mientras haya una restauración pendiente o en curso, el sistema está en mantenimiento:
// el backend no toca la base (la están reemplazando) y responde 503 a todo.
import { randomUUID } from 'node:crypto';
import { mkdir, open, readdir, readFile, rename, stat, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { config } from '../config/cfg_entorno.js';

const DIR = config.dirRespaldos;
const DIR_ORDENES = join(DIR, '.ordenes');

export const PATRON_ARCHIVO = /^bkp_[A-Za-z0-9_]+\.dump$/;
const PATRON_NOMBRE = /^bkp_.+_(\d{8})_(\d{6})_([a-z]+)\.dump$/;
const PATRON_ID = /^[A-Za-z0-9-]{1,64}$/;
const LATIDO_MAX_MS = 30_000; // el servicio da señal cada 3 s; sin señal en 30 s se considera detenido
const ESPERA_ORDEN_MS = 60_000; // una orden que el servicio no toma en 1 minuto se cancela
const CACHE_MANTENIMIENTO_MS = 1_500;

const MOTIVOS = { auto: 'Automático', manual: 'Manual', premigracion: 'Antes de migrar', prerestauracion: 'Antes de restaurar' };

// ---- Lectura de archivos clave=valor ----------------------------------------------------
function claves(texto) {
  const datos = {};
  for (const linea of texto.split(/\r?\n/)) {
    const i = linea.indexOf('=');
    if (i > 0 && !(linea.slice(0, i) in datos)) datos[linea.slice(0, i)] = linea.slice(i + 1);
  }
  return datos;
}

async function leerClaves(ruta) {
  try {
    return claves(await readFile(ruta, 'utf8'));
  } catch {
    return null;
  }
}

const numeroONulo = (texto) => (/^\d+$/.test(texto ?? '') ? Number(texto) : null);
const fechaDeEpoch = (texto) => (numeroONulo(texto) ? new Date(Number(texto) * 1000).toISOString() : null);

// ---- Servicio ------------------------------------------------------------------------------
// { activo, ultimoLatido, horas: ['13:00', …], maxHoras, dias, minimo, migracionesPendientes }
export async function estadoServicio() {
  const c = await leerClaves(join(DIR, '.servicio'));
  if (!c) return { activo: false, ultimoLatido: null, horas: [], maxHoras: null, dias: null, minimo: null, migracionesPendientes: null };
  const latido = numeroONulo(c.latido);
  return {
    activo: latido !== null && Date.now() - latido * 1000 < LATIDO_MAX_MS,
    ultimoLatido: fechaDeEpoch(c.latido),
    horas: (c.horas ?? '').split(',').filter(Boolean),
    maxHoras: numeroONulo(c.max_horas),
    dias: numeroONulo(c.dias),
    minimo: numeroONulo(c.minimo),
    migracionesPendientes: numeroONulo(c.migraciones_pendientes),
  };
}

// ---- Respaldos -----------------------------------------------------------------------------
async function verificaciones() {
  const mapa = new Map();
  try {
    for (const linea of (await readFile(join(DIR, '.verificaciones'), 'utf8')).split(/\r?\n/)) {
      const [archivo, estado, fecha, ...detalle] = linea.split('|');
      if (archivo && estado) mapa.set(archivo, { ok: estado === 'ok', fecha, detalle: detalle.join('|') });
    }
  } catch {
    // aún no hay verificaciones
  }
  return mapa;
}

// Respaldos de la carpeta, del más reciente al más antiguo.
//   [{ archivo, fecha, motivo, motivoTexto, tamano, verificacion: { ok, fecha, detalle } | null }]
// La fecha es la del archivo (es la hora en que se creó el respaldo).
export async function listarRespaldos() {
  let nombres;
  try {
    nombres = await readdir(DIR);
  } catch {
    return { carpeta: false, respaldos: [] };
  }
  const verificados = await verificaciones();
  const respaldos = [];
  for (const archivo of nombres.filter((n) => PATRON_ARCHIVO.test(n))) {
    try {
      const s = await stat(join(DIR, archivo));
      const motivo = archivo.match(PATRON_NOMBRE)?.[3] ?? 'otro';
      respaldos.push({
        archivo,
        fecha: s.mtime.toISOString(),
        motivo,
        motivoTexto: MOTIVOS[motivo] ?? 'Otro',
        tamano: s.size,
        verificacion: verificados.get(archivo) ?? null,
      });
    } catch {
      // se borró mientras se leía la carpeta
    }
  }
  respaldos.sort((a, b) => b.fecha.localeCompare(a.fecha));
  return { carpeta: true, respaldos };
}

// Ruta completa de un respaldo existente, o null.
export async function rutaRespaldo(archivo) {
  if (typeof archivo !== 'string' || !PATRON_ARCHIVO.test(archivo)) return null;
  const ruta = join(DIR, archivo);
  try {
    return (await stat(ruta)).isFile() ? ruta : null;
  } catch {
    return null;
  }
}

// Últimas líneas de registro.log (lee solo el final del archivo).
export async function leerRegistro(lineas = 80) {
  let archivo;
  try {
    archivo = await open(join(DIR, 'registro.log'), 'r');
    const { size } = await archivo.stat();
    const largo = Math.min(size, 64 * 1024);
    const { buffer } = await archivo.read(Buffer.alloc(largo), 0, largo, size - largo);
    const texto = buffer.toString('utf8').split(/\r?\n/).filter(Boolean);
    if (size > largo) texto.shift(); // la primera puede venir cortada
    return texto.slice(-lineas);
  } catch {
    return [];
  } finally {
    await archivo?.close();
  }
}

// ---- Órdenes ---------------------------------------------------------------------------------
function textoOrden(c, id, estado) {
  return {
    id,
    tipo: c.tipo,
    archivo: c.archivo || null,
    usuario: c.usuario || null,
    solicitada: fechaDeEpoch(c.solicitada),
    estado, // pendiente | en_curso | ok | error
    mensaje: c.mensaje || null,
    fin: fechaDeEpoch(c.fin),
    archivoCreado: c.archivo_creado || null,
  };
}

async function cancelarOrden(id, mensaje) {
  const ruta = join(DIR_ORDENES, `${id}.orden`);
  try {
    const original = await readFile(ruta, 'utf8');
    const temporal = join(DIR_ORDENES, `.${id}.tmp`);
    await writeFile(temporal, `ok=no\nfin=${Math.floor(Date.now() / 1000)}\nmensaje=${mensaje}\n${original}`);
    await rename(temporal, join(DIR_ORDENES, `${id}.resultado`));
    await unlink(ruta).catch(() => {});
  } catch {
    // el servicio la tomó justo ahora
  }
}

// Órdenes recientes (las pendientes y en curso primero). Cancela las que el servicio no
// tomó a tiempo (servicio detenido): así el sistema no se queda en mantenimiento.
export async function listarOrdenes(maximo = 15) {
  let nombres;
  try {
    nombres = await readdir(DIR_ORDENES);
  } catch {
    return [];
  }
  const ordenes = [];
  for (const nombre of nombres) {
    const m = nombre.match(/^([A-Za-z0-9-]+)\.(orden|enproceso|resultado)$/);
    if (!m) continue;
    const [, id, extension] = m;
    const ruta = join(DIR_ORDENES, nombre);
    const c = await leerClaves(ruta);
    if (!c) continue;
    if (extension === 'orden') {
      const s = await stat(ruta).catch(() => null);
      if (s && Date.now() - s.mtimeMs > ESPERA_ORDEN_MS) {
        await cancelarOrden(id, 'El servicio de respaldos no respondió. Revisa que el contenedor «respaldo» esté funcionando.');
        continue;
      }
    }
    const estado = { orden: 'pendiente', enproceso: 'en_curso', resultado: c.ok === 'si' ? 'ok' : 'error' }[extension];
    ordenes.push(textoOrden(c, id, estado));
  }
  const peso = { pendiente: 0, en_curso: 0, ok: 1, error: 1 };
  ordenes.sort((a, b) => peso[a.estado] - peso[b.estado] || (b.solicitada ?? '').localeCompare(a.solicitada ?? ''));
  return ordenes.slice(0, maximo);
}

export async function leerOrden(id) {
  if (!PATRON_ID.test(id ?? '')) return null;
  for (const [extension, estado] of [['resultado', null], ['enproceso', 'en_curso'], ['orden', 'pendiente']]) {
    const c = await leerClaves(join(DIR_ORDENES, `${id}.${extension}`));
    if (c) return textoOrden(c, id, estado ?? (c.ok === 'si' ? 'ok' : 'error'));
  }
  return null;
}

// Deja una orden para el servicio. datos: { tipo, archivo?, usuario: { id, usuario }, ip?, motivo? }
export async function crearOrden({ tipo, archivo, usuario, ip, motivo }) {
  const id = randomUUID();
  const lineas = [
    `tipo=${tipo}`,
    `solicitada=${Math.floor(Date.now() / 1000)}`,
    `usuario_id=${usuario.id}`,
    `usuario=${String(usuario.usuario).replace(/[^\w.@-]/g, '')}`,
    `ip=${String(ip ?? '').replace(/[^0-9A-Fa-f:.]/g, '')}`,
  ];
  if (archivo) lineas.push(`archivo=${archivo}`);
  if (motivo) lineas.push(`motivo_b64=${Buffer.from(motivo, 'utf8').toString('base64')}`);
  await mkdir(DIR_ORDENES, { recursive: true });
  const temporal = join(DIR_ORDENES, `.${id}.tmp`);
  await writeFile(temporal, `${lineas.join('\n')}\n`);
  await rename(temporal, join(DIR_ORDENES, `${id}.orden`));
  cacheMantenimiento.hasta = 0;
  return leerOrden(id);
}

// ---- Mantenimiento ---------------------------------------------------------------------------
// { activo, orden: { id, archivo, usuario, solicitada, estado } | null }
const cacheMantenimiento = { hasta: 0, valor: { activo: false, orden: null } };

export async function mantenimiento() {
  if (Date.now() < cacheMantenimiento.hasta) return cacheMantenimiento.valor;
  const orden = (await listarOrdenes(50)).find((o) => o.tipo === 'restaurar' && (o.estado === 'pendiente' || o.estado === 'en_curso'));
  cacheMantenimiento.valor = { activo: Boolean(orden), orden: orden ?? null };
  cacheMantenimiento.hasta = Date.now() + CACHE_MANTENIMIENTO_MS;
  return cacheMantenimiento.valor;
}
