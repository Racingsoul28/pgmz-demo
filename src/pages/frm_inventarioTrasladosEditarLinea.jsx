import { useEffect, useId, useState } from 'react';
import { lotesParaAjuste } from '../api/api_inventario.js';
import { errorCantidad, leerNumero, textoLote } from '../utl_inventario.js';
import { nombreCompleto, textoCantidad } from '../utl_productos.js';

// Panel para agregar un producto al traslado: cantidad y, si controla caducidad, de qué lote
// sale (o «los que vencen primero»). alAgregar({ idProducto, idLote?, cantidad }) puede fallar:
// el error del servidor se muestra aquí.
export default function TrasladoLinea({ producto, alAgregar, alCancelar }) {
  const id = useId();
  const [lotes, setLotes] = useState(null);
  const [idLote, setIdLote] = useState('');
  const [cantidad, setCantidad] = useState('');
  const [error, setError] = useState('');
  const [guardando, setGuardando] = useState(false);

  useEffect(() => {
    if (!producto.controlaCaducidad) return undefined;
    let vigente = true;
    lotesParaAjuste(producto.id)
      .then((r) => vigente && setLotes(r.lotes))
      .catch((e) => vigente && setError(e.message));
    return () => {
      vigente = false;
    };
  }, [producto]);

  const lote = lotes?.find((l) => String(l.id) === idLote);
  const disponible = lote ? lote.existencia : producto.existencia;

  async function agregar(e) {
    e.preventDefault();
    const x = errorCantidad(cantidad, producto.unidad.permiteDecimales, { nombre: 'cuánto se envía' });
    if (x) return setError(x);
    const n = leerNumero(cantidad);
    if (n > disponible) return setError(`Solo hay ${textoCantidad(disponible, producto.unidad.codigo)}${lote ? ' en ese lote' : ''}.`);
    setGuardando(true);
    try {
      await alAgregar({ idProducto: producto.id, idLote: idLote ? Number(idLote) : null, cantidad: n });
    } catch (err) {
      setError(Object.values(err.detalles?.campos ?? {})[0] ?? err.message);
      setGuardando(false);
    }
  }

  return (
    <form className="ope_nueva" onSubmit={agregar} noValidate>
      <div>
        <span className="pro_nombre">{nombreCompleto(producto)}</span>
        <span className="pro_detalle">
          <span className="pro_mono">{producto.codigo}</span> · hay {textoCantidad(producto.existencia, producto.unidad.codigo)}
        </span>
      </div>
      <div className="ope_nuevaCampos">
        {producto.controlaCaducidad && (
          <label className="inp_campo ope_campoLote">
            <span>Lote</span>
            <select value={idLote} onChange={(e) => setIdLote(e.target.value)} disabled={guardando || !lotes}>
              <option value="">Los que vencen primero</option>
              {(lotes ?? []).map((l) => (
                <option key={l.id} value={l.id}>
                  {textoLote(l) || 'Sin datos'} · {textoCantidad(l.existencia, producto.unidad.codigo)}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="inp_campo ope_campoCantidad">
          <span>Cantidad ({producto.unidad.codigo})</span>
          <input
            inputMode="decimal"
            value={cantidad}
            onChange={(e) => {
              setCantidad(e.target.value);
              setError('');
            }}
            autoFocus
            disabled={guardando}
            aria-invalid={error ? 'true' : undefined}
            aria-describedby={error ? `${id}-error` : undefined}
          />
        </label>
        <div className="ope_nuevaAcciones">
          <button type="button" className="btn_secundario" onClick={alCancelar} disabled={guardando}>
            Cancelar
          </button>
          <button type="submit" className="btn_primario" disabled={guardando}>
            Agregar
          </button>
        </div>
      </div>
      {error && (
        <span id={`${id}-error`} className="inp_errorCampo">
          {error}
        </span>
      )}
    </form>
  );
}
