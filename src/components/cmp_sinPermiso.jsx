import { useEffect, useId, useRef } from 'react';
import Icono from './cmp_iconos.jsx';

// Ventana "No tienes permiso". La abre ctx_auth (avisarSinPermiso) cuando:
//   - se hace clic en un módulo o aplicativo bloqueado (aunque se haya habilitado el botón
//     desde las herramientas del desarrollador), o
//   - el servidor rechaza una petición con 403 "sin_permiso".
export default function DialogoSinPermiso({ aviso, alCerrar }) {
  const ref = useRef(null);
  const id = useId();

  useEffect(() => {
    const dialogo = ref.current;
    if (aviso && !dialogo.open) dialogo.showModal();
    if (!aviso && dialogo.open) dialogo.close();
  }, [aviso]);

  return (
    <dialog
      ref={ref}
      className="dlg_dialogo acc_dialogo"
      role="alertdialog"
      aria-labelledby={`${id}-titulo`}
      aria-describedby={`${id}-cuerpo`}
      onCancel={(e) => {
        e.preventDefault();
        alCerrar();
      }}
    >
      <h2 id={`${id}-titulo`} className="dlg_titulo acc_dialogoTitulo">
        <span className="acc_dialogoIcono">
          <Icono nombre="candado" />
        </span>
        No tienes permiso
      </h2>
      <div id={`${id}-cuerpo`} className="dlg_cuerpo">
        <p>{aviso?.mensaje}</p>
        <p>Si necesitas este acceso, pídeselo a un administrador del sistema.</p>
      </div>
      <div className="dlg_acciones">
        <button type="button" className="btn_primario" onClick={alCerrar} autoFocus>
          Entendido
        </button>
      </div>
    </dialog>
  );
}
