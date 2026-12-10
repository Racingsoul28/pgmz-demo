import { useEffect, useId, useRef, useState } from 'react';
import { devolverVenta } from '../api/api_ventas.js';
import Impresion from '../components/cmp_impresion.jsx';
import { ReciboDevolucion } from '../components/cmp_ventaDocumento.jsx';
import { formatoDinero } from '../utl_formato.js';
import { leerImpresion } from '../utl_impresion.js';
import { leerNumero } from '../utl_inventario.js';
import { nombreCompleto, textoCantidad } from '../utl_productos.js';
import { redondear } from '../utl_ventas.js';

// Devolución de un cliente (ventas.devoluciones): cuánto devuelve de cada producto, si la
// mercadería regresa al inventario y cómo se le devuelve (efectivo del turno o abono al crédito).
// Cada producto vale lo que se cobró por él en la venta. Al terminar permite imprimir el comprobante.
//   alGuardar(venta) después de aplicarla
export default function VentasDevolucion({ abierto, venta, hayTurno, alGuardar, alCerrar }) {
  const ref = useRef(null);
  const id = useId();
  const [cantidades, setCantidades] = useState({});
  const [forma, setForma] = useState('efectivo');
  const [regresa, setRegresa] = useState(true);
  const [motivo, setMotivo] = useState('');
  const [error, setError] = useState('');
  const [guardando, setGuardando] = useState(false);
  const [hecha, setHecha] = useState(null); // { devolucion, venta }
  const [imprimiendo, setImprimiendo] = useState(false);

  useEffect(() => {
    const dialogo = ref.current;
    if (abierto && !dialogo.open) {
      setCantidades({});
      setForma(venta.estado === 'pendiente' ? 'abono_credito' : 'efectivo');
      setRegresa(true);
      setMotivo('');
      setError('');
      setHecha(null);
      dialogo.showModal();
    }
    if (!abierto && dialogo.open) dialogo.close();
  }, [abierto, venta.estado]);

  const lineas = venta.listaLineas.map((l) => ({ ...l, queda: Math.round((l.cantidad - l.devuelto) * 1000) / 1000 }));
  const elegidas = lineas.map((l) => ({ l, n: leerNumero(cantidades[l.id] ?? '') })).filter((x) => x.n > 0);
  const total = redondear(elegidas.reduce((s, { l, n }) => s + redondear((l.total / l.cantidad) * n), 0));

  async function guardar(e) {
    e.preventDefault();
    for (const { l, n } of lineas.map((l) => ({ l, n: leerNumero(cantidades[l.id] ?? '') }))) {
      if (n === null) continue;
      if (Number.isNaN(n) || n < 0) return setError(`Revisa la cantidad de «${nombreCompleto(l)}».`);
      if (!l.permiteDecimales && !Number.isInteger(n)) return setError(`«${nombreCompleto(l)}» se devuelve en unidades enteras.`);
      if (n > l.queda) return setError(`De «${nombreCompleto(l)}» se pueden devolver hasta ${textoCantidad(l.queda, l.unidad)}.`);
    }
    if (elegidas.length === 0) return setError('Indica cuánto devuelve de cada producto.');
    if (!motivo.trim()) return setError('Indica por qué devuelve el cliente.');
    setGuardando(true);
    setError('');
    try {
      const r = await devolverVenta(venta.id, {
        lineas: elegidas.map(({ l, n }) => ({ idVentaDet: l.id, cantidad: n })),
        formaReembolso: forma,
        regresaInventario: regresa,
        motivo: motivo.trim(),
      });
      setHecha({ devolucion: r.devolucion, venta: r.venta });
      alGuardar(r.venta);
      if (leerImpresion().imprimirAlCobrar) setImprimiendo(true);
    } catch (err) {
      setError(Object.values(err.detalles?.campos ?? {})[0] ?? err.message);
    } finally {
      setGuardando(false);
    }
  }

  const formato = leerImpresion().formato;
  const credito = venta.estado === 'pendiente';

  return (
    <dialog
      ref={ref}
      className="dlg_dialogo dlg_formulario ope_devolucion"
      aria-labelledby={`${id}-titulo`}
      onCancel={(e) => {
        e.preventDefault();
        if (!guardando) alCerrar();
      }}
    >
      {hecha ? (
        <div>
          <h2 id={`${id}-titulo`} className="dlg_titulo">
            Devolución registrada
          </h2>
          <div className="dlg_cuerpo ope_cobroListo">
            <p className="ope_cobroCambio">
              <span className="ope_datoTitulo">{hecha.devolucion.formaReembolso === 'efectivo' ? 'Entrega al cliente' : 'Abonado al crédito'}</span>
              <span className="ope_cobroCambioValor">{formatoDinero(hecha.devolucion.total)}</span>
            </p>
            <p>
              {hecha.devolucion.numeroDocumento ? (
                <>
                  Nota de crédito <span className="pro_mono">{hecha.devolucion.numeroDocumento}</span>
                </>
              ) : (
                <span className="pro_mono">{hecha.devolucion.folio}</span>
              )}{' '}
              · {hecha.devolucion.regresaInventario ? 'la mercadería regresó al inventario' : 'la mercadería no regresa al inventario'}
            </p>
          </div>
          <div className="dlg_acciones">
            <button type="button" className="btn_secundario" onClick={() => setImprimiendo(true)} disabled={imprimiendo}>
              {imprimiendo ? 'Imprimiendo…' : hecha.devolucion.numeroDocumento ? 'Imprimir nota de crédito' : 'Imprimir comprobante'}
            </button>
            <button type="button" className="btn_primario" onClick={alCerrar} autoFocus>
              Terminar
            </button>
          </div>
          {imprimiendo && (
            <Impresion pagina={formato} alTerminar={() => setImprimiendo(false)}>
              <ReciboDevolucion devolucion={hecha.devolucion} venta={hecha.venta} formato={formato} copia="ORIGINAL: CLIENTE" />
            </Impresion>
          )}
        </div>
      ) : (
        <form onSubmit={guardar} noValidate>
          <h2 id={`${id}-titulo`} className="dlg_titulo">
            Devolución de {venta.numeroDocumento}
          </h2>
          <div className="dlg_cuerpo ope_formulario">
            {error && (
              <p className="inp_error" role="alert">
                {error}
              </p>
            )}
            <div className="pro_tablaContenedor">
              <table className="tbl_datos pro_tabla ope_lineas">
                <thead>
                  <tr>
                    <th scope="col">Producto</th>
                    <th scope="col" className="tbl_numero">
                      Puede devolver
                    </th>
                    <th scope="col" className="tbl_numero">
                      Devuelve
                    </th>
                    <th scope="col" className="tbl_numero">
                      Valor
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {lineas.map((l) => {
                    const n = leerNumero(cantidades[l.id] ?? '');
                    return (
                      <tr key={l.id} className={l.queda <= 0 ? 'ope_filaSinDiferencia' : undefined}>
                        <td>
                          <span className="pro_nombre">{nombreCompleto(l)}</span>
                          <span className="pro_detalle">
                            Vendido {textoCantidad(l.cantidad, l.unidad)} a {formatoDinero(l.total / l.cantidad)}
                            {l.devuelto > 0 && ` · ya devolvió ${textoCantidad(l.devuelto, l.unidad)}`}
                          </span>
                        </td>
                        <td className="tbl_numero">{textoCantidad(l.queda, l.unidad)}</td>
                        <td className="tbl_numero">
                          {l.queda > 0 ? (
                            <input
                              className="ope_campoTabla"
                              inputMode="decimal"
                              value={cantidades[l.id] ?? ''}
                              placeholder="0"
                              onChange={(e) => setCantidades((c) => ({ ...c, [l.id]: e.target.value }))}
                              disabled={guardando}
                              aria-label={`Cuánto devuelve de ${nombreCompleto(l)}`}
                            />
                          ) : (
                            <span className="pro_sinDato">—</span>
                          )}
                        </td>
                        <td className="tbl_numero ope_cifra">{n > 0 ? formatoDinero(redondear((l.total / l.cantidad) * n)) : <span className="pro_sinDato">—</span>}</td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot>
                  <tr>
                    <th scope="row" colSpan={3}>
                      Total a devolver
                    </th>
                    <td className="tbl_numero ope_cifra">{formatoDinero(total)}</td>
                  </tr>
                </tfoot>
              </table>
            </div>

            <fieldset className="ope_opciones">
              <legend>Cómo se le devuelve</legend>
              <label className={`ope_opcion ${hayTurno ? '' : 'ope_opcionOcupada'}`}>
                <input type="radio" name={`${id}-forma`} checked={forma === 'efectivo'} onChange={() => setForma('efectivo')} disabled={guardando || !hayTurno} />
                <span>
                  <span className="ope_opcionNombre">Efectivo</span>
                  <span className="inp_ayuda">{hayTurno ? 'Sale de tu turno de caja.' : 'Abre tu turno de caja para devolver efectivo.'}</span>
                </span>
              </label>
              <label className={`ope_opcion ${credito ? '' : 'ope_opcionOcupada'}`}>
                <input type="radio" name={`${id}-forma`} checked={forma === 'abono_credito'} onChange={() => setForma('abono_credito')} disabled={guardando || !credito} />
                <span>
                  <span className="ope_opcionNombre">Abono al crédito</span>
                  <span className="inp_ayuda">{credito ? `Baja el saldo de la venta (${formatoDinero(venta.saldo)}).` : 'La venta no tiene saldo al crédito.'}</span>
                </span>
              </label>
            </fieldset>
            <label className="pro_casilla">
              <input type="checkbox" checked={regresa} onChange={(e) => setRegresa(e.target.checked)} disabled={guardando} />
              <span>La mercadería regresa al inventario (desmárcalo si viene dañada o vencida)</span>
            </label>
            <label className="inp_campo">
              <span>Motivo</span>
              <textarea rows={2} value={motivo} onChange={(e) => setMotivo(e.target.value)} maxLength={500} disabled={guardando} />
            </label>
            {venta.esFiscal && (
              <p className="inp_ayuda">
                Es una factura: la devolución se emite como nota de crédito con el rango del SAR de la caja. Si la caja no tiene rango de notas
                de crédito vigente, regístralo en Sucursales → Cajas.
              </p>
            )}
          </div>
          <div className="dlg_acciones">
            <button type="button" className="btn_secundario" onClick={alCerrar} disabled={guardando}>
              Cancelar
            </button>
            <button type="submit" className="btn_primario" disabled={guardando || total <= 0}>
              {guardando ? 'Registrando…' : `Devolver ${formatoDinero(total)}`}
            </button>
          </div>
        </form>
      )}
    </dialog>
  );
}
