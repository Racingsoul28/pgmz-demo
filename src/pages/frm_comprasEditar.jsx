import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { useAuth } from '../auth/ctx_auth.jsx';
import { usePestana } from '../components/cmp_pestanas.jsx';
import BuscarProducto from '../components/cmp_buscarProducto.jsx';
import DialogoConfirmar from '../components/cmp_dialogoConfirmar.jsx';
import {
  agregarLineaCompra,
  anularCompra,
  anularPagoCompra,
  borrarCompra,
  buscarProductosCompra,
  cambiarIsvCompra,
  editarCompra,
  editarLineaCompra,
  obtenerCompra,
  opcionesCompras,
  quitarLineaCompra,
  recibirCompra,
} from '../api/api_compras.js';
import { formatoDinero, formatoFechaCorta, formatoFechaHora } from '../utl_formato.js';
import { emitir } from '../utl_eventos.js';
import { ESTADOS_COMPRA, estadoPago, importe, montoPago, OPCIONES_ISV, totalesLineas } from '../utl_compras.js';
import { errorCantidad, leerNumero, textoLote } from '../utl_inventario.js';
import { nombreCompleto, textoCantidad } from '../utl_productos.js';
import CompraLinea from './frm_comprasEditarLinea.jsx';
import CompraPago from './frm_comprasEditarPago.jsx';

const encabezadoDe = (c) => ({
  idProveedor: String(c.idProveedor),
  numeroFactura: c.numeroFactura,
  caiProveedor: c.caiProveedor,
  fecha: c.fechaDocumento,
  condicion: c.condicion,
  fechaVencimiento: c.fechaVencimiento ?? '',
  idMoneda: String(c.idMoneda),
  tasaCambio: c.monedaPrincipal ? '' : String(c.tasaCambio),
  observacion: c.observacion,
});
const mismoEncabezado = (a, b) => Object.keys(a).every((k) => String(a[k]).trim().toUpperCase() === String(b[k]).trim().toUpperCase());

