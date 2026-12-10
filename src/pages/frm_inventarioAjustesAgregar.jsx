import { useEffect, useId, useRef, useState } from 'react';
import { crearAjuste } from '../api/api_inventario.js';
import { AYUDA_MOTIVO } from '../utl_inventario.js';

// Ventana para empezar un ajuste: motivo y nota. Se crea en borrador en la sucursal de la sesión
// y se abre en su pestaña para agregar los productos.
//   motivos → { clave: { nombre, tipo } } del servidor;  motivoInicial → sugerido (p. ej. 'inicial')
//   alGuardar(ajuste)
export default function InventarioAjusteAgregar({ abierto, motivos, motivoInicial = 'conteo', sucursal, alGuardar, alCerrar }) {
  const ref = useRef(null);
  const id = useId();
  const [datos, setDatos] = useState({ motivo: motivoInicial, observacion: '' });
  const [error, setError] = useState('');
  const [guardando, setGuardando] = useState(false);

  useEffect(() => {
    const dialogo = ref.current;
    if (abierto && !dialogo.open) {
      setDatos({ motivo: motivoInicial, observacion: '' });
      setError('');
      dialogo.showModal();
    }
    if (!abierto && dialogo.open) dialogo.close();
  }, [abierto, motivoInicial]);

  async function guardar(e) {
    e.preventDefault();
    if (datos.observacion.trim().length > 500) return setError('La nota no puede pasar de 500 caracteres.');
    setGuardando(true);
    setError('');
    try {
      const { ajuste } = await crearAjuste({ motivo: datos.motivo, observacion: datos.observacion.trim() });
      alGuardar(ajuste);
    } catch (err) {
      setError(err.message);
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
          Nuevo ajuste de inventario
        </h2>
        <div className="dlg_cuerpo ope_formulario">
          {error && (
            <p className="inp_error" role="alert">
              {error}
            </p>
          )}
          <fieldset className="ope_opciones">
            <legend>Motivo</legend>
            {Object.entries(motivos).map(([clave, m]) => (
              <label key={clave} className="ope_opcion">
                <input type="radio" name="motivo" value={clave} checked={datos.motivo === clave} onChange={() => setDatos((d) => ({ ...d, motivo: clave }))} disabled={guardando} />
                <span>
                  <span className="ope_opcionNombre">{m.nombre}</span>
                  <span className="inp_ayuda">{AYUDA_MOTIVO[clave]}</span>
                </span>
              </label>
            ))}
          </fieldset>
          <label className="inp_campo">
            <span>
              Nota <span className="pro_opcional">(opcional)</span>
            </span>
            <textarea
              rows={2}
              value={datos.observacion}
              onChange={(e) => setDatos((d) => ({ ...d, observacion: e.target.value }))}
              maxLength={500}
              placeholder="Por ejemplo: conteo de fin de mes, bodega"
              disabled={guardando}
            />
          </label>
          <p className="inp_ayuda">Se registra en {sucursal}. Queda en borrador: las existencias cambian hasta que se aplique.</p>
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
