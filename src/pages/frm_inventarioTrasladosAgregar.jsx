import { useEffect, useId, useRef, useState } from 'react';
import { crearTraslado } from '../api/api_inventario.js';

// Ventana para empezar un traslado: a qué sucursal va y una nota.
export default function TrasladoAgregar({ abierto, destinos, origen, alGuardar, alCerrar }) {
  const ref = useRef(null);
  const id = useId();
  const [datos, setDatos] = useState({ idDestino: '', observacion: '' });
  const [error, setError] = useState('');
  const [guardando, setGuardando] = useState(false);

  useEffect(() => {
    const dialogo = ref.current;
    if (abierto && !dialogo.open) {
      setDatos({ idDestino: destinos.length === 1 ? String(destinos[0].id) : '', observacion: '' });
      setError('');
      dialogo.showModal();
    }
    if (!abierto && dialogo.open) dialogo.close();
  }, [abierto, destinos]);

  async function guardar(e) {
    e.preventDefault();
    if (!datos.idDestino) {
      setError('Elige la sucursal a la que se envía.');
      return;
    }
    setGuardando(true);
    try {
      const r = await crearTraslado({ idDestino: Number(datos.idDestino), observacion: datos.observacion.trim() });
      alGuardar(r.traslado);
    } catch (err) {
      setError(Object.values(err.detalles?.campos ?? {})[0] ?? err.message);
    } finally {
      setGuardando(false);
    }
  }

  return (
    <dialog
      ref={ref}
      className="dlg_dialogo dlg_formulario"
      aria-labelledby={`${id}-titulo`}
      onCancel={(e) => {
        e.preventDefault();
        if (!guardando) alCerrar();
      }}
    >
      <form onSubmit={guardar} noValidate>
        <h2 id={`${id}-titulo`} className="dlg_titulo">
          Nuevo traslado
        </h2>
        <div className="dlg_cuerpo ope_formulario">
          {error && (
            <p className="inp_error" role="alert">
              {error}
            </p>
          )}
          <fieldset className="ope_opciones">
            <legend>Desde {origen} hacia</legend>
            {destinos.map((s) => (
              <label key={s.id} className="ope_opcion">
                <input type="radio" name={`${id}-destino`} checked={datos.idDestino === String(s.id)} onChange={() => setDatos((d) => ({ ...d, idDestino: String(s.id) }))} disabled={guardando} />
                <span className="ope_opcionNombre">{s.nombre}</span>
              </label>
            ))}
          </fieldset>
          <label className="inp_campo">
            <span>
              Nota <span className="pro_opcional">(opcional)</span>
            </span>
            <input value={datos.observacion} onChange={(e) => setDatos((d) => ({ ...d, observacion: e.target.value }))} maxLength={500} disabled={guardando} placeholder="Quién lo lleva, por qué…" />
          </label>
        </div>
        <div className="dlg_acciones">
          <button type="button" className="btn_secundario" onClick={alCerrar} disabled={guardando}>
            Cancelar
          </button>
          <button type="submit" className="btn_primario" disabled={guardando}>
            {guardando ? 'Creando…' : 'Crear y agregar productos'}
          </button>
        </div>
      </form>
    </dialog>
  );
}
