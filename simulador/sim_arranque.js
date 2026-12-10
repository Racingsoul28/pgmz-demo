// Punto de entrada de la demo (index.html). Prepara el backend simulado y luego carga la
// aplicación real (src/app_main.jsx) sin cambios.
import './sty_demo.css';

// Lo que el backend espera de Node.
globalThis.process ??= { env: { NODE_ENV: 'production' } };

const raiz = document.getElementById('root');
raiz.innerHTML = `<div class="demo_carga"><div class="demo_cargaRueda"></div><p>Preparando la base de datos de la demo…</p></div>`;

try {
  await import('./sim_fetch.js');
  const bd = await import('./sim_baseDatos.js');
  await bd.obtenerBase();
  if (bd.baseNueva) {
    raiz.querySelector('p').textContent = 'Cargando ventas de ejemplo…';
    const { sembrarVentas } = await import('./sim_semilla.js');
    await sembrarVentas();
  }
  raiz.innerHTML = '';
  (await import('./sim_aviso.js')).mostrarAviso();
  await import('../src/app_main.jsx');
} catch (e) {
  console.error(e);
  raiz.innerHTML = `<div class="demo_carga"><p>No se pudo iniciar la demo: ${String(e?.message ?? e)}</p>
    <p>Prueba con otro navegador (Chrome, Edge o Firefox recientes) o recarga la página.</p></div>`;
}
