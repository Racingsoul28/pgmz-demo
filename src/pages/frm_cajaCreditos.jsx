import { useEffect, useId, useRef, useState } from 'react';
import { creditosDeCliente, registrarAbono } from '../api/api_caja.js';
import Impresion from '../components/cmp_impresion.jsx';
import { ReciboAbono } from '../components/cmp_ventaDocumento.jsx';
import { formatoDinero, formatoFechaCorta, formatoFechaHora } from '../utl_formato.js';
import { leerImpresion } from '../utl_impresion.js';
import { leerNumero } from '../utl_inventario.js';
import VentasCliente from './frm_ventasCliente.jsx';

// Cobro de créditos (caja.abonos): se elige el cliente, la venta pendiente y cuánto abona.
// El efectivo exige el turno abierto (entra en su cierre); tarjeta o transferencia, con referencia.
// Al terminar muestra el recibo para imprimir.
//   formasPago: las de la venta (sin la de crédito);  alGuardar(venta) después de cada abono
export default function CajaCreditos({ abierto, formasPago, hayTurno, alGuardar, alCerrar }) {
  const ref = useRef(null);
  const id = useId();
  const [eligiendo, setEligiendo] = useState(false);
  const [datos, setDatos] = useState(null); // { cliente, ventas }
  const [idVenta, setIdVenta] = useState('');
  const [pago, setPago] = useState({ idFormaPago: '', monto: '', referencia: '' });
  const [errores, setErrores] = useState({});
  const [error, setError] = useState('');
  const [guardando, setGuardando] = useState(false);
  const [recibo, setRecibo] = useState(null); // { recibo, venta }
  const [imprimiendo, setImprimiendo] = useState(false);

  const formas = formasPago.filter((f) => !f.esCredito && (hayTurno || !f.esEfectivo));

  useEffect(() => {
    const dialogo = ref.current;
    if (abierto && !dialogo.open) {
      setDatos(null);
      setRecibo(null);
      setError('');
      dialogo.showModal();
      setEligiendo(true);
    }
    if (!abierto && dialogo.open) dialogo.close();
  }, [abierto]);

  async function cargarCliente(idCliente, idVentaElegida = '') {
    try {
      const r = await creditosDeCliente(idCliente);
      setDatos(r);
      const primera = r.ventas.find((v) => String(v.id) === idVentaElegida) ?? r.ventas[0];
      setIdVenta(primera ? String(primera.id) : '');
      setPago({ idFormaPago: formas[0] ? String(formas[0].id) : '', monto: primera ? String(primera.saldo) : '', referencia: '' });
      setErrores({});
      setError('');
    } catch (e) {
      setError(e.message);
    }
  }

  const venta = datos?.ventas.find((v) => String(v.id) === idVenta);
  const forma = formas.find((f) => String(f.id) === pago.idFormaPago);

  async function guardar(e) {
    e.preventDefault();
    const monto = leerNumero(pago.monto);
    const x = {};
    if (!venta) x.idVenta = 'Elige la venta.';
    if (!forma) x.idFormaPago = 'Elige cómo paga.';
    else if (forma.requiereReferencia && !pago.referencia.trim()) x.referencia = 'Indica la referencia.';
    if (!monto || Number.isNaN(monto) || monto <= 0) x.monto = 'Indica el monto.';
    else if (venta && monto > venta.saldo + 0.001) x.monto = `No puede pasar del saldo (${formatoDinero(venta.saldo)}).`;
    setErrores(x);
    if (Object.keys(x).length) return;
    setGuardando(true);
    try {
      const r = await registrarAbono({ idVenta: venta.id, idFormaPago: forma.id, monto, referencia: pago.referencia.trim() });
      setRecibo(r);
      alGuardar(r.venta);
      if (leerImpresion().imprimirAlCobrar) setImprimiendo(true);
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
  const formato = leerImpresion().formato;

  return (
    <>
      <dialog
        ref={ref}
        className="dlg_dialogo dlg_formulario ope_cobro"
        aria-labelledby={`${id}-titulo`}
        onCancel={(e) => {
          e.preventDefault();
          if (!guardando) alCerrar();
        }}
      >
        {recibo ? (
          <div>
            <h2 id={`${id}-titulo`} className="dlg_titulo">
              Abono registrado
            </h2>
            <div className="dlg_cuerpo ope_cobroListo">
              <p className="ope_cobroCambio">
                <span className="ope_datoTitulo">Abonó</span>
                <span className="ope_cobroCambioValor">{formatoDinero(recibo.recibo.monto)}</span>
              </p>
              <p>
                {recibo.venta.cliente} · <span className="pro_mono">{recibo.venta.numeroDocumento}</span>
              </p>
              <p className={recibo.venta.saldo > 0 ? 'ope_textoAlerta' : 'ope_textoOk'}>{recibo.venta.saldo > 0 ? `Saldo pendiente ${formatoDinero(recibo.venta.saldo)}` : 'La venta quedó pagada.'}</p>
            </div>
            <div className="dlg_acciones">
              <button type="button" className="btn_secundario" onClick={() => setImprimiendo(true)} disabled={imprimiendo}>
                {imprimiendo ? 'Imprimiendo…' : 'Imprimir recibo'}
              </button>
              <button
                type="button"
                className="btn_secundario"
                onClick={() => {
                  setRecibo(null);
                  cargarCliente(datos.cliente.id);
                }}
              >
                Otro abono
              </button>
              <button type="button" className="btn_primario" onClick={alCerrar} autoFocus>
                Terminar
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={guardar} noValidate>
            <h2 id={`${id}-titulo`} className="dlg_titulo">
              Cobrar crédito
            </h2>
            <div className="dlg_cuerpo ope_formulario">
              {error && (
                <p className="inp_error" role="alert">
                  {error}
                </p>
              )}
              <div className="ope_ventaCliente">
                <span>
                  <span className="ope_datoTitulo">Cliente</span>
                  <span className="pro_nombre">{datos?.cliente.nombre ?? 'Sin elegir'}</span>
                  {datos && <span className={`pro_detalle ${datos.cliente.vencidas ? 'ope_textoPeligro' : ''}`}>Debe {formatoDinero(datos.cliente.deuda)}{datos.cliente.vencidas ? ` · ${datos.cliente.vencidas} vencidas` : ''}</span>}
                </span>
                <button type="button" className="btn_secundario pro_boton" onClick={() => setEligiendo(true)} disabled={guardando}>
                  {datos ? 'Cambiar' : 'Elegir'}
                </button>
              </div>

              {datos &&
                (datos.ventas.length === 0 ? (
                  <p className="inp_ayuda">{datos.cliente.nombre} no tiene ventas con saldo.</p>
                ) : (
                  <>
                    <fieldset className="ope_opciones">
                      <legend>Venta</legend>
                      {datos.ventas.map((v) => (
                        <label key={v.id} className="ope_opcion">
                          <input
                            type="radio"
                            name={`${id}-venta`}
                            checked={idVenta === String(v.id)}
                            onChange={() => {
                              setIdVenta(String(v.id));
                              setPago((p) => ({ ...p, monto: String(v.saldo) }));
                            }}
                            disabled={guardando}
                          />
                          <span>
                            <span className="ope_opcionNombre">
                              <span className="pro_mono">{v.numeroDocumento}</span> · saldo {formatoDinero(v.saldo)}
                            </span>
                            <span className={`inp_ayuda ${v.diasParaVencer < 0 ? 'ope_textoPeligro' : ''}`}>
                              {formatoFechaHora(v.fecha)} · total {formatoDinero(v.total)}
                              {v.fechaVencimiento && ` · ${v.diasParaVencer < 0 ? 'venció' : 'vence'} el ${formatoFechaCorta(v.fechaVencimiento)}`}
                            </span>
                          </span>
                        </label>
                      ))}
                    </fieldset>
                    {mensaje('idVenta')}
                    <div className="ope_configCampos">
                      <label className="inp_campo">
                        <span>Forma de pago</span>
                        <select value={pago.idFormaPago} onChange={(e) => setPago((p) => ({ ...p, idFormaPago: e.target.value }))} disabled={guardando} {...errorDe('idFormaPago')}>
                          {formas.map((f) => (
                            <option key={f.id} value={f.id}>
                              {f.nombre}
                            </option>
                          ))}
                        </select>
                        {mensaje('idFormaPago')}
                      </label>
                      <label className="inp_campo">
                        <span>Monto (L)</span>
                        <input inputMode="decimal" value={pago.monto} onChange={(e) => setPago((p) => ({ ...p, monto: e.target.value }))} disabled={guardando} autoComplete="off" {...errorDe('monto')} />
                        {mensaje('monto')}
                      </label>
                      {forma?.requiereReferencia && (
                        <label className="inp_campo">
                          <span>Referencia</span>
                          <input value={pago.referencia} onChange={(e) => setPago((p) => ({ ...p, referencia: e.target.value }))} maxLength={60} disabled={guardando} {...errorDe('referencia')} />
                          {mensaje('referencia')}
                        </label>
                      )}
                    </div>
                    {!hayTurno && <p className="inp_ayuda">Sin turno abierto solo se cobra con tarjeta o transferencia.</p>}
                  </>
                ))}
            </div>
            <div className="dlg_acciones">
              <button type="button" className="btn_secundario" onClick={alCerrar} disabled={guardando}>
                Cancelar
              </button>
              <button type="submit" className="btn_primario" disabled={guardando || !venta}>
                {guardando ? 'Registrando…' : 'Registrar abono'}
              </button>
            </div>
          </form>
        )}
        {imprimiendo && recibo && (
          <Impresion pagina={formato} alTerminar={() => setImprimiendo(false)}>
            <ReciboAbono recibo={recibo.recibo} venta={recibo.venta} formato={formato} />
          </Impresion>
        )}
      </dialog>
      <VentasCliente
        abierto={abierto && eligiendo}
        conDeuda
        titulo="Cliente que abona"
        alElegir={(c) => {
          setEligiendo(false);
          cargarCliente(c.id);
        }}
        alCerrar={() => {
          setEligiendo(false);
          if (!datos) alCerrar();
        }}
      />
    </>
  );
}
