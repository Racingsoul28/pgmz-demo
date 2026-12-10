import { useEffect, useId, useRef, useState } from 'react';
import { pagarCompra } from '../api/api_compras.js';
import { importe } from '../utl_compras.js';
import { leerNumero } from '../utl_inventario.js';

// Ventana «Registrar pago» de una compra al crédito. Se paga en la moneda de la compra o en
// lempiras (si la compra es en otra moneda, a la tasa de la compra). Propone el saldo completo.
//   formasPago → [{ id, nombre, esEfectivo, requiereReferencia }];  monedas → [{ id, codigo, simbolo, principal }]
//   alGuardar(compra)
export default function CompraPago({ abierto, compra, formasPago, monedas, alGuardar, alCerrar }) {
  const ref = useRef(null);
  const id = useId();
  const [datos, setDatos] = useState({ idFormaPago: '', idMoneda: '', monto: '', referencia: '', desdeCaja: false });
  const [errores, setErrores] = useState({});
  const [error, setError] = useState('');
  const [guardando, setGuardando] = useState(false);

  useEffect(() => {
    const dialogo = ref.current;
    if (abierto && !dialogo.open) {
      setDatos({ idFormaPago: String(formasPago[0]?.id ?? ''), idMoneda: String(compra.idMoneda), monto: compra.saldo.toFixed(2), referencia: '', desdeCaja: false });
      setErrores({});
      setError('');
      dialogo.showModal();
    }
    if (!abierto && dialogo.open) dialogo.close();
  }, [abierto, compra, formasPago]);

  const forma = formasPago.find((f) => String(f.id) === datos.idFormaPago);
  const opcionesMoneda = monedas.filter((m) => m.principal || m.id === compra.idMoneda);
  const enLempiras = !compra.monedaPrincipal && opcionesMoneda.find((m) => String(m.id) === datos.idMoneda)?.principal;
  const monto = leerNumero(datos.monto);
  const monedaPago = opcionesMoneda.find((m) => String(m.id) === datos.idMoneda);
  // El efectivo en lempiras puede salir de la caja (turno abierto del usuario)
  const puedeSalirDeCaja = Boolean(forma?.esEfectivo && monedaPago?.principal);
  // Lo que baja del saldo, en la moneda de la compra
  const abono = monto > 0 ? (enLempiras ? Math.round((monto / compra.tasaCambio) * 100) / 100 : monto) : 0;
  const maximo = enLempiras ? Math.round(compra.saldo * compra.tasaCambio * 100) / 100 : compra.saldo;
  const cambiar = (campo) => (e) => {
    setDatos((d) => ({ ...d, [campo]: e.target.value }));
    setErrores((x) => ({ ...x, [campo]: '' }));
  };

  async function guardar(e) {
    e.preventDefault();
    const x = {};
    if (!forma) x.idFormaPago = 'Elige cómo se paga.';
    if (monto === null || Number.isNaN(monto) || monto <= 0) x.monto = 'Indica el monto.';
    else if (Math.abs(Math.round(monto * 100) - monto * 100) > 1e-6) x.monto = 'Hasta 2 decimales.';
    else if (abono > compra.saldo + 0.001) x.monto = `No puede pasar del saldo (${enLempiras ? `L ${maximo.toFixed(2)}` : importe(compra.saldo, compra)}).`;
    if (forma?.requiereReferencia && !datos.referencia.trim()) x.referencia = `Indica la referencia de la ${forma.nombre.toLowerCase()}.`;
    setErrores(x);
    if (Object.keys(x).length) return;
    setGuardando(true);
    setError('');
    try {
      const { compra: c } = await pagarCompra(compra.id, { idFormaPago: Number(datos.idFormaPago), idMoneda: Number(datos.idMoneda), monto, referencia: datos.referencia.trim(), desdeCaja: puedeSalirDeCaja && datos.desdeCaja });
      alGuardar(c);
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
          Registrar pago a {compra.proveedor}
        </h2>
        <div className="dlg_cuerpo ope_formulario">
          {error && (
            <p className="inp_error" role="alert">
              {error}
            </p>
          )}
          <p>
            Compra {compra.folio}
            {compra.numeroFactura && ` · factura ${compra.numeroFactura}`} · saldo <strong>{importe(compra.saldo, compra)}</strong>
          </p>
          <label className="inp_campo">
            <span>Forma de pago</span>
            <select value={datos.idFormaPago} onChange={cambiar('idFormaPago')} disabled={guardando} {...errorDe('idFormaPago')}>
              {formasPago.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.nombre}
                </option>
              ))}
            </select>
            {mensaje('idFormaPago')}
          </label>
          <div className="ope_configCampos">
            {opcionesMoneda.length > 1 && (
              <label className="inp_campo">
                <span>Moneda</span>
                <select value={datos.idMoneda} onChange={cambiar('idMoneda')} disabled={guardando} {...errorDe('idMoneda')}>
                  {opcionesMoneda.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.codigo}
                    </option>
                  ))}
                </select>
                {mensaje('idMoneda')}
              </label>
            )}
            <label className="inp_campo">
              <span>Monto</span>
              <input inputMode="decimal" value={datos.monto} onChange={cambiar('monto')} disabled={guardando} autoComplete="off" {...errorDe('monto')} />
              {mensaje('monto') || (enLempiras && abono > 0 && <span className="inp_ayuda">= {importe(abono, compra)} a {compra.tasaCambio}</span>)}
            </label>
          </div>
          <label className="inp_campo">
            <span>Referencia {!forma?.requiereReferencia && <span className="pro_opcional">(opcional)</span>}</span>
            <input value={datos.referencia} onChange={cambiar('referencia')} maxLength={60} disabled={guardando} placeholder="Nº de transferencia, cheque o recibo" {...errorDe('referencia')} />
            {mensaje('referencia')}
          </label>
          {puedeSalirDeCaja && (
            <label className="pro_casilla">
              <input type="checkbox" checked={datos.desdeCaja} onChange={(e) => setDatos((d) => ({ ...d, desdeCaja: e.target.checked }))} disabled={guardando} />
              <span>Sale de la caja (se descuenta del efectivo de tu turno abierto)</span>
            </label>
          )}
          {abono > 0 && abono < compra.saldo && <p className="inp_ayuda">Queda un saldo de {importe(Math.round((compra.saldo - abono) * 100) / 100, compra)}.</p>}
        </div>
        <div className="dlg_acciones">
          <button type="button" className="btn_secundario" onClick={alCerrar} disabled={guardando}>
            Cancelar
          </button>
          <button type="submit" className="btn_primario" disabled={guardando}>
            {guardando ? 'Guardando…' : 'Registrar pago'}
          </button>
        </div>
      </form>
    </dialog>
  );
}
