import { useEffect, useId, useRef } from 'react';

// Diálogo modal de confirmación con <dialog> nativo: atrapa el foco y se cierra con Escape.
// Se muestra mientras "abierto" sea verdadero; Escape o Cancelar llaman a alCancelar.
// Cada diálogo usa ids propios (useId), así pueden convivir varios en la misma pantalla.
export default function DialogoConfirmar({ abierto, titulo, children, textoConfirmar, peligroso, ocupado, alConfirmar, alCancelar }) {
  const ref = useRef(null);
  const id = useId();

  useEffect(() => {
    const dialogo = ref.current;
    if (abierto && !dialogo.open) dialogo.showModal();
    if (!abierto && dialogo.open) dialogo.close();
  }, [abierto]);

  return (
    <dialog
      ref={ref}
      className="dlg_dialogo"
      aria-labelledby={`${id}-titulo`}
      aria-describedby={`${id}-cuerpo`}
      onCancel={(e) => {
        e.preventDefault();
        if (!ocupado) alCancelar();
      }}
    >
      <h2 id={`${id}-titulo`} className="dlg_titulo">
        {titulo}
      </h2>
      <div id={`${id}-cuerpo`} className="dlg_cuerpo">
        {children}
      </div>
      <div className="dlg_acciones">
        <button type="button" className="btn_secundario" onClick={alCancelar} disabled={ocupado}>
          Cancelar
        </button>
        <button
          type="button"
          className={peligroso ? 'btn_peligro' : 'btn_primario'}
          onClick={alConfirmar}
          disabled={ocupado}
        >
          {ocupado ? 'Guardando…' : textoConfirmar}
        </button>
      </div>
    </dialog>
  );
}
