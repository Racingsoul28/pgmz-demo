import { useEffect, useId, useRef, useState } from 'react';
import { copiarPrecios } from '../api/api_productosPrecios.js';
import { opcionesCategorias } from '../utl_productos.js';
import { plural } from '../utl_productosAuxiliares.js';

// Ventana «Copiar precios entre sucursales» (desde frm_productosPrecios).
// Antes de copiar muestra cuántos precios cambiarían (vista previa del servidor).
//   sucursales → todas (origen: cualquiera; destino: activas)
//   idDestino  → sucursal sugerida como destino (la que se está viendo)
//   listas     → { categorias } para limitar a una categoría (opcional)
//   alCopiar({ productos });  alCerrar
export default function ProductosPreciosCopiar({ sucursales, idDestino, listas, alCopiar, alCerrar }) {
  const ref = useRef(null);
  const id = useId();
  const activas = sucursales.filter((s) => s.activo);
  // Sugerencia: de la principal hacia la sucursal que se está viendo (o hacia otra activa si se ve la principal).
  const [datos, setDatos] = useState(() => {
    const origen = sucursales.find((s) => s.esPrincipal) ?? sucursales[0];
    const destino = idDestino !== origen?.id && activas.some((s) => s.id === idDestino) ? idDestino : activas.find((s) => s.id !== origen?.id)?.id;
    return { origen: origen?.id ?? '', destino: destino ?? '', idCategoria: '', soloSinPrecio: true };
  });
  const [vista, setVista] = useState(null); // { productos } de la vista previa
  const [error, setError] = useState('');
  const [ocupado, setOcupado] = useState(false);

  useEffect(() => {
    ref.current.showModal();
  }, []);

  // Vista previa cada vez que cambian las opciones.
  useEffect(() => {
    if (!datos.origen || !datos.destino || datos.origen === datos.destino) {
      setVista(null);
      return;
    }
    let vigente = true;
    setVista(null);
    copiarPrecios({ ...datos, idCategoria: datos.idCategoria || null, aplicar: false })
      .then((r) => vigente && setVista(r))
      .catch((e) => vigente && setError(e.message));
    return () => {
      vigente = false;
    };
  }, [datos]);

  const cambiar = (campo, valor) => {
    setError('');
    setDatos((d) => ({ ...d, [campo]: valor }));
  };

  async function copiar(e) {
    e.preventDefault();
    if (!vista?.productos) return;
    setOcupado(true);
    try {
      const r = await copiarPrecios({ ...datos, idCategoria: datos.idCategoria || null, aplicar: true });
      alCopiar(r);
    } catch (err) {
      setError(err.message);
    } finally {
      setOcupado(false);
    }
  }

  const nombre = (idS) => sucursales.find((s) => s.id === idS)?.nombre ?? '';
  const misma = datos.origen && datos.origen === datos.destino;

  return (
    <dialog
      ref={ref}
      className="dlg_dialogo dlg_formulario"
      aria-labelledby={`${id}-titulo`}
      onCancel={(e) => {
        e.preventDefault();
        if (!ocupado) alCerrar();
      }}
    >
      <form onSubmit={copiar} noValidate>
        <h2 id={`${id}-titulo`} className="dlg_titulo">
          Copiar precios entre sucursales
        </h2>
        <div className="dlg_cuerpo pro_formulario">
          {error && (
            <p className="inp_error" role="alert">
              {error}
            </p>
          )}
          <div className="pro_fila">
            <label className="inp_campo">
              <span>Copiar de</span>
              <select value={datos.origen} onChange={(e) => cambiar('origen', Number(e.target.value))} disabled={ocupado}>
                {sucursales.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.nombre}
                    {!s.activo ? ' (inactiva)' : ''}
                  </option>
                ))}
              </select>
            </label>
            <label className="inp_campo">
              <span>A la sucursal</span>
              <select value={datos.destino} onChange={(e) => cambiar('destino', Number(e.target.value))} disabled={ocupado}>
                {activas.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.nombre}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <label className="inp_campo">
            <span>
              Categoría <span className="pro_opcional">(opcional)</span>
            </span>
            <select value={datos.idCategoria} onChange={(e) => cambiar('idCategoria', e.target.value ? Number(e.target.value) : '')} disabled={ocupado}>
              <option value="">Todas</option>
              {listas &&
                opcionesCategorias(listas.categorias, datos.idCategoria).map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.texto}
                  </option>
                ))}
            </select>
          </label>
          <label className="pro_casilla">
            <input type="checkbox" checked={datos.soloSinPrecio} onChange={(e) => cambiar('soloSinPrecio', e.target.checked)} disabled={ocupado} />
            <span>
              Solo productos que no tienen precio en el destino
              <span className="inp_ayuda pro_casillaAyuda">
                Desmárcalo para que el destino quede con los mismos precios que el origen (reemplaza los distintos).
              </span>
            </span>
          </label>
          <p className="pro_vistaPrevia" role="status">
            {misma
              ? 'Elige dos sucursales distintas.'
              : vista === null
                ? 'Calculando…'
                : vista.productos === 0
                  ? `No hay precios que copiar: ${nombre(datos.destino)} ya tiene esos precios.`
                  : `Se registrarán ${plural(vista.productos, 'precio', 'precios')} en ${nombre(datos.destino)}. Los anteriores quedan en el historial.`}
          </p>
        </div>
        <div className="dlg_acciones">
          <button type="button" className="btn_secundario" onClick={alCerrar} disabled={ocupado}>
            Cancelar
          </button>
          <button type="submit" className="btn_primario" disabled={ocupado || !vista?.productos || misma}>
            {ocupado ? 'Copiando…' : vista?.productos ? `Copiar ${plural(vista.productos, 'precio', 'precios')}` : 'Copiar precios'}
          </button>
        </div>
      </form>
    </dialog>
  );
}
