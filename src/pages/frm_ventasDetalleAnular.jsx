import { useEffect, useId, useState } from 'react';
import { anularVenta } from '../api/api_ventas.js';
import { anularAbono } from '../api/api_caja.js';
import { formatoDinero } from '../utl_formato.js';
import { numeroVenta } from '../utl_ventas.js';

// Pide el motivo y anula la venta o el abono.
export default function AnularDialogo({ estado, venta, alGuardar, alCerrar }) {
  const id = useId();
  const [motivo, setMotivo] = useState('');
  const [error, setError] = useState('');
  const [guardando, setGuardando] = useState(false);
  const [abierto, setAbierto] = useState(null);
  const [dialogo, setDialogo] = useState(null);

  if (estado !== abierto) {
    setAbierto(estado);
    setMotivo('');
    setError('');
  }
  useEffect(() => {
    if (!dialogo) return;
    if (estado && !dialogo.open) dialogo.showModal();
    if (!estado && dialogo.open) dialogo.close();
  }, [estado, dialogo]);

  async function guardar(e) {
    e.preventDefault();
    if (!motivo.trim()) {
      setError('Indica el motivo.');
      return;
    }
    setGuardando(true);
    try {
      if (estado.tipo === 'venta') {
        const r = await anularVenta(venta.id, motivo.trim());
        alGuardar(r.venta, `Venta ${numeroVenta(venta)} anulada. La mercadería regresó al inventario.`);
      } else {
        const r = await anularAbono(estado.abono.id, motivo.trim());
        alGuardar(r.venta, `Abono de ${formatoDinero(estado.abono.monto)} anulado.`);
      }
    } catch (err) {
      setError(err.detalles?.campos?.motivo ?? err.message);
    } finally {
      setGuardando(false);
    }
  }

  const esVenta = estado?.tipo === 'venta';
  return (
    <dialog
      ref={setDialogo}
      className="dlg_dialogo dlg_formulario"
      aria-labelledby={`${id}-titulo`}
      onCancel={(e) => {
        e.preventDefault();
        if (!guardando) alCerrar();
      }}
    >
      <form onSubmit={guardar} noValidate>
        <h2 id={`${id}-titulo`} className="dlg_titulo">
          {esVenta ? `Anular ${numeroVenta(venta)}` : 'Anular abono'}
        </h2>
        <div className="dlg_cuerpo ope_formulario">
          <p>
            {esVenta
              ? `Se anula la venta de ${formatoDinero(venta.total)}; la mercadería regresa al inventario y el cobro sale del turno ${venta.turno}. ${venta.esFiscal ? 'El número de factura queda usado (anulado).' : ''}`
              : estado && `Se anula el abono de ${formatoDinero(estado.abono.monto)} y el saldo de la venta vuelve a subir.`}
          </p>
          {error && (
            <p className="inp_error" role="alert">
              {error}
            </p>
          )}
          <label className="inp_campo">
            <span>Motivo</span>
            <textarea value={motivo} onChange={(e) => setMotivo(e.target.value)} maxLength={500} rows={3} disabled={guardando} autoFocus />
          </label>
        </div>
        <div className="dlg_acciones">
          <button type="button" className="btn_secundario" onClick={alCerrar} disabled={guardando}>
            Cancelar
          </button>
          <button type="submit" className="btn_peligro" disabled={guardando}>
            {guardando ? 'Anulando…' : 'Anular'}
          </button>
        </div>
      </form>
    </dialog>
  );
}
