import { useEffect, useId, useRef, useState } from 'react';
import { agregarProductosAjuste, listarExistencias } from '../api/api_inventario.js';

// Ventana «Agregar varios productos» de un conteo: agrega de una vez los productos sin lotes que
// falten (todos, de una categoría o solo los que el sistema tiene en 0) con lo que dice el sistema,
// para luego escribir lo contado. Los productos con caducidad se agregan uno a uno (por lote).
//   alGuardar({ ajuste, agregados })
export default function InventarioAjusteProductos({ abierto, idAjuste, inicial, alGuardar, alCerrar }) {
  const ref = useRef(null);
  const id = useId();
  const [categorias, setCategorias] = useState(null);
  const [datos, setDatos] = useState({ idCategoria: '', sinExistencia: false });
  const [error, setError] = useState('');
  const [guardando, setGuardando] = useState(false);

  useEffect(() => {
    const dialogo = ref.current;
    if (abierto && !dialogo.open) {
      setDatos({ idCategoria: '', sinExistencia: inicial });
      setError('');
      dialogo.showModal();
      if (!categorias) {
        listarExistencias({ porPagina: 1 })
          .then((r) => setCategorias(r.categorias))
          .catch((e) => setError(e.message));
      }
    }
    if (!abierto && dialogo.open) dialogo.close();
  }, [abierto, inicial, categorias]);

  async function guardar(e) {
    e.preventDefault();
    setGuardando(true);
    setError('');
    try {
      alGuardar(await agregarProductosAjuste(idAjuste, { idCategoria: datos.idCategoria ? Number(datos.idCategoria) : null, sinExistencia: datos.sinExistencia }));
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
          Agregar varios productos
        </h2>
        <div className="dlg_cuerpo ope_formulario">
          {error && (
            <p className="inp_error" role="alert">
              {error}
            </p>
          )}
          <p className="gen_textoSecundario">Se agregan los que todavía no están en el ajuste, con la cantidad que dice el sistema. Después escribe lo que contaste en cada uno.</p>
          <label className="inp_campo">
            <span>Categoría</span>
            <select value={datos.idCategoria} onChange={(e) => setDatos((d) => ({ ...d, idCategoria: e.target.value }))} disabled={guardando || !categorias}>
              <option value="">Todas</option>
              {(categorias ?? []).map((c) => (
                <option key={c.id} value={c.id}>
                  {c.padre ? `${c.padre} › ${c.nombre}` : c.nombre}
                </option>
              ))}
            </select>
          </label>
          <label className="pro_casilla">
            <input type="checkbox" checked={datos.sinExistencia} onChange={(e) => setDatos((d) => ({ ...d, sinExistencia: e.target.checked }))} disabled={guardando} />
            <span>Solo los que el sistema tiene en 0</span>
          </label>
          <p className="inp_ayuda">Los productos con caducidad no se agregan aquí: búscalos uno a uno para indicar el lote.</p>
        </div>
        <div className="dlg_acciones">
          <button type="button" className="btn_secundario" onClick={alCerrar} disabled={guardando}>
            Cancelar
          </button>
          <button type="submit" className="btn_primario" disabled={guardando}>
            {guardando ? 'Agregando…' : 'Agregar'}
          </button>
        </div>
      </form>
    </dialog>
  );
}