// Pestaña de una compra. En borrador (y en la sucursal de la sesión) se completan los datos de la
// factura y los productos; al recibirla la mercadería entra al inventario. Las compras al crédito
// recibidas muestran sus pagos.
export default function CompraEditar({ idCompra }) {
  const { usuario, tienePermiso } = useAuth();
  const pestana = usePestana();
  const id = useId();
  const buscadorRef = useRef(null);
  const [compra, setCompra] = useState(null);
  const [opciones, setOpciones] = useState(null);
  const [error, setError] = useState('');
  const [aviso, setAviso] = useState('');
  const [encabezado, setEncabezado] = useState(null);
  const [erroresEncabezado, setErroresEncabezado] = useState({});
  const [nuevo, setNuevo] = useState(null);
  const [dialogo, setDialogo] = useState(null); // 'recibir' | 'anular' | 'borrar' | 'pago' | { pago }
  const [motivo, setMotivo] = useState('');
  const [errorDialogo, setErrorDialogo] = useState('');
  const [ocupado, setOcupado] = useState(false);

  const recibir = useCallback((c) => {
    setCompra(c);
    setEncabezado(encabezadoDe(c));
    setErroresEncabezado({});
  }, []);

  useEffect(() => {
    let vigente = true;
    Promise.all([obtenerCompra(idCompra), opcionesCompras()])
      .then(([r, o]) => {
        if (!vigente) return;
        setOpciones(o);
        recibir(r.compra);
      })
      .catch((e) => vigente && setError(e.message));
    return () => {
      vigente = false;
    };
  }, [idCompra, recibir]);

  const enSesion = compra?.idSucursal === usuario.sucursal.id;
  const editable = compra?.estado === 'borrador' && enSesion && tienePermiso('compras.crear');
  const puedeAnular = enSesion && tienePermiso('compras.anular') && compra?.estado !== 'anulada';
  const puedeBorrar = editable && (compra.idUsuario === usuario.id || tienePermiso('compras.anular'));
  const puedePagar = enSesion && tienePermiso('compras.pagos');
  const encabezadoCambiado = Boolean(compra && encabezado && !mismoEncabezado(encabezado, encabezadoDe(compra)));

  useEffect(() => {
    if (compra) pestana?.ponerTitulo(`Compra ${compra.folio}`);
  }, [compra, pestana]);
  useEffect(() => {
    pestana?.ponerCambiosPendientes(encabezadoCambiado || Boolean(nuevo));
  }, [encabezadoCambiado, nuevo, pestana]);

  const actualizar = (c, texto = '') => {
    recibir(c);
    setAviso(texto);
    setError('');
    emitir('compraGuardada', c);
  };

  async function guardarEncabezado(e) {
    e?.preventDefault();
    setOcupado(true);
    setErroresEncabezado({});
    try {
      const { compra: c } = await editarCompra(compra.id, { ...encabezado, idProveedor: Number(encabezado.idProveedor), idMoneda: Number(encabezado.idMoneda) });
      actualizar(c, 'Datos de la compra guardados.');
      return true;
    } catch (err) {
      setErroresEncabezado(err.detalles?.campos ?? { general: err.message });
      return false;
    } finally {
      setOcupado(false);
    }
  }

  const buscar = useCallback((q) => buscarProductosCompra(q, compra?.idProveedor).then((r) => r.productos), [compra?.idProveedor]);

  async function agregarLinea(cuerpo) {
    const { compra: c } = await agregarLineaCompra(compra.id, cuerpo);
    setNuevo(null);
    actualizar(c);
    requestAnimationFrame(() => buscadorRef.current?.enfocar());
  }
  async function guardarLinea(linea, cuerpo) {
    const { compra: c } = await editarLineaCompra(compra.id, linea.id, cuerpo);
    actualizar(c);
  }
  // La factura no trae ISV (todas las líneas exentas) o volver al ISV de cada producto
  async function cambiarIsvTodas(sinIsv) {
    setOcupado(true);
    try {
      const { compra: c } = await cambiarIsvCompra(compra.id, sinIsv);
      actualizar(c, sinIsv ? 'Todas las líneas quedaron exentas de ISV.' : 'Cada línea lleva el ISV de su producto.');
    } catch (err) {
      setError(err.message);
    } finally {
      setOcupado(false);
    }
  }
  async function quitarLinea(linea) {
    try {
      const { compra: c } = await quitarLineaCompra(compra.id, linea.id);
      actualizar(c, `Se quitó «${nombreCompleto(linea)}».`);
    } catch (err) {
      setError(err.message);
    }
  }

  function cerrarDialogo() {
    setDialogo(null);
    setErrorDialogo('');
    setMotivo('');
  }

  async function confirmar() {
    setOcupado(true);
    setErrorDialogo('');
    try {
      if (dialogo === 'recibir') {
        const { compra: c } = await recibirCompra(compra.id);
        actualizar(c, 'Compra recibida: la mercadería ya está en el inventario.');
        emitir('inventarioCambiado');
      } else if (dialogo === 'anular') {
        const estabaRecibida = compra.estado === 'recibida';
        const { compra: c } = await anularCompra(compra.id, motivo.trim());
        actualizar(c, estabaRecibida ? 'Compra anulada: la mercadería salió del inventario.' : 'Compra anulada.');
        if (estabaRecibida) emitir('inventarioCambiado');
      } else if (dialogo === 'borrar') {
        await borrarCompra(compra.id);
        emitir('compraGuardada', { id: compra.id, borrada: true });
        pestana?.ponerCambiosPendientes(false);
        pestana?.cerrar();
        return;
      } else if (dialogo?.pago) {
        const { compra: c } = await anularPagoCompra(compra.id, dialogo.pago.id, motivo.trim());
        actualizar(c, 'Pago anulado: el saldo volvió a subir.');
      }
      cerrarDialogo();
    } catch (err) {
      const campos = err.detalles?.campos;
      setErrorDialogo(campos?.motivo ?? (campos ? Object.values(campos)[0] : err.message));
    } finally {
      setOcupado(false);
    }
  }

  if (error && !compra) {
    return (
      <p className="inp_error" role="alert">
        {error}
      </p>
    );
  }
  if (!compra || !opciones) return <p className="gen_textoSecundario">Cargando compra…</p>;

  const lineas = compra.listaLineas;
  const estado = ESTADOS_COMPRA[compra.estado];
  const pago = estadoPago(compra);
  const t = totalesLineas(lineas);
  const proveedorSel = opciones.proveedores.find((p) => String(p.id) === encabezado.idProveedor);
  const monedaSel = opciones.monedas.find((m) => String(m.id) === encabezado.idMoneda);
  const pagosVigentes = compra.pagos.filter((p) => !p.anulado);
  const cambiar = (campo) => (e) => {
    setEncabezado((d) => ({ ...d, [campo]: e.target.value }));
    setErroresEncabezado((x) => ({ ...x, [campo]: '' }));
  };
  const errorDe = (campo) => (erroresEncabezado[campo] ? { 'aria-invalid': 'true', 'aria-describedby': `${id}-${campo}` } : {});
  const mensaje = (campo) =>
    erroresEncabezado[campo] && (
      <span id={`${id}-${campo}`} className="inp_errorCampo">
        {erroresEncabezado[campo]}
      </span>
    );

  return (
    <div className="pro_pantalla">
      <header className="pro_cabecera">
        <div>
          <h1 className="gen_tituloPagina">
            {compra.proveedor} <span className="pro_mono ope_folio">{compra.folio}</span>
          </h1>
          <p className="gen_textoSecundario pro_resumen">
            <span className={`eti_estado ope_estadoEnLinea ${estado.clase}`}>{estado.texto}</span>
            {pago && compra.condicion === 'credito' && (
              <>
                {' '}
                · <span className={`eti_estado ope_estadoEnLinea ${pago.clase}`}>{pago.texto}</span>
              </>
            )}{' '}
            · {compra.sucursal} · Registró {compra.usuario} el {formatoFechaHora(compra.fecha)}
          </p>
        </div>
        <div className="ope_cabeceraAcciones">
          {puedeBorrar && (
            <button type="button" className="btn_secundario" onClick={() => setDialogo('borrar')}>
              Borrar borrador
            </button>
          )}
          {puedeAnular && (
            <button type="button" className="btn_secundario" onClick={() => setDialogo('anular')}>
              Anular
            </button>
          )}
          {puedePagar && compra.estado === 'recibida' && compra.saldo > 0 && (
            <button type="button" className="btn_primario" onClick={() => setDialogo('pago')}>
              Registrar pago
            </button>
          )}
          {editable && (
            <button
              type="button"
              className="btn_primario"
              disabled={lineas.length === 0 || Boolean(nuevo) || ocupado}
              onClick={async () => {
                if (encabezadoCambiado && !(await guardarEncabezado())) return;
                setDialogo('recibir');
              }}
            >
              Recibir compra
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
      {compra.estado === 'anulada' && (
        <p className="inp_error" role="status">
          Anulada{compra.anuladaPor && ` por ${compra.anuladaPor}`}
          {compra.anuladaEn && ` el ${formatoFechaHora(compra.anuladaEn)}`}
          {compra.motivoAnulacion && `: ${compra.motivoAnulacion}`}
        </p>
      )}
      {compra.estado === 'borrador' && !enSesion && <p className="gen_aviso">Esta compra es de «{compra.sucursal}»: inicia sesión en esa sucursal para continuarla.</p>}

      <section className="lay_tarjeta" aria-labelledby={`${id}-datos`}>
        <div className="lay_tarjetaCabecera">
          <h2 id={`${id}-datos`}>Factura del proveedor</h2>
        </div>
        {editable ? (
          <form className="ope_formulario" onSubmit={guardarEncabezado} noValidate>
            {erroresEncabezado.general && (
              <p className="inp_error" role="alert">
                {erroresEncabezado.general}
              </p>
            )}
            <div className="ope_compraCampos">
              <label className="inp_campo ope_compraProveedor">
                <span>Proveedor</span>
                <select value={encabezado.idProveedor} onChange={cambiar('idProveedor')} disabled={ocupado} {...errorDe('idProveedor')}>
                  {!opciones.proveedores.some((p) => p.id === compra.idProveedor) && <option value={compra.idProveedor}>{compra.proveedor} (desactivado)</option>}
                  {opciones.proveedores.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.nombre}
                    </option>
                  ))}
                </select>
                {mensaje('idProveedor')}
              </label>
              <label className="inp_campo">
                <span>
                  Nº de factura <span className="pro_opcional">(opcional)</span>
                </span>
                <input value={encabezado.numeroFactura} onChange={cambiar('numeroFactura')} maxLength={25} disabled={ocupado} placeholder="000-001-01-00001234" {...errorDe('numeroFactura')} />
                {mensaje('numeroFactura')}
              </label>
              <label className="inp_campo">
                <span>
                  CAI <span className="pro_opcional">(opcional)</span>
                </span>
                <input value={encabezado.caiProveedor} onChange={cambiar('caiProveedor')} maxLength={40} disabled={ocupado} {...errorDe('caiProveedor')} />
                {mensaje('caiProveedor')}
              </label>
              <label className="inp_campo">
                <span>Fecha de la factura</span>
                <input type="date" value={encabezado.fecha} max={opciones.hoy} onChange={cambiar('fecha')} disabled={ocupado} {...errorDe('fecha')} />
                {mensaje('fecha')}
              </label>
              <label className="inp_campo">
                <span>Condición</span>
                <select value={encabezado.condicion} onChange={cambiar('condicion')} disabled={ocupado}>
                  <option value="contado">De contado</option>
                  <option value="credito">Al crédito</option>
                </select>
              </label>
              {encabezado.condicion === 'credito' && (
                <label className="inp_campo">
                  <span>
                    Vence el <span className="pro_opcional">(opcional)</span>
                  </span>
                  <input type="date" value={encabezado.fechaVencimiento} min={encabezado.fecha} onChange={cambiar('fechaVencimiento')} disabled={ocupado} {...errorDe('fechaVencimiento')} />
                  {mensaje('fechaVencimiento') || <span className="inp_ayuda">Vacío: {proveedorSel?.diasCredito ?? 0} días de crédito del proveedor.</span>}
                </label>
              )}
              {opciones.monedas.length > 1 && (
                <label className="inp_campo">
                  <span>Moneda</span>
                  <select value={encabezado.idMoneda} onChange={cambiar('idMoneda')} disabled={ocupado} {...errorDe('idMoneda')}>
                    {opciones.monedas.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.codigo} · {m.nombre}
                      </option>
                    ))}
                  </select>
                  {mensaje('idMoneda')}
                </label>
              )}
              {monedaSel && !monedaSel.principal && (
                <label className="inp_campo">
                  <span>Tasa de cambio (L por {monedaSel.codigo})</span>
                  <input inputMode="decimal" value={encabezado.tasaCambio} onChange={cambiar('tasaCambio')} disabled={ocupado} {...errorDe('tasaCambio')} />
                  {mensaje('tasaCambio')}
                </label>
              )}
              <label className="inp_campo ope_compraNota">
                <span>
                  Nota <span className="pro_opcional">(opcional)</span>
                </span>
                <input value={encabezado.observacion} onChange={cambiar('observacion')} maxLength={500} disabled={ocupado} {...errorDe('observacion')} />
                {mensaje('observacion')}
              </label>
            </div>
            {encabezadoCambiado && (
              <div className="ope_acciones">
                <button type="button" className="btn_secundario" onClick={() => recibir(compra)} disabled={ocupado}>
                  Descartar
                </button>
                <button type="submit" className="btn_primario" disabled={ocupado}>
                  Guardar datos
                </button>
              </div>
            )}
          </form>
        ) : (
          <dl className="ope_cifras">
            <div>
              <dt>Nº de factura</dt>
              <dd className="pro_mono">{compra.numeroFactura || <span className="pro_sinDato">Sin factura</span>}</dd>
            </div>
            {compra.caiProveedor && (
              <div>
                <dt>CAI</dt>
                <dd className="pro_mono ope_textoLargo">{compra.caiProveedor}</dd>
              </div>
            )}
            <div>
              <dt>Fecha</dt>
              <dd>{formatoFechaCorta(compra.fechaDocumento)}</dd>
            </div>
            <div>
              <dt>Condición</dt>
              <dd>
                {compra.condicion === 'credito' ? 'Al crédito' : 'De contado'}
                {compra.fechaVencimiento && <span className="pro_detalle">Vence el {formatoFechaCorta(compra.fechaVencimiento)}</span>}
              </dd>
            </div>
            {!compra.monedaPrincipal && (
              <div>
                <dt>Moneda</dt>
                <dd>
                  {compra.moneda} a L {compra.tasaCambio}
                </dd>
              </div>
            )}
            {compra.observacion && (
              <div>
                <dt>Nota</dt>
                <dd>{compra.observacion}</dd>
              </div>
            )}
          </dl>
        )}
      </section>

      {editable && (
        <section className="lay_tarjeta ope_agregar" aria-label="Agregar productos">
          {nuevo ? (
            <CompraLinea key={nuevo.id} producto={nuevo} compra={compra} alAgregar={agregarLinea} alCancelar={() => setNuevo(null)} />
          ) : (
            <BuscarProducto
              ref={buscadorRef}
              buscar={buscar}
              autoFocus={lineas.length > 0}
              alElegir={setNuevo}
              detalle={(p) => (p.ultimoCosto > 0 ? `Último ${formatoDinero(p.ultimoCosto)}` : p.surte ? '' : 'Nuevo con este proveedor')}
              deshabilitado={(p) => (!p.controlaCaducidad && lineas.some((l) => l.idProducto === p.id) ? 'Ya está en la compra' : '')}
            />
          )}
          <p className="inp_ayuda">Busca o escanea cada producto. Los costos van sin ISV; el ISV de cada línea se pone como venga en la factura (si no trae, Exento).</p>
        </section>
      )}

      <section className="lay_tarjeta" aria-label="Productos de la compra">
        <div className="lay_tarjetaCabecera ope_tarjetaCabecera">
          <h2>Productos</h2>
          {editable && lineas.some((l) => l.porcentajeImpuesto > 0) && (
            <button type="button" className="btn_secundario" onClick={() => cambiarIsvTodas(true)} disabled={ocupado}>
              La factura no trae ISV
            </button>
          )}
          {editable && lineas.length > 0 && lineas.every((l) => l.porcentajeImpuesto === 0) && lineas.some((l) => l.isvProducto > 0) && (
            <button type="button" className="btn_secundario" onClick={() => cambiarIsvTodas(false)} disabled={ocupado}>
              Usar el ISV de cada producto
            </button>
          )}
        </div>
        {lineas.length === 0 ? (
          <p className="lay_tarjetaVacio">{editable ? 'Agrega los productos con el buscador.' : 'La compra no tiene productos.'}</p>
        ) : (
          <div className="pro_tablaContenedor">
            <table className="tbl_datos pro_tabla ope_lineas">
              <thead>
                <tr>
                  <th scope="col">Producto</th>
                  <th scope="col" className="tbl_numero">
                    Cantidad
                  </th>
                  <th scope="col" className="tbl_numero">
                    Costo
                  </th>
                  <th scope="col" className="tbl_numero tbl_ocultarMovil">
                    Descuento
                  </th>
                  <th scope="col" className="tbl_numero tbl_ocultarMovil">
                    ISV
                  </th>
                  <th scope="col" className="tbl_numero">
                    Total
                  </th>
                  {editable && (
                    <th scope="col">
                      <span className="gen_soloLectores">Acciones</span>
                    </th>
                  )}
                </tr>
              </thead>
              <tbody>
                {lineas.map((l) => (
                  <FilaLinea key={l.id} linea={l} compra={compra} editable={editable} alGuardar={guardarLinea} alQuitar={quitarLinea} />
                ))}
              </tbody>
            </table>
          </div>
        )}
        {lineas.length > 0 && (
          <dl className="ope_totales">
            <div>
              <dt>Subtotal</dt>
              <dd>{importe(t.subtotal, compra)}</dd>
            </div>
            {t.descuento > 0 && (
              <div>
                <dt>Descuento</dt>
                <dd>−{importe(t.descuento, compra)}</dd>
              </div>
            )}
            {t.exento > 0 && (t.gravado15 > 0 || t.gravado18 > 0) && (
              <div>
                <dt>Exento</dt>
                <dd>{importe(t.exento, compra)}</dd>
              </div>
            )}
            {t.gravado15 > 0 && (
              <div>
                <dt>ISV 15% (sobre {importe(t.gravado15, compra)})</dt>
                <dd>{importe(t.isv15, compra)}</dd>
              </div>
            )}
            {t.gravado18 > 0 && (
              <div>
                <dt>ISV 18% (sobre {importe(t.gravado18, compra)})</dt>
                <dd>{importe(t.isv18, compra)}</dd>
              </div>
            )}
            <div className="ope_totalFinal">
              <dt>Total</dt>
              <dd>{importe(t.total, compra)}</dd>
            </div>
            {!compra.monedaPrincipal && (
              <div>
                <dt>En lempiras</dt>
                <dd>{formatoDinero(Math.round(t.total * compra.tasaCambio * 100) / 100)}</dd>
              </div>
            )}
          </dl>
        )}
      </section>

      {compra.estado !== 'borrador' && compra.condicion === 'credito' && (
        <section className="lay_tarjeta" aria-labelledby={`${id}-pagos`}>
          <div className="lay_tarjetaCabecera ope_tarjetaCabecera">
            <div>
              <h2 id={`${id}-pagos`}>Pagos</h2>
              <p>
                Saldo {importe(compra.saldo, compra)}
                {compra.fechaVencimiento && compra.saldo > 0 && ` · vence el ${formatoFechaCorta(compra.fechaVencimiento)}`}
              </p>
            </div>
          </div>
          {compra.pagos.length === 0 ? (
            <p className="lay_tarjetaVacio">Todavía no hay pagos.</p>
          ) : (
            <div className="pro_tablaContenedor">
              <table className="tbl_datos pro_tabla">
                <thead>
                  <tr>
                    <th scope="col">Fecha</th>
                    <th scope="col">Forma de pago</th>
                    <th scope="col" className="tbl_numero">
                      Monto
                    </th>
                    {puedePagar && (
                      <th scope="col">
                        <span className="gen_soloLectores">Acciones</span>
                      </th>
                    )}
                  </tr>
                </thead>
                <tbody>
                  {compra.pagos.map((p) => (
                    <tr key={p.id} className={p.anulado ? 'pro_filaInactiva' : undefined}>
                      <td>
                        {formatoFechaHora(p.fecha)}
                        <span className="pro_detalle">{p.usuario}</span>
                      </td>
                      <td>
                        {p.formaPago}
                        {p.referencia && <span className="pro_detalle">Ref. {p.referencia}</span>}
                        {p.turno && <span className="pro_detalle">Salió de la caja · turno {p.turno}</span>}
                        {p.anulado && (
                          <span className="pro_detalle ope_textoPeligro">
                            Anulado por {p.anuladoPor}
                            {p.motivoAnulacion && `: ${p.motivoAnulacion}`}
                          </span>
                        )}
                      </td>
                      <td className={`tbl_numero ope_cifra ${p.anulado ? 'ope_tachado' : ''}`}>
                        {montoPago(p)}
                        {p.montoCompra !== p.monto && <span className="pro_detalle">= {importe(p.montoCompra, compra)}</span>}
                      </td>
                      {puedePagar && (
                        <td className="pro_acciones">
                          {!p.anulado && (
                            <button type="button" className="btn_secundario pro_boton" onClick={() => setDialogo({ pago: p })}>
                              Anular
                            </button>
                          )}
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {puedePagar && compra.estado === 'recibida' && (
        <CompraPago
          abierto={dialogo === 'pago'}
          compra={compra}
          formasPago={opciones.formasPago}
          monedas={opciones.monedas}
          alGuardar={(c) => {
            setDialogo(null);
            actualizar(c, c.saldo > 0 ? 'Pago registrado.' : 'Pago registrado: la compra quedó pagada.');
          }}
          alCerrar={() => setDialogo(null)}
        />
      )}

      <DialogoConfirmar abierto={dialogo === 'recibir'} titulo={`Recibir la compra ${compra.folio}`} textoConfirmar="Recibir" ocupado={ocupado} alConfirmar={confirmar} alCancelar={cerrarDialogo}>
        {errorDialogo && (
          <p className="inp_error" role="alert">
            {errorDialogo}
          </p>
        )}
        <p>
          Entran al inventario de {compra.sucursal} {lineas.length} productos por {importe(t.total, compra)}
          {compra.condicion === 'credito' ? ', al crédito.' : ', de contado.'}
        </p>
        {!compra.numeroFactura && <p className="ope_textoAlerta">No indicaste el número de factura del proveedor.</p>}
        <p className="inp_ayuda">Después no se puede modificar: solo anularla (la mercadería sale del inventario).</p>
      </DialogoConfirmar>

      <DialogoConfirmar abierto={dialogo === 'anular'} titulo={`Anular la compra ${compra.folio}`} textoConfirmar="Anular" peligroso ocupado={ocupado} alConfirmar={confirmar} alCancelar={cerrarDialogo}>
        {errorDialogo && (
          <p className="inp_error" role="alert">
            {errorDialogo}
          </p>
        )}
        {compra.estado === 'recibida' ? (
          <>
            {pagosVigentes.length > 0 ? (
              <p className="ope_textoAlerta">Tiene {pagosVigentes.length} pagos: anúlalos antes.</p>
            ) : (
              <p>La mercadería sale del inventario (si ya se vendió, la existencia puede quedar negativa).</p>
            )}
            <label className="inp_campo">
              <span>¿Por qué se anula?</span>
              <textarea rows={2} value={motivo} onChange={(e) => setMotivo(e.target.value)} maxLength={500} disabled={ocupado} />
            </label>
          </>
        ) : (
          <p>El borrador queda anulado y no se puede continuar. Si solo quieres descartarlo, bórralo.</p>
        )}
      </DialogoConfirmar>

      <DialogoConfirmar abierto={dialogo === 'borrar'} titulo="Borrar el borrador" textoConfirmar="Borrar" peligroso ocupado={ocupado} alConfirmar={confirmar} alCancelar={cerrarDialogo}>
        {errorDialogo && (
          <p className="inp_error" role="alert">
            {errorDialogo}
          </p>
        )}
        <p>
          Se borra la compra {compra.folio} con sus {lineas.length} productos. El inventario no cambia.
        </p>
      </DialogoConfirmar>

      <DialogoConfirmar abierto={Boolean(dialogo?.pago)} titulo="Anular el pago" textoConfirmar="Anular pago" peligroso ocupado={ocupado} alConfirmar={confirmar} alCancelar={cerrarDialogo}>
        {errorDialogo && (
          <p className="inp_error" role="alert">
            {errorDialogo}
          </p>
        )}
        {dialogo?.pago && (
          <p>
            Pago de {montoPago(dialogo.pago)} ({dialogo.pago.formaPago}) del {formatoFechaHora(dialogo.pago.fecha)}. El saldo de la compra vuelve a subir.
          </p>
        )}
        <label className="inp_campo">
          <span>¿Por qué se anula?</span>
          <textarea rows={2} value={motivo} onChange={(e) => setMotivo(e.target.value)} maxLength={500} disabled={ocupado} />
        </label>
      </DialogoConfirmar>
    </div>
  );
}

// Una línea de la compra. En borrador, cantidad, costo, descuento e ISV se corrigen en la fila
// (se guardan al salir del campo o con Enter).
function FilaLinea({ linea: l, compra, editable, alGuardar, alQuitar }) {
  const inicial = () => ({ cantidad: String(l.cantidad), costo: String(l.costoUnitario), descuento: l.descuento ? String(l.descuento) : '' });
  const [valores, setValores] = useState(inicial);
  const [error, setError] = useState('');
  const [guardando, setGuardando] = useState(false);

  useEffect(() => {
    setValores({ cantidad: String(l.cantidad), costo: String(l.costoUnitario), descuento: l.descuento ? String(l.descuento) : '' });
  }, [l.cantidad, l.costoUnitario, l.descuento]);

  async function guardar() {
    const cantidad = leerNumero(valores.cantidad);
    const costo = leerNumero(valores.costo);
    const descuento = leerNumero(valores.descuento) ?? 0;
    if (cantidad === l.cantidad && costo === l.costoUnitario && descuento === l.descuento) return setError('');
    const e = errorCantidad(valores.cantidad, l.permiteDecimales, { nombre: 'la cantidad' });
    if (e) return setError(e);
    if (costo === null || Number.isNaN(costo) || costo < 0) return setError('Indica el costo sin ISV.');
    if (Number.isNaN(descuento) || descuento < 0) return setError('Descuento inválido.');
    setGuardando(true);
    try {
      await alGuardar(l, { cantidad, costoUnitario: costo, descuento });
      setError('');
    } catch (err) {
      const campos = err.detalles?.campos ?? {};
      setError(campos.cantidad ?? campos.costoUnitario ?? campos.descuento ?? err.message);
    } finally {
      setGuardando(false);
    }
  }
  async function cambiarIsv(porcentajeImpuesto) {
    setGuardando(true);
    try {
      await alGuardar(l, { porcentajeImpuesto });
      setError('');
    } catch (err) {
      setError(err.detalles?.campos?.porcentajeImpuesto ?? err.message);
    } finally {
      setGuardando(false);
    }
  }
  const teclas = (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      e.currentTarget.blur();
    } else if (e.key === 'Escape') {
      setValores(inicial());
      setError('');
    }
  };
  const campo = (nombre, etiqueta, props = {}) => (
    <input
      className="ope_campoTabla"
      inputMode="decimal"
      value={valores[nombre]}
      onChange={(e) => setValores((v) => ({ ...v, [nombre]: e.target.value }))}
      onBlur={guardar}
      onKeyDown={teclas}
      disabled={guardando}
      aria-label={`${etiqueta} de ${nombreCompleto(l)}`}
      {...props}
    />
  );
  const lote = l.controlaCaducidad ? textoLote(l) : '';

  return (
    <tr>
      <td>
        <span className="pro_nombre">{nombreCompleto(l)}</span>
        <span className="pro_detalle">
          <span className="pro_mono">{l.codigo}</span>
          {lote && ` · ${lote}`}
          {editable && l.ultimoCosto > 0 && compra.monedaPrincipal && Math.abs(l.ultimoCosto - l.costoUnitario) >= 0.01 && (
            <span className={l.costoUnitario > l.ultimoCosto ? 'ope_textoAlerta' : undefined}> · antes {formatoDinero(l.ultimoCosto)}</span>
          )}
        </span>
        {error && <span className="inp_errorCampo">{error}</span>}
      </td>
      <td className="tbl_numero">{editable ? campo('cantidad', 'Cantidad') : textoCantidad(l.cantidad, l.unidad)}</td>
      <td className="tbl_numero">{editable ? campo('costo', 'Costo unitario sin ISV') : importe(l.costoUnitario, compra)}</td>
      <td className="tbl_numero tbl_ocultarMovil">{editable ? campo('descuento', 'Descuento', { placeholder: '0.00' }) : l.descuento > 0 ? importe(l.descuento, compra) : <span className="pro_sinDato">—</span>}</td>
      <td className="tbl_numero tbl_ocultarMovil">
        {editable ? (
          <select className="ope_campoTabla" value={l.porcentajeImpuesto} onChange={(e) => cambiarIsv(Number(e.target.value))} disabled={guardando} aria-label={`ISV de ${nombreCompleto(l)}`}>
            {OPCIONES_ISV.map((o) => (
              <option key={o.valor} value={o.valor}>
                {o.valor === 0 ? o.nombre : `${o.valor} %`}
              </option>
            ))}
          </select>
        ) : l.porcentajeImpuesto > 0 ? (
          importe(l.impuesto, compra)
        ) : (
          <span className="pro_sinDato">Exento</span>
        )}
        {l.porcentajeImpuesto > 0 && <span className="pro_detalle">{editable ? importe(l.impuesto, compra) : `${l.porcentajeImpuesto}%`}</span>}
      </td>
      <td className="tbl_numero ope_cifra">{importe(l.total, compra)}</td>
      {editable && (
        <td className="pro_acciones">
          <button type="button" className="btn_secundario pro_boton" onClick={() => alQuitar(l)} disabled={guardando} aria-label={`Quitar ${nombreCompleto(l)}`}>
            Quitar
          </button>
        </td>
      )}
    </tr>
  );
}
