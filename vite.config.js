import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { copyFileSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

const aqui = (ruta) => resolve(fileURLToPath(new URL('.', import.meta.url)), ruta);
const { version } = JSON.parse(readFileSync(aqui('package.json'), 'utf8'));

// GitHub Pages publica en https://<usuario>.github.io/<repositorio>/: el flujo de trabajo pasa
// DEMO_BASE=/<repositorio>/. En local se sirve en /pgmz-demo/.
const BASE = process.env.DEMO_BASE ?? '/pgmz-demo/';

// Módulos del backend (servidor/) que no pueden correr en el navegador y se cambian por los de la demo.
const REEMPLAZOS = new Map(
  [
    ['servidor/config/cfg_entorno.js', 'simulador/reemplazos/rem_cfgEntorno.js'],
    ['servidor/middlewares/mdw_limiteIntentos.js', 'simulador/reemplazos/rem_limiteIntentos.js'],
    ['servidor/utils/utl_respaldos.js', 'simulador/reemplazos/rem_respaldos.js'],
  ].map(([original, demo]) => [aqui(original).replace(/\\/g, '/').toLowerCase(), aqui(demo)]),
);

function reemplazarModulos() {
  return {
    name: 'demo-reemplazar-modulos',
    enforce: 'pre',
    async resolveId(fuente, importador, opciones) {
      if (!importador || !fuente.startsWith('.')) return null;
      const r = await this.resolve(fuente, importador, { ...opciones, skipSelf: true });
      return (r && REEMPLAZOS.get(r.id.replace(/\\/g, '/').toLowerCase())) ?? null;
    },
  };
}

// GitHub Pages no conoce las rutas de la aplicación (/pgmz-demo/ventas…): con 404.html igual a
// index.html, al recargar o abrir un enlace directo carga la aplicación y React Router resuelve.
function copiar404() {
  return {
    name: 'demo-404',
    apply: 'build',
    closeBundle() {
      copyFileSync(aqui('dist/index.html'), aqui('dist/404.html'));
    },
  };
}

export default defineConfig({
  plugins: [react(), reemplazarModulos(), copiar404()],
  base: BASE,
  envDir: aqui('simulador'), // sin .env: la demo no lee la configuración del sistema
  define: {
    'import.meta.env.VITE_API_URL': JSON.stringify('pgmz-demo:/api'),
    __DEMO_VERSION__: JSON.stringify(version),
  },
  resolve: {
    alias: [
      { find: /^express$/, replacement: aqui('simulador/sim_express.js') },
      { find: /^pg$/, replacement: aqui('simulador/sim_pg.js') },
      { find: /^node:crypto$/, replacement: aqui('simulador/sim_crypto.js') },
    ],
  },
  optimizeDeps: { exclude: ['@electric-sql/pglite'] },
  build: { target: 'es2022', chunkSizeWarningLimit: 1500 },
  server: { port: 5180 },
});
