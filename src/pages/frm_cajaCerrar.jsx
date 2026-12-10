import { useEffect, useId, useRef, useState } from 'react';
import { cerrarTurno } from '../api/api_caja.js';
import { formatoDinero } from '../utl_formato.js';
import { leerNumero } from '../utl_inventario.js';

// Ventana para cerrar un turno: se cuenta el efectivo de la gaveta (por billete o el total) y la
// base calcula la diferencia con lo esperado. A quien cierra su propio turno no se le muestra lo
// esperado antes de contar (cierre a ciego). Un supervisor que cierra el turno de otro indica el motivo.
//   alGuardar(turno)
const BILLETES = [500, 200, 100, 50, 20, 10, 5, 2, 1];

export default function CajaCerrar({ abierto, turno, propio, alGuardar, alCerrar }) {
  const ref = useRef(null);
  const id = useId();
  const [porBillete, setPorBillete] = useState(true);
  const [conteo, setConteo] = useState({});
  const [total, setTotal] = useState('');
  const [observacion, setObservacion] = useState('');
  const [errores, setErrores] = useState({});
  const [error, setError] = useState('');
  const [guardando, setGuardando] = useState(false);

  useEffect(() => {
    const dialogo = ref.current;
    if (abierto && !dialogo.open) {
      setConteo({});
      setTotal('');
      setObservacion('');
      setErrores({});
      setError('');
      dialogo.showModal();
    }
    if (!abierto && dialogo.open) dialogo.close();
  }, [abierto]);

  const sumaBilletes =
    Math.round(
      (BILLETES.reduce((s, b) => s + (Number.parseInt(conteo[b], 10) || 0) * b, 0) + (leerNumero(conteo.monedas) || 0)) * 100,
    ) / 100;
  const contado = porBillete ? sumaBilletes : leerNumero(total);

  async function guardar(e) {
    e.preventDefault();
    const x = {};
    if (contado === null || Number.isNaN(contado) || contado < 0) x.montoContado = 'Indica el efectivo contado.';
    else if (Math.abs(Math.round(contado * 100) - contado * 100) > 1e-6) x.montoContado = 'Hasta 2 decimales.';
    if (porBillete && BILLETES.some((b) => conteo[b] && !/^\d+$/.test(String(conteo[b]).trim()))) x.montoContado = 'Los billetes se cuentan en números enteros.';
    if (!propio && !observacion.trim()) x.observacion = `Indica por qué cierras el turno de ${turno.usuario}.`;
    setErrores(x);
    if (Object.keys(x).length) return;
    setGuardando(true);
    setError('');
    try {
      const r = await cerrarTurno(turno.id, { montoContado: contado, observacion: observacion.trim() });
      alGuardar(r.turno);
    } catch (err) {
      const campos = err.detalles?.campos ?? {};
      setErrores(campos);
      setError(Object.keys(campos).length ? '' : err.message);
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
          Cerrar el turno {turno.folio}
        </h2>
        <div className="dlg_cuerpo ope_formulario">
          {error && (
            <p className="inp_error" role="alert">
              {error}
            </p>
          )}
          <p>
            {turno.caja} · {propio ? 'cuenta el efectivo de la gaveta.' : `turno de ${turno.usuario}.`}
            {!propio && turno.efectivo && ` Esperado: ${formatoDinero(turno.efectivo.montoEsperado)}.`}
          </p>
          <div className="ope_modo" role="radiogroup" aria-label="Cómo contar">
            <label className="pro_casilla">
              <input type="radio" name={`${id}-modo`} checked={porBillete} onChange={() => setPorBillete(true)} disabled={guardando} />
              <span>Por billete</span>
            </label>
            <label className="pro_casilla">
              <input type="radio" name={`${id}-modo`} checked={!porBillete} onChange={() => setPorBillete(false)} disabled={guardando} />
              <span>Solo el total</span>
            </label>
          </div>
          {porBillete ? (
            <div className="ope_billetes">
              {BILLETES.map((b) => (
                <label key={b} className="ope_billete">
                  <span>L {b}</span>
                  <input inputMode="numeric" value={conteo[b] ?? ''} onChange={(e) => setConteo((c) => ({ ...c, [b]: e.target.value }))} disabled={guardando} aria-label={`Billetes de ${b} lempiras`} placeholder="0" />
                  <span className="ope_cifra gen_textoSecundario">{(Number.parseInt(conteo[b], 10) || 0) > 0 ? formatoDinero((Number.parseInt(conteo[b], 10) || 0) * b) : ''}</span>
                </label>
              ))}
              <label className="ope_billete">
                <span>Monedas</span>
                <input inputMode="decimal" value={conteo.monedas ?? ''} onChange={(e) => setConteo((c) => ({ ...c, monedas: e.target.value }))} disabled={guardando} aria-label="Total en monedas" placeholder="0.00" />
                <span />
              </label>
            </div>
          ) : (
            <label className="inp_campo">
              <span>Efectivo contado (L)</span>
              <input inputMode="decimal" value={total} onChange={(e) => setTotal(e.target.value)} disabled={guardando} autoComplete="off" autoFocus />
            </label>
          )}
          <p className="ope_totalContado">
            <span>Total contado</span>
            <strong className="ope_cifra">{contado !== null && !Number.isNaN(contado) ? formatoDinero(contado) : '—'}</strong>
          </p>
          {errores.montoContado && <span className="inp_errorCampo">{errores.montoContado}</span>}
          <label className="inp_campo">
            <span>Nota {propio && <span className="pro_opcional">(opcional)</span>}</span>
            <textarea rows={2} value={observacion} onChange={(e) => setObservacion(e.target.value)} maxLength={500} disabled={guardando} aria-invalid={errores.observacion ? 'true' : undefined} />
            {errores.observacion && <span className="inp_errorCampo">{errores.observacion}</span>}
          </label>
          <p className="inp_ayuda">Después de cerrar no se pueden registrar más ventas ni movimientos en este turno.</p>
        </div>
        <div className="dlg_acciones">
          <button type="button" className="btn_secundario" onClick={alCerrar} disabled={guardando}>
            Cancelar
          </button>
          <button type="submit" className="btn_primario" disabled={guardando}>
            {guardando ? 'Cerrando…' : 'Cerrar turno'}
          </button>
        </div>
      </form>
    </dialog>
  );
}
