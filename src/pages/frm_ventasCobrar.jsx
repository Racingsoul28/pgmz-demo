import { useEffect, useId, useRef, useState } from 'react';
import { crearVenta } from '../api/api_ventas.js';
import Impresion from '../components/cmp_impresion.jsx';
import VentaDocumento from '../components/cmp_ventaDocumento.jsx';
import { formatoDinero } from '../utl_formato.js';
import { leerImpresion } from '../utl_impresion.js';
import { leerNumero } from '../utl_inventario.js';
import { redondear } from '../utl_ventas.js';

// Ventana de cobro. Efectivo (con el vuelto calculado), tarjeta o transferencia (con referencia),
// o una mezcla; lo que falte puede quedar al crédito si el cliente tiene crédito y el usuario
// permiso (ventas.credito). Al confirmar se manda la venta completa; después muestra el cambio y
// permite imprimir (o imprime solo, según la preferencia de este equipo).
//   armarVenta() → datos de la venta sin los pagos;  alVender(venta) al confirmarse
const BILLETES = [20, 50, 100, 200, 500, 1000];
const PAGO_VACIO = { idFormaPago: '', monto: '', referencia: '' };

export default function VentasCobrar({ abierto, total, cliente, formasPago, puedeCredito, armarVenta, alVender, alCerrar }) {
  const ref = useRef(null);
  const efectivoRef = useRef(null);
  const id = useId();
  const [efectivo, setEfectivo] = useState('');
  const [otros, setOtros] = useState([]);
  const [credito, setCredito] = useState(false);
  const [error, setError] = useState('');
  const [guardando, setGuardando] = useState(false);
  const [venta, setVenta] = useState(null);
  const [imprimiendo, setImprimiendo] = useState(false);

  useEffect(() => {
    const dialogo = ref.current;
    if (abierto && !dialogo.open) {
      setEfectivo('');
      setOtros([]);
      setCredito(false);
      setError('');
      setVenta(null);
      dialogo.showModal();
    }
    if (!abierto && dialogo.open) dialogo.close();
  }, [abierto]);

  const formaEfectivo = formasPago.find((f) => f.esEfectivo);
  const formasOtras = formasPago.filter((f) => !f.esEfectivo && !f.esCredito);
  const montoOtros = redondear(otros.reduce((s, p) => s + (leerNumero(p.monto) || 0), 0));
  const recibido = leerNumero(efectivo) || 0;
  const porCobrarEfectivo = Math.max(0, redondear(total - montoOtros));
  const cambio = Math.max(0, redondear(recibido - porCobrarEfectivo));
  const falta = Math.max(0, redondear(porCobrarEfectivo - recibido));
  const creditoDisponible = cliente?.permiteCredito ? Math.max(0, redondear(cliente.limiteCredito - cliente.deuda)) : 0;
  const puedeFiar = puedeCredito && cliente?.permiteCredito;
  const sugerencias = [...new Set([porCobrarEfectivo, ...BILLETES.filter((b) => b > porCobrarEfectivo).slice(0, 3)])].filter((n) => n > 0);

  function problemas() {
    if (Number.isNaN(leerNumero(efectivo)) || recibido < 0) return 'Revisa el efectivo recibido.';
    for (const p of otros) {
      const forma = formasOtras.find((f) => String(f.id) === p.idFormaPago);
      const monto = leerNumero(p.monto);
      if (!forma) return 'Elige la forma de cada pago.';
      if (!monto || monto <= 0) return `Indica el monto pagado con ${forma.nombre.toLowerCase()}.`;
      if (forma.requiereReferencia && !p.referencia.trim()) return `Indica la referencia del pago con ${forma.nombre.toLowerCase()}.`;
    }
    if (montoOtros > total + 0.001) return 'Los pagos con tarjeta o transferencia pasan del total.';
    if (falta > 0 && !credito) return `Falta cobrar ${formatoDinero(falta)}.`;
    return '';
  }

  async function confirmar(e) {
    e.preventDefault();
    const p = problemas();
    if (p) {
      setError(p);
      return;
    }
    setGuardando(true);
    setError('');
    const pagos = [
      ...(recibido > 0 && formaEfectivo ? [{ idFormaPago: formaEfectivo.id, monto: recibido }] : []),
      ...otros.map((o) => ({ idFormaPago: Number(o.idFormaPago), monto: leerNumero(o.monto), referencia: o.referencia.trim() })),
    ];
    try {
      const r = await crearVenta({ ...armarVenta(), pagos, credito: falta > 0 && credito });
      setVenta(r.venta);
      alVender(r.venta);
      if (leerImpresion().imprimirAlCobrar) setImprimiendo(true);
    } catch (err) {
      const campos = err.detalles?.campos;
      setError(campos ? Object.values(campos).join(' ') : err.message);
    } finally {
      setGuardando(false);
    }
  }

  const cambioFinal = venta ? (venta.pagos ?? []).reduce((s, p) => s + (p.cambio ?? 0), 0) : 0;
  const formato = leerImpresion().formato;

  return (
    <dialog
      ref={ref}
      className="dlg_dialogo dlg_formulario ope_cobro"
      aria-labelledby={`${id}-titulo`}
      onCancel={(e) => {
        e.preventDefault();
        if (!guardando) alCerrar();
      }}
    >
      {!venta ? (
        <form onSubmit={confirmar} noValidate>
          <h2 id={`${id}-titulo`} className="dlg_titulo">
            Cobrar {formatoDinero(total)}
          </h2>
          <div className="dlg_cuerpo ope_formulario">
            {error && (
              <p className="inp_error" role="alert">
                {error}
              </p>
            )}
            {formaEfectivo && (
              <>
                <label className="inp_campo">
                  <span>Efectivo recibido (L)</span>
                  <input ref={efectivoRef} className="ope_campoGrande" inputMode="decimal" value={efectivo} onChange={(e) => setEfectivo(e.target.value)} autoFocus autoComplete="off" disabled={guardando} placeholder="0.00" />
                </label>
                <div className="ope_sugerencias" role="group" aria-label="Montos rápidos">
                  {sugerencias.map((n, i) => (
                    <button
                      key={n}
                      type="button"
                      className="btn_secundario pro_boton"
                      onClick={() => {
                        setEfectivo(String(n));
                        efectivoRef.current?.focus();
                      }}
                      disabled={guardando}
                    >
                      {i === 0 ? `Exacto ${formatoDinero(n)}` : formatoDinero(n)}
                    </button>
                  ))}
                </div>
              </>
            )}

            {otros.map((p, i) => {
              const forma = formasOtras.find((f) => String(f.id) === p.idFormaPago);
              const cambiar = (c) => setOtros((o) => o.map((x, j) => (j === i ? { ...x, ...c } : x)));
              return (
                <div key={i} className="ope_pagoOtro">
                  <label className="inp_campo">
                    <span>Forma</span>
                    <select value={p.idFormaPago} onChange={(e) => cambiar({ idFormaPago: e.target.value })} disabled={guardando}>
                      <option value="">Elige…</option>
                      {formasOtras.map((f) => (
                        <option key={f.id} value={f.id}>
                          {f.nombre}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="inp_campo">
                    <span>Monto (L)</span>
                    <input inputMode="decimal" value={p.monto} onChange={(e) => cambiar({ monto: e.target.value })} disabled={guardando} autoComplete="off" />
                  </label>
                  {forma?.requiereReferencia && (
                    <label className="inp_campo">
                      <span>Referencia</span>
                      <input value={p.referencia} onChange={(e) => cambiar({ referencia: e.target.value })} maxLength={60} disabled={guardando} placeholder="Autorización o nº" />
                    </label>
                  )}
                  <button type="button" className="btn_secundario pro_boton" onClick={() => setOtros((o) => o.filter((_, j) => j !== i))} disabled={guardando} aria-label="Quitar este pago">
                    Quitar
                  </button>
                </div>
              );
            })}
            {formasOtras.length > 0 && otros.length < 3 && (
              <button
                type="button"
                className="btn_secundario ope_agregarPago"
                onClick={() => setOtros((o) => [...o, { ...PAGO_VACIO, idFormaPago: String(formasOtras[0].id), monto: String(porCobrarEfectivo > recibido ? redondear(porCobrarEfectivo - recibido) : '') }])}
                disabled={guardando}
              >
                + Tarjeta o transferencia
              </button>
            )}

            <dl className="ope_totales ope_cobroTotales">
              <div>
                <dt>Total</dt>
                <dd>{formatoDinero(total)}</dd>
              </div>
              {montoOtros > 0 && (
                <div>
                  <dt>Tarjeta / transferencia</dt>
                  <dd>{formatoDinero(montoOtros)}</dd>
                </div>
              )}
              {falta > 0 ? (
                <div className="ope_textoAlerta ope_ventaTotal">
                  <dt>Falta</dt>
                  <dd>{formatoDinero(falta)}</dd>
                </div>
              ) : (
                <div className="ope_ventaTotal ope_textoOk">
                  <dt>Cambio</dt>
                  <dd>{formatoDinero(cambio)}</dd>
                </div>
              )}
            </dl>

            {falta > 0 && puedeFiar && (
              <label className="pro_casilla">
                <input type="checkbox" checked={credito} onChange={(e) => setCredito(e.target.checked)} disabled={guardando} />
                <span>
                  Dejar {formatoDinero(falta)} al crédito de {cliente.nombre}
                  <span className={`inp_ayuda ${falta > creditoDisponible ? 'ope_textoPeligro' : ''}`}>
                    {' '}
                    (disponible {formatoDinero(creditoDisponible)}
                    {cliente.diasCredito ? `, ${cliente.diasCredito} días` : ''})
                  </span>
                </span>
              </label>
            )}
            {falta > 0 && !puedeFiar && cliente && <p className="inp_ayuda">{!cliente.permiteCredito ? `${cliente.nombre} no tiene crédito: cobra el total.` : 'No tienes permiso para vender al crédito.'}</p>}
          </div>
          <div className="dlg_acciones">
            <button type="button" className="btn_secundario" onClick={alCerrar} disabled={guardando}>
              Volver
            </button>
            <button type="submit" className="btn_primario" disabled={guardando}>
              {guardando ? 'Registrando…' : falta > 0 && credito ? 'Confirmar al crédito' : 'Confirmar venta'}
            </button>
          </div>
        </form>
      ) : (
        <div>
          <h2 id={`${id}-titulo`} className="dlg_titulo">
            Venta registrada
          </h2>
          <div className="dlg_cuerpo ope_cobroListo">
            <p className="ope_cobroCambio">
              <span className="ope_datoTitulo">Cambio</span>
              <span className="ope_cobroCambioValor">{formatoDinero(cambioFinal)}</span>
            </p>
            <p>
              {venta.documento} <span className="pro_mono">{venta.numeroDocumento}</span> · {formatoDinero(venta.total)}
            </p>
            {venta.saldo > 0 && <p className="ope_textoAlerta">Quedan {formatoDinero(venta.saldo)} al crédito de {venta.cliente}.</p>}
          </div>
          <div className="dlg_acciones">
            <button type="button" className="btn_secundario" onClick={() => setImprimiendo(true)} disabled={imprimiendo}>
              {imprimiendo ? 'Imprimiendo…' : 'Imprimir'}
            </button>
            <button type="button" className="btn_primario" onClick={alCerrar} autoFocus>
              Nueva venta
            </button>
          </div>
        </div>
      )}
      {imprimiendo && venta && (
        <Impresion pagina={formato} alTerminar={() => setImprimiendo(false)}>
          <VentaDocumento venta={venta} formato={formato} copia="ORIGINAL: CLIENTE" />
        </Impresion>
      )}
    </dialog>
  );
}
