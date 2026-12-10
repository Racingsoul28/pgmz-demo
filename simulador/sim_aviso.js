// Aviso flotante de la demo: credenciales, dónde quedan los datos y botón para reiniciarlos.
import { reiniciarDemo } from './sim_baseDatos.js';

const CLAVE_OCULTO = 'pgmz.demo.avisoOculto';

export function mostrarAviso() {
  const caja = document.createElement('aside');
  caja.className = 'demo_aviso';
  caja.innerHTML = `
    <button type="button" class="demo_avisoPestana" title="Información de la demo">Demo</button>
    <div class="demo_avisoContenido">
      <strong>Demo en el navegador</strong>
      <p>Usuarios: <code>admin</code> / <code>admin123</code> · <code>cajero</code> / <code>cajero123</code></p>
      <p>Los datos son de ejemplo y se guardan solo en este navegador. Respaldos no está disponible.</p>
      <div class="demo_avisoBotones">
        <button type="button" data-accion="reiniciar">Reiniciar datos</button>
        <button type="button" data-accion="ocultar">Ocultar</button>
      </div>
    </div>`;
  const alternar = (oculto) => {
    caja.classList.toggle('demo_avisoOculto', oculto);
    localStorage.setItem(CLAVE_OCULTO, oculto ? '1' : '');
  };
  caja.querySelector('.demo_avisoPestana').addEventListener('click', () => alternar(false));
  caja.querySelector('[data-accion="ocultar"]').addEventListener('click', () => alternar(true));
  caja.querySelector('[data-accion="reiniciar"]').addEventListener('click', async (e) => {
    if (!confirm('¿Volver a los datos de ejemplo? Se pierde todo lo que hiciste en la demo.')) return;
    e.target.disabled = true;
    e.target.textContent = 'Reiniciando…';
    await reiniciarDemo();
  });
  alternar(localStorage.getItem(CLAVE_OCULTO) === '1');
  document.body.append(caja);
}
