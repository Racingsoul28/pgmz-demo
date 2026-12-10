import { useEffect, useId, useState } from 'react';
import { useAuth } from '../auth/ctx_auth.jsx';
import { obtenerVenta } from '../api/api_ventas.js';
import { usePestana } from '../components/cmp_pestanas.jsx';
import Impresion from '../components/cmp_impresion.jsx';
import VentaDocumento, { ReciboDevolucion } from '../components/cmp_ventaDocumento.jsx';
import { formatoDinero, formatoFechaCorta, formatoFechaHora } from '../utl_formato.js';
import { emitir } from '../utl_eventos.js';
import { FORMATOS_IMPRESION, leerImpresion } from '../utl_impresion.js';
import { ESTADOS_VENTA, numeroVenta } from '../utl_ventas.js';
import AnularDialogo from './frm_ventasDetalleAnular.jsx';
import VentasDevolucion from './frm_ventasDetalleDevolucion.jsx';

// Una venta: el documento como se imprimió, sus pagos y abonos. Reimprimir (en el formato que se
// elija), anular la venta (ventas.anular: la mercadería regresa al inventario) o un abono
// (caja.supervisar). Una venta con abonos vigentes no se anula: primero se anulan los abonos.
export default function VentasDetalle({ idVenta }) {
  const { usuario, tienePermiso } = useAuth();
  const pestana = usePestana();
  const id = useId();
  const [venta, setVenta] = useState(null);
  const [error, setError] = useState('');
  const [aviso, setAviso] = useState('');
  const [formato, setFormato] = useState(() => leerImpresion().formato);
  const [imprimiendo, setImprimiendo] = useState(false);
  const [imprimiendoDevolucion, setImprimiendoDevolucion] = useState(null); // devolución / nota de crédito a reimprimir
  const [anulando, setAnulando] = useState(null); // { tipo: 'venta' } | { tipo: 'abono', abono }
  const [devolviendo, setDevolviendo] = useState(false);
  const [turnoAbierto, setTurnoAbierto] = useState(false);

  useEffect(() => {
    let vigente = true;
    obtenerVenta(idVenta)
      .then((r) => {
        if (!vigente) return;
        setVenta(r.venta);
        setTurnoAbierto(r.turnoAbierto);
      })
      .catch((e) => vigente && setError(e.message));
    return () => {
      vigente = false;
    };
  }, [idVenta]);

  useEffect(() => {
    if (venta) pestana?.ponerTitulo(numeroVenta(venta));
  }, [venta, pestana]);

  if (!venta) {
    return (
      <div className="pro_pantalla">
        {error ? (
          <p className="inp_error" role="alert">
            {error}
          </p>
        ) : (
          <p className="ope_cargando">Cargando la venta…</p>
        )}
      </div>
    );
  }

  const e = ESTADOS_VENTA[venta.estado] ?? ESTADOS_VENTA.en_proceso;
  const aqui = venta.idSucursal === usuario.sucursal.id;
  const abonosVigentes = venta.abonos.filter((a) => !a.anulado);
  const puedeAnular = tienePermiso('ventas.anular') && venta.estado !== 'anulada' && aqui && venta.devoluciones.length === 0 && !venta.fueraDePlazoAnular;
  const puedeDevolver = tienePermiso('ventas.devoluciones') && venta.estado !== 'anulada' && aqui && venta.listaLineas.some((l) => l.devuelto < l.cantidad);

  return (
    <div className="pro_pantalla">
      <header className="pro_cabecera">
        <div>
          <h1 className="gen_tituloPagina">
            {venta.documento} <span className="pro_mono">{numeroVenta(venta)}</span>
          </h1>
          <p className="gen_textoSecundario pro_resumen">
            <span className={`eti_estado ${e.clase}`}>{e.texto}</span> {formatoFechaHora(venta.fecha)} · {venta.usuario} · {venta.caja} ({venta.turno})
          </p>
        </div>
        <div className="ope_cabeceraAcciones">
          <label className="inp_campo ope_filtroCorto">
            <span className="gen_soloLectores">Formato</span>
            <select value={formato} onChange={(x) => setFormato(x.target.value)}>
              {Object.entries(FORMATOS_IMPRESION).map(([clave, f]) => (
                <option key={clave} value={clave}>
                  {f.nombre}
                </option>
              ))}
            </select>
          </label>
          <button type="button" className="btn_secundario" onClick={() => setImprimiendo(true)} disabled={imprimiendo}>
            {imprimiendo ? 'Imprimiendo…' : 'Reimprimir'}
          </button>
          {puedeDevolver && (
            <button type="button" className="btn_secundario" onClick={() => setDevolviendo(true)}>
              Devolución
            </button>
          )}
          {puedeAnular && (
            <button type="button" className="btn_peligro" onClick={() => setAnulando({ tipo: 'venta' })}>
              Anular venta
            </button>
          )}
        </div>
      </header>

      {aviso && (
        <p className="gen_aviso" role="status">
          {aviso}
        </p>
      )}
      {error && (
        <p className="inp_error" role="alert">
          {error}
        </p>
      )}
      {venta.estado === 'anulada' && (
        <p className="gen_aviso">
          Anulada por {venta.anuladaPor} el {formatoFechaHora(venta.anuladaEn)}: {venta.motivoAnulacion}
        </p>
      )}

      <div className="ope_ficha">
        <section className="lay_tarjeta ope_papelContenedor" aria-label="Documento">
          <div className="ope_papel">
            <VentaDocumento venta={venta} formato="carta" />
          </div>
        </section>

        <aside className="ope_lateral">
          <section className="lay_tarjeta" aria-labelledby={`${id}-cobro`}>
            <h2 id={`${id}-cobro`} className="ope_tituloTarjeta">
              Cobro
            </h2>
            <dl className="ope_cifras">
              <div>
                <dt>Total</dt>
                <dd className="ope_cifraGrande">{formatoDinero(venta.total)}</dd>
              </div>
              <div>
                <dt>Saldo</dt>
                <dd className={`ope_cifraGrande ${venta.saldo > 0 ? 'ope_textoAlerta' : ''}`}>{formatoDinero(venta.saldo)}</dd>
              </div>
              {venta.fechaVencimiento && (
                <div>
                  <dt>Vence</dt>
                  <dd className={venta.saldo > 0 && venta.diasParaVencer < 0 ? 'ope_textoPeligro' : ''}>{formatoFechaCorta(venta.fechaVencimiento)}</dd>
                </div>
              )}
            </dl>
            <ul className="ope_listaSimple">
              {venta.pagos.map((p) => (
                <li key={p.id}>
                  <span>
                    {p.formaPago}
                    {p.referencia && <span className="pro_detalle">Ref. {p.referencia}</span>}
                    {p.cambio > 0 && <span className="pro_detalle">Recibido {formatoDinero(p.montoRecibido)} · cambio {formatoDinero(p.cambio)}</span>}
                  </span>
                  <span className="ope_cifra">{formatoDinero(p.montoAplicado)}</span>
                </li>
              ))}
            </ul>
          </section>

          {venta.abonos.length > 0 && (
            <section className="lay_tarjeta" aria-labelledby={`${id}-abonos`}>
              <h2 id={`${id}-abonos`} className="ope_tituloTarjeta">
                Abonos
              </h2>
              <ul className="ope_listaSimple">
                {venta.abonos.map((a) => (
                  <li key={a.id} className={a.anulado ? 'ope_tachado' : undefined}>
                    <span>
                      {formatoFechaHora(a.fecha)} · {a.formaPago}
                      <span className="pro_detalle">
                        {a.usuario}
                        {a.referencia && ` · Ref. ${a.referencia}`}
                        {a.anulado && ` · anulado por ${a.anuladoPor}: ${a.motivoAnulacion}`}
                      </span>
                    </span>
                    <span className="ope_cifraAccion">
                      <span className="ope_cifra">{formatoDinero(a.monto)}</span>
                      {!a.anulado && tienePermiso('caja.supervisar') && aqui && (
                        <button type="button" className="btn_secundario pro_boton" onClick={() => setAnulando({ tipo: 'abono', abono: a })}>
                          Anular
                        </button>
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {venta.devoluciones.length > 0 && (
            <section className="lay_tarjeta" aria-labelledby={`${id}-devoluciones`}>
              <h2 id={`${id}-devoluciones`} className="ope_tituloTarjeta">
                Devoluciones
              </h2>
              <ul className="ope_listaSimple">
                {venta.devoluciones.map((d) => (
                  <li key={d.id}>
                    <span>
                      <span>
                        {d.numeroDocumento ? (
                          <>
                            Nota de crédito <span className="pro_mono">{d.numeroDocumento}</span>
                          </>
                        ) : (
                          <span className="pro_mono">{d.folio}</span>
                        )}{' '}
                        · {formatoFechaHora(d.fecha)}
                      </span>
                      <span className="pro_detalle">
                        {d.lineas.map((l) => `${l.cantidad} ${l.unidad} ${l.nombre}`).join(', ')}
                      </span>
                      <span className="pro_detalle">
                        {d.formaReembolso === 'efectivo' ? `Efectivo${d.turno ? ` (${d.turno})` : ''}` : 'Abono al crédito'} · {d.regresaInventario ? 'regresó al inventario' : 'no regresó al inventario'} · {d.usuario}: {d.motivo}
                      </span>
                    </span>
                    <span className="ope_cifra">
                      {formatoDinero(d.total)}
                      <button
                        type="button"
                        className="btn_enlace ope_reimprimir"
                        onClick={() => setImprimiendoDevolucion(d)}
                        disabled={Boolean(imprimiendoDevolucion)}
                        aria-label={`Reimprimir ${d.numeroDocumento ? `la nota de crédito ${d.numeroDocumento}` : `la devolución ${d.folio}`}`}
                      >
                        Reimprimir
                      </button>
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {puedeAnular && abonosVigentes.length > 0 && <p className="inp_ayuda">Para anular la venta primero anula sus abonos.</p>}
          {tienePermiso('ventas.anular') && venta.estado !== 'anulada' && venta.devoluciones.length > 0 && <p className="inp_ayuda">Una venta con devoluciones ya no se anula.</p>}
          {tienePermiso('ventas.anular') && venta.devoluciones.length === 0 && venta.fueraDePlazoAnular && (
            <p className="inp_ayuda">El plazo para anular esta factura ya pasó: corrígela con una devolución.</p>
          )}
        </aside>
      </div>

      <AnularDialogo
        estado={anulando}
        venta={venta}
        alGuardar={(v, texto) => {
          setVenta((x) => ({ ...x, ...v }));
          setAnulando(null);
          setAviso(texto);
          setError('');
          emitir('ventaCambiada', v);
          emitir('turnoCambiado', v);
        }}
        alCerrar={() => setAnulando(null)}
      />

      {puedeDevolver && (
        <VentasDevolucion
          abierto={devolviendo}
          venta={venta}
          hayTurno={turnoAbierto}
          alGuardar={(v) => {
            setVenta(v);
            setAviso('');
            emitir('ventaCambiada', v);
            emitir('turnoCambiado', v);
            emitir('inventarioCambiado');
          }}
          alCerrar={() => setDevolviendo(false)}
        />
      )}

      {imprimiendo && (
        <Impresion pagina={formato} alTerminar={() => setImprimiendo(false)}>
          <VentaDocumento venta={venta} formato={formato} copia="COPIA" />
        </Impresion>
      )}
      {imprimiendoDevolucion && (
        <Impresion pagina={formato} alTerminar={() => setImprimiendoDevolucion(null)}>
          <ReciboDevolucion devolucion={imprimiendoDevolucion} venta={venta} formato={formato} copia="COPIA" />
        </Impresion>
      )}
    </div>
  );
}
