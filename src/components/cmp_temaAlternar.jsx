import { useState } from 'react';

// Debe coincidir con la clave que lee el script de index.html antes de pintar la página.
const CLAVE_TEMA = 'pgmz.tema';

function temaActual() {
  return document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
}

function IconoSol() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="4.5" />
      <path d="M12 2v2.5M12 19.5V22M2 12h2.5M19.5 12H22M4.9 4.9l1.8 1.8M17.3 17.3l1.8 1.8M4.9 19.1l1.8-1.8M17.3 6.7l1.8-1.8" />
    </svg>
  );
}

function IconoLuna() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5Z" />
    </svg>
  );
}

// Botón para alternar entre tema claro y oscuro. La elección se guarda en el navegador.
export default function AlternarTema({ className = '' }) {
  const [tema, setTema] = useState(temaActual);
  const oscuro = tema === 'dark';

  function alternar() {
    const nuevo = oscuro ? 'light' : 'dark';
    document.documentElement.dataset.theme = nuevo;
    try {
      localStorage.setItem(CLAVE_TEMA, nuevo);
    } catch {
      // Sin almacenamiento disponible: el tema solo dura esta visita.
    }
    setTema(nuevo);
  }

  return (
    <button
      type="button"
      className={`btn_tema ${className}`}
      onClick={alternar}
      aria-label={oscuro ? 'Cambiar a tema claro' : 'Cambiar a tema oscuro'}
      title={oscuro ? 'Cambiar a tema claro' : 'Cambiar a tema oscuro'}
    >
      {oscuro ? <IconoSol /> : <IconoLuna />}
      <span>{oscuro ? 'Tema claro' : 'Tema oscuro'}</span>
    </button>
  );
}
