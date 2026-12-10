import { useEffect, useId, useRef, useState } from 'react';
import { registrarMovimientoCaja } from '../api/api_caja.js';
import { leerNumero } from '../utl_inventario.js';

// Ventana para registrar una entrada o salida de efectivo en el turno (caja.movimientos):
// cambio que se trae, gastos menores, retiros para depósito… Queda en el cierre del turno.
//   tipo: 'entrada' | 'salida';  alGuardar(turno)
const SUGERENCIAS = {
  entrada: ['Cambio (sencillo)', 'Reposición de efectivo'],
  salida: ['Retiro para depósito', 'Gasto menor', 'Pago de servicio'],
};

export default function CajaMovimiento({ abierto, tipo, turno, alGuardar, alCerrar }) {
  const ref = useRef(null);
  const id = useId();
  const [datos, setDatos] = useState({ concepto: '', monto: '' });
  const [errores, setErrores] = useState({});
  const [error, setError] = useState('');
  const [guardando, setGuardando] = useState(false);

  useEffect(() => {
    const dialogo = ref.current;
    if (abierto && !dialogo.open) {
      setDatos({ concepto: '', monto: '' });
      setErrores({});
      setError('');
      dialogo.showModal();
    }
    if (!abierto && dialogo.open) dialogo.close();
  }, [abierto]);

  async function guardar(e) {
    e.preventDefault();
    const monto = leerNumero(datos.monto);
    const x = {};
    if (!datos.concepto.trim()) x.concepto = 'Indica el motivo.';
    if (monto === null || Number.isNaN(monto) || monto <= 0) x.monto = 'Indica el monto.';
    else if (Math.abs(Math.round(monto * 100) - monto * 100) > 1e-6) x.monto = 'Hasta 2 decimales.';
    setErrores(x);
    if (Object.keys(x).length) return;
    setGuardando(true);
    setError('');
    try {
      const r = await registrarMovimientoCaja(turno.id, { tipo, concepto: datos.concepto.trim(), monto });
      alGuardar(r.turno);
    } catch (err) {
      const campos = err.detalles?.campos ?? {};
      setErrores(campos);
      setError(Object.keys(campos).length ? '' : err.message);
    } finally {
      setGuardando(false);
    }
  }

  const errorDe = (campo) => (errores[campo] ? { 'aria-invalid': 'true', 'aria-describedby': `${id}-${campo}` } : {});
  const mensaje = (campo) =>
    errores[campo] && (
      <span id={`${id}-${campo}`} className="inp_errorCampo">
        {errores[campo]}
      </span>
    );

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
          {tipo === 'entrada' ? 'Entrada de efectivo' : 'Salida de efectivo'}
        </h2>
        <div className="dlg_cuerpo ope_formulario">
          {error && (
            <p className="inp_error" role="alert">
              {error}
            </p>
          )}
          <label className="inp_campo">
            <span>Motivo</span>
            <input
              value={datos.concepto}
              onChange={(e) => setDatos((d) => ({ ...d, concepto: e.target.value }))}
              maxLength={120}
              list={`${id}-sugerencias`}
              autoFocus
              disabled={guardando}
              {...errorDe('concepto')}
            />
            <datalist id={`${id}-sugerencias`}>
              {(SUGERENCIAS[tipo] ?? []).map((s) => (
                <option key={s} value={s} />
              ))}
            </datalist>
            {mensaje('concepto')}
          </label>
          <label className="inp_campo">
            <span>Monto (L)</span>
            <input inputMode="decimal" value={datos.monto} onChange={(e) => setDatos((d) => ({ ...d, monto: e.target.value }))} disabled={guardando} autoComplete="off" {...errorDe('monto')} />
            {mensaje('monto')}
          </label>
          <p className="inp_ayuda">
            Se registra en el turno {turno.folio} de {turno.caja}. {tipo === 'salida' ? 'Guarda el comprobante si lo hay.' : ''}
          </p>
        </div>
        <div className="dlg_acciones">
          <button type="button" className="btn_secundario" onClick={alCerrar} disabled={guardando}>
            Cancelar
          </button>
          <button type="submit" className="btn_primario" disabled={guardando}>
            {guardando ? 'Guardando…' : 'Registrar'}
          </button>
        </div>
      </form>
    </dialog>
  );
}
