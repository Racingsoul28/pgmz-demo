// Base de datos de la demo: PostgreSQL en el navegador (PGlite), guardada en IndexedDB.
// La primera vez corre database/*.sql (el mismo esquema del sistema) y los datos de ejemplo.
// Si el esquema cambia (otra versión de la demo) la base se descarta y se crea de nuevo.
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import datosDemo from './sim_datosDemo.sql?raw';

const NOMBRE = 'pgmz-demo';
const CLAVE_VERSION = 'pgmz.demo.version';

const scripts = Object.entries(import.meta.glob('../database/*.sql', { query: '?raw', import: 'default', eager: true }))
  .sort(([a], [b]) => a.localeCompare(b))
  .map(([, texto]) => texto);

// Huella del esquema y los datos: si cambia, la base guardada ya no sirve.
function huella(textos) {
  let h = 5381;
  for (const t of textos) for (let i = 0; i < t.length; i++) h = ((h << 5) + h + t.charCodeAt(i)) | 0;
  return `${__DEMO_VERSION__}-${(h >>> 0).toString(36)}`;
}
const VERSION = huella([...scripts, datosDemo]);

// Igual que la librería pg: BIGINT llega como texto (NUMERIC ya llega como texto en PGlite).
const parsers = { 20: (x) => x };

let promesa = null;
let base = null;
export let baseNueva = false;

// Fuera del navegador (pruebas con Node) la base queda solo en memoria.
const enNavegador = typeof indexedDB !== 'undefined';

async function crear() {
  if (enNavegador && localStorage.getItem(CLAVE_VERSION) !== VERSION) await borrarIndexedDb();

  const opciones = { extensions: { pgcrypto }, parsers, relaxedDurability: true };
  base = enNavegador ? await PGlite.create(`idb://${NOMBRE}`, opciones) : await PGlite.create(opciones);
  const { rows } = await base.query(`SELECT to_regclass('public.tbl_usuarios') IS NOT NULL AS existe`);
  if (!rows[0].existe) {
    for (const texto of scripts) await base.exec(texto);
    await base.exec(datosDemo);
    baseNueva = true;
  }
  if (enNavegador) localStorage.setItem(CLAVE_VERSION, VERSION);
  return base;
}

export function obtenerBase() {
  promesa ??= crear();
  return promesa;
}

function borrarIndexedDb() {
  return new Promise((listo) => {
    const p = indexedDB.deleteDatabase(`/pglite/${NOMBRE}`);
    p.onsuccess = p.onerror = p.onblocked = () => listo();
  });
}

// Vuelve la demo a los datos de ejemplo: borra la base guardada y recarga la página.
export async function reiniciarDemo() {
  try {
    await base?.close();
  } catch {
    // ya estaba cerrada
  }
  localStorage.removeItem(CLAVE_VERSION);
  await borrarIndexedDb();
  sessionStorage.clear();
  location.reload();
}
