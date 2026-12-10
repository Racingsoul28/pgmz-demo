// Copia el sistema a la demo: `npm run sincronizar` (desde demo/, dentro del proyecto principal).
//   ../frontend/src        → src/          (la aplicación, sin cambios)
//   ../frontend/public     → public/
//   ../frontend/index.html → index.html    (arranca con simulador/sim_arranque.js)
//   ../backend/src         → servidor/     (el backend real; vite.config.js cambia lo que no corre en el navegador)
//   ../database/init/*.sql → database/     (el esquema y los datos base)
// También copia la versión de backend/package.json. Lo propio de la demo está en simulador/.
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const demo = fileURLToPath(new URL('.', import.meta.url));
const raiz = join(demo, '..');

if (!existsSync(join(raiz, 'frontend', 'src')) || !existsSync(join(raiz, 'backend', 'src'))) {
  console.error('No se encontró el proyecto principal (../frontend y ../backend). Corre esto desde demo/ dentro del proyecto.');
  process.exit(1);
}

function copiarCarpeta(origen, destino) {
  rmSync(join(demo, destino), { recursive: true, force: true });
  cpSync(join(raiz, origen), join(demo, destino), { recursive: true, filter: (r) => !r.endsWith('.gitkeep') });
  console.log(`  ${origen} → ${destino}`);
}

copiarCarpeta('frontend/src', 'src');
copiarCarpeta('frontend/public', 'public');
copiarCarpeta('backend/src', 'servidor');

rmSync(join(demo, 'database'), { recursive: true, force: true });
mkdirSync(join(demo, 'database'));
const sql = readdirSync(join(raiz, 'database', 'init')).filter((f) => f.endsWith('.sql')).sort();
for (const f of sql) cpSync(join(raiz, 'database', 'init', f), join(demo, 'database', f));
console.log(`  database/init → database (${sql.length} archivos .sql)`);

const html = readFileSync(join(raiz, 'frontend', 'index.html'), 'utf8')
  .replace('/src/app_main.jsx', '/simulador/sim_arranque.js')
  .replace('href="/favicon.svg"', 'href="%BASE_URL%favicon.svg"')
  .replace('<title>PGMZ</title>', '<title>PGMZ · Demo</title>');
writeFileSync(join(demo, 'index.html'), html);
console.log('  frontend/index.html → index.html');

const { version } = JSON.parse(readFileSync(join(raiz, 'backend', 'package.json'), 'utf8'));
const paquete = JSON.parse(readFileSync(join(demo, 'package.json'), 'utf8'));
if (paquete.version !== version) {
  paquete.version = version;
  writeFileSync(join(demo, 'package.json'), `${JSON.stringify(paquete, null, 2)}\n`);
}
console.log(`Listo: demo con la versión ${version}.`);
