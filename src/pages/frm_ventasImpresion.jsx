import { useEffect, useId, useRef, useState } from 'react';
import { FORMATOS_IMPRESION, guardarImpresion, leerImpresion } from '../utl_impresion.js';

// Preferencias de impresión de este equipo: formato (ticket 80 mm o carta) y si se imprime solo
// al cobrar. Se guardan en el navegador, así cada caja usa su propia impresora.
export default function VentasImpresion({ abierto, alCerrar }) {
  const ref = useRef(null);
  const id = useId();
  const [datos, setDatos] = useState(leerImpresion);

  useEffect(() => {
    const dialogo = ref.current;
    if (abierto && !dialogo.open) {
      setDatos(leerImpresion());
      dialogo.showModal();
    }
    if (!abierto && dialogo.open) dialogo.close();
  }, [abierto]);

  function guardar(e) {
    e.preventDefault();
    guardarImpresion(datos);
    alCerrar();
  }

  return (
    <dialog
      ref={ref}
      className="dlg_dialogo dlg_formulario"
      aria-labelledby={`${id}-titulo`}
      onCancel={(e) => {
        e.preventDefault();
        alCerrar();
      }}
    >
      <form onSubmit={guardar}>
        <h2 id={`${id}-titulo`} className="dlg_titulo">
          Impresión en este equipo
        </h2>
        <div className="dlg_cuerpo ope_formulario">
          <fieldset className="ope_opciones">
            <legend>Formato</legend>
            {Object.entries(FORMATOS_IMPRESION).map(([clave, f]) => (
              <label key={clave} className="ope_opcion">
                <input type="radio" name={`${id}-formato`} checked={datos.formato === clave} onChange={() => setDatos((d) => ({ ...d, formato: clave }))} />
                <span>
                  <span className="ope_opcionNombre">{f.nombre}</span>
                  <span className="inp_ayuda">{f.ayuda}</span>
                </span>
              </label>
            ))}
          </fieldset>
          <label className="pro_casilla">
            <input type="checkbox" checked={datos.imprimirAlCobrar} onChange={(e) => setDatos((d) => ({ ...d, imprimirAlCobrar: e.target.checked }))} />
            <span>Imprimir al terminar de cobrar</span>
          </label>
          <p className="inp_ayuda">La impresora se elige en la ventana de impresión del navegador. Solo cambia este equipo.</p>
        </div>
        <div className="dlg_acciones">
          <button type="button" className="btn_secundario" onClick={alCerrar}>
            Cancelar
          </button>
          <button type="submit" className="btn_primario">
            Guardar
          </button>
        </div>
      </form>
    </dialog>
  );
}
