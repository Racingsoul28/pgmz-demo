import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { useAuth } from '../auth/ctx_auth.jsx';
import { buscarProductosVenta, puntoDeVenta } from '../api/api_ventas.js';
import BuscarProducto from '../components/cmp_buscarProducto.jsx';
import { usePestana } from '../components/cmp_pestanas.jsx';
import { formatoDinero, formatoFechaHora } from '../utl_formato.js';
import { emitir, escuchar } from '../utl_eventos.js';
import { errorCantidad, leerNumero } from '../utl_inventario.js';
import { nombreCompleto, textoCantidad } from '../utl_productos.js';
import { calcularLinea, guardarCarrito, leerCarrito, totalesCarrito } from '../utl_ventas.js';
import { leerImpresion } from '../utl_impresion.js';
import VentasCliente from './frm_ventasCliente.jsx';
import VentasCobrar from './frm_ventasCobrar.jsx';
import VentasImpresion from './frm_ventasImpresion.jsx';
import VentasHistorial from './frm_ventasHistorial.jsx';

// Aplicativo Ventas: el punto de venta. Sin turno de caja abierto no se vende.
// El carrito vive en esta pantalla (y en sessionStorage, por si se recarga la página); la venta se
// manda completa al cobrar, en una sola transacción. Factura si la caja tiene un rango del SAR
// vigente; si no, ticket interno. El precio lo pone el servidor al confirmar (el vigente).
const CARRITO_VACIO = { lineas: [], cliente: null, idDocumentoTipo: null, nombreCliente: '', rtnCliente: '', exonerada: null };

// Sin permiso para vender (ventas.crear), el aplicativo muestra la consulta de ventas.
export default function Ventas() {
  const { tienePermiso } = useAuth();
  return tienePermiso('ventas.crear') ? <PuntoDeVenta /> : <VentasHistorial />;
}

function PuntoDeVenta() {
  const { usuario, tienePermiso } = useAuth();
  const pestana = usePestana();
  const navegar = useNavigate();
  const id = useId();
  const buscadorRef = useRef(null);
  const puedeDescontar = tienePermiso('ventas.descuento');
  const [punto, setPunto] = useState(null);
  const [error, setError] = useState('');
  const [carrito, setCarrito] = useState(() => leerCarrito(usuario.id) ?? CARRITO_VACIO);
  const [dialogo, setDialogo] = useState(null); // 'cliente' | 'cobrar' | 'impresion'
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let vigente = true;
    puntoDeVenta()
      .then((r) => {
        if (!vigente) return;
        setPunto(r);
        setError('');
      })
      .catch((e) => vigente && setError(e.message));
    return () => {
      vigente = false;
    };
  }, [version]);
  useEffect(() => escuchar('turnoCambiado', () => setVersion((v) => v + 1)), []);

  useEffect(() => {
    guardarCarrito(usuario.id, carrito);
    pestana?.ponerCambiosPendientes(carrito.lineas.length > 0);
  }, [carrito, usuario.id, pestana]);

  const parametros = punto?.parametros;
  const cliente = carrito.cliente ?? punto?.consumidorFinal ?? null;
  const documentos = punto?.documentos ?? [];
  // Documento: el elegido si sigue disponible; si no, factura cuando se pueda y si no ticket.
  const documento =
    documentos.find((d) => d.id === carrito.idDocumentoTipo && d.disponible) ?? documentos.find((d) => d.esFiscal && d.disponible) ?? documentos.find((d) => d.disponible) ?? null;
  const exonerada = documento?.esFiscal ? carrito.exonerada : null;
  const opcionesCalculo = { incluyeIsv: parametros?.precioIncluyeIsv ?? true, exonerada: Boolean(exonerada) };
  const totales = totalesCarrito(carrito.lineas, opcionesCalculo);
  const erroresLinea = carrito.lineas.map((l) => errorCantidad(String(l.cantidad), l.producto.unidad.permiteDecimales) || (l.descuento > l.cantidad * l.producto.precio ? 'El descuento pasa del importe.' : ''));
  const listo = punto?.turno && documento && carrito.lineas.length > 0 && erroresLinea.every((e) => !e) && totales.total > 0;

  const cambiar = (cambios) => setCarrito((c) => ({ ...c, ...cambios }));
  const cambiarLinea = (i, cambios) => setCarrito((c) => ({ ...c, lineas: c.lineas.map((l, j) => (j === i ? { ...l, ...cambios } : l)) }));

  const buscar = useCallback((t) => buscarProductosVenta(t).then((r) => r.productos), []);

  function sinVenta(p) {
    if (p.precio === null || p.precio === undefined) return 'Sin precio en esta sucursal';
    if (!parametros?.permitirSinExistencia && p.controlaExistencia) {
      const enCarrito = carrito.lineas.filter((l) => l.producto.id === p.id).reduce((s, l) => s + l.cantidad, 0);
      if (p.existencia - enCarrito <= 0) return 'Sin existencia';
    }
    return '';
  }

  function agregar(p) {
    setCarrito((c) => {
      const i = c.lineas.findIndex((l) => l.producto.id === p.id);
      const cantidad = p.factor > 1 ? p.factor : 1; // código de barras de una caja: suma la caja completa
      if (i >= 0) return { ...c, lineas: c.lineas.map((l, j) => (j === i ? { ...l, cantidad: l.cantidad + cantidad, producto: { ...l.producto, ...p } } : l)) };
      return { ...c, lineas: [...c.lineas, { producto: p, cantidad, descuento: 0 }] };
    });
  }

  function vaciar() {
    setCarrito({ ...CARRITO_VACIO });
    buscadorRef.current?.enfocar();
  }

  function elegirCliente(c) {
    setDialogo(null);
    const esCF = c.id === punto?.consumidorFinal?.id;
    setCarrito((x) => ({ ...x, cliente: esCF ? null : c, nombreCliente: esCF ? '' : c.nombre, rtnCliente: esCF ? '' : c.rtn, exonerada: c.esExonerado ? (x.exonerada ?? { ordenCompraExenta: '', constanciaExonerado: '', registroSag: '' }) : null }));
    buscadorRef.current?.enfocar();
  }

  const turno = punto?.turno;

  return (
    <div className="pro_pantalla">
      <header className="pro_cabecera">
        <div>
          <h1 className="gen_tituloPagina">Ventas</h1>
          <p className="gen_textoSecundario pro_resumen">{turno ? `Turno ${turno.folio} en ${turno.caja} · desde ${formatoFechaHora(turno.fechaApertura)}` : 'Punto de venta'}</p>
        </div>
        <div className="ope_cabeceraAcciones">
          <button type="button" className="btn_secundario" onClick={() => setDialogo('impresion')} title="Formato de impresión de este equipo">
            Impresión: {leerImpresion().formato === 'carta' ? 'carta' : 'ticket'}
          </button>
          {tienePermiso('ventas.ver') && (
            <button type="button" className="btn_secundario" onClick={() => navegar('/ventas/historial')}>
              Consultar ventas
            </button>
          )}
        </div>
      </header>

      {error && (
        <p className="inp_error" role="alert">
          {error}
        </p>
      )}

      {punto && !turno && (
        <section className="lay_tarjeta ope_sinTurno">
          <p>
            {punto.turnoOtraSucursal
              ? `Tu turno ${punto.turnoOtraSucursal.folio} está abierto en «${punto.turnoOtraSucursal.caja}» de ${punto.turnoOtraSucursal.sucursal}. Inicia sesión en esa sucursal para vender.`
              : 'Para vender abre tu turno de caja.'}
          </p>
          {!punto.turnoOtraSucursal && tienePermiso('caja.operar') && (
            <button type="button" className="btn_primario" onClick={() => navegar('/caja')}>
              Ir a Caja
            </button>
          )}
        </section>
      )}

      {punto && turno && (
        <div className="ope_ficha ope_venta">
          <section className="lay_tarjeta" aria-labelledby={`${id}-carrito`}>
            <h2 id={`${id}-carrito`} className="gen_soloLectores">
              Productos de la venta
            </h2>
            <BuscarProducto
              ref={buscadorRef}
              buscar={buscar}
              alElegir={agregar}
              autoFocus
              etiqueta="Producto"
              placeholder="Escanea el código de barras o escribe el nombre"
              deshabilitado={sinVenta}
              detalle={(p) => (
                <>
                  <span className="ope_cifra">{p.precio === null ? '' : formatoDinero(p.precio)}</span>
                  {p.controlaExistencia && <span className="pro_detalle">{textoCantidad(p.existencia, p.unidad.codigo)} en existencia</span>}
                </>
              )}
            />
            {carrito.lineas.length === 0 ? (
              <p className="lay_tarjetaVacio">Escanea o busca los productos que lleva el cliente.</p>
            ) : (
              <div className="pro_tablaContenedor">
                <table className="tbl_datos pro_tabla ope_lineas ope_carrito">
                  <thead>
                    <tr>
                      <th scope="col">Producto</th>
                      <th scope="col" className="tbl_numero">
                        Cantidad
                      </th>
                      {puedeDescontar && (
                        <th scope="col" className="tbl_numero tbl_ocultarMovil">
                          Descuento
                        </th>
                      )}
                      <th scope="col" className="tbl_numero">
                        Total
                      </th>
                      <th scope="col">
                        <span className="gen_soloLectores">Quitar</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {carrito.lineas.map((l, i) => {
                      const p = l.producto;
                      const c = calcularLinea({ precio: p.precio, cantidad: l.cantidad || 0, descuento: l.descuento, porcentaje: p.impuesto?.porcentaje ?? 0 }, opcionesCalculo);
                      return (
                        <tr key={p.id}>
                          <td>
                            <span className="pro_nombre">{nombreCompleto(p)}</span>
                            <span className="pro_detalle">
                              {formatoDinero(p.precio)} / {p.unidad.nombre.toLowerCase()}
                              {c.porcentaje ? ` · ISV ${c.porcentaje} %` : ' · exento'}
                            </span>
                            {erroresLinea[i] && <span className="inp_errorCampo">{erroresLinea[i]}</span>}
                          </td>
                          <td className="tbl_numero">
                            <EntradaNumero
                              valor={l.cantidad}
                              etiqueta={`Cantidad de ${nombreCompleto(p)}`}
                              invalido={Boolean(erroresLinea[i])}
                              alCambiar={(n) => cambiarLinea(i, { cantidad: n })}
                              clase="ope_campoTabla"
                            />
                          </td>
                          {puedeDescontar && (
                            <td className="tbl_numero tbl_ocultarMovil">
                              <EntradaNumero valor={l.descuento} etiqueta={`Descuento de ${nombreCompleto(p)}`} alCambiar={(n) => cambiarLinea(i, { descuento: Math.max(0, Math.round(n * 100) / 100) })} clase="ope_campoTabla" />
                            </td>
                          )}
                          <td className="tbl_numero ope_cifra">{formatoDinero(c.total)}</td>
                          <td className="pro_acciones">
                            <button
                              type="button"
                              className="btn_secundario pro_boton"
                              aria-label={`Quitar ${nombreCompleto(p)}`}
                              onClick={() => {
                                setCarrito((x) => ({ ...x, lineas: x.lineas.filter((_, j) => j !== i) }));
                                buscadorRef.current?.enfocar();
                              }}
                            >
                              Quitar
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <aside className="lay_tarjeta ope_ventaResumen" aria-labelledby={`${id}-resumen`}>
            <h2 id={`${id}-resumen`} className="gen_soloLectores">
              Resumen de la venta
            </h2>
            <div className="ope_ventaCliente">
              <span>
                <span className="ope_datoTitulo">Cliente</span>
                <span className="pro_nombre">{cliente?.nombre}</span>
                {cliente?.permiteCredito && (
                  <span className={`pro_detalle ${cliente.vencidas ? 'ope_textoPeligro' : ''}`}>
                    Crédito disponible {formatoDinero(Math.max(0, cliente.limiteCredito - cliente.deuda))}
                    {cliente.vencidas ? ` · ${cliente.vencidas} vencidas` : ''}
                  </span>
                )}
              </span>
              <button type="button" className="btn_secundario pro_boton" onClick={() => setDialogo('cliente')}>
                Cambiar
              </button>
            </div>

            <fieldset className="ope_opciones ope_documentos">
              <legend>Documento</legend>
              {documentos.map((d) => (
                <label key={d.id} className={`ope_opcion ${d.disponible ? '' : 'ope_opcionOcupada'}`}>
                  <input type="radio" name={`${id}-documento`} checked={documento?.id === d.id} disabled={!d.disponible} onChange={() => cambiar({ idDocumentoTipo: d.id })} />
                  <span>
                    <span className="ope_opcionNombre">{d.nombre}</span>
                    <span className="inp_ayuda">
                      {d.disponible
                        ? d.esFiscal
                          ? `CAI vigente · quedan ${d.restantes}`
                          : 'Sin valor fiscal'
                        : !d.esFiscal
                          ? 'Sin numeración'
                          : !d.numeracionVigente
                            ? 'La caja no tiene un rango del SAR vigente'
                            : 'Faltan la razón social o el RTN del negocio (Parámetros)'}
                    </span>
                  </span>
                </label>
              ))}
            </fieldset>

            {documento?.esFiscal && (
              <div className="ope_formulario">
                <label className="inp_campo">
                  <span>
                    Nombre en la factura <span className="pro_opcional">(opcional)</span>
                  </span>
                  <input value={carrito.nombreCliente} onChange={(e) => cambiar({ nombreCliente: e.target.value })} maxLength={150} placeholder={cliente?.nombre} />
                </label>
                <label className="inp_campo">
                  <span>
                    RTN <span className="pro_opcional">(opcional)</span>
                  </span>
                  <input value={carrito.rtnCliente} onChange={(e) => cambiar({ rtnCliente: e.target.value })} inputMode="numeric" maxLength={16} placeholder="14 dígitos" />
                </label>
                <label className="pro_casilla">
                  <input type="checkbox" checked={Boolean(exonerada)} onChange={(e) => cambiar({ exonerada: e.target.checked ? { ordenCompraExenta: '', constanciaExonerado: '', registroSag: '' } : null })} />
                  <span>Venta exonerada del ISV</span>
                </label>
                {exonerada && (
                  <>
                    {[
                      ['ordenCompraExenta', 'Nº orden de compra exenta'],
                      ['constanciaExonerado', 'Nº constancia de registro de exonerado'],
                      ['registroSag', 'Nº registro SAG'],
                    ].map(([campo, texto]) => (
                      <label key={campo} className="inp_campo">
                        <span>{texto}</span>
                        <input value={exonerada[campo]} onChange={(e) => cambiar({ exonerada: { ...exonerada, [campo]: e.target.value } })} maxLength={40} />
                      </label>
                    ))}
                  </>
                )}
              </div>
            )}

            <dl className="ope_totales ope_ventaTotales">
              {totales.descuento > 0 && (
                <div>
                  <dt>Descuentos</dt>
                  <dd>{formatoDinero(totales.descuento)}</dd>
                </div>
              )}
              {totales.isv15 > 0 && (
                <div>
                  <dt>ISV 15 %</dt>
                  <dd>{formatoDinero(totales.isv15)}</dd>
                </div>
              )}
              {totales.isv18 > 0 && (
                <div>
                  <dt>ISV 18 %</dt>
                  <dd>{formatoDinero(totales.isv18)}</dd>
                </div>
              )}
              <div className="ope_ventaTotal">
                <dt>Total</dt>
                <dd>{formatoDinero(totales.total)}</dd>
              </div>
            </dl>
            <p className="inp_ayuda">
              {carrito.lineas.length} {carrito.lineas.length === 1 ? 'producto' : 'productos'}
              {parametros && !parametros.precioIncluyeIsv && ' · el ISV se suma al precio'}
            </p>

            <div className="ope_acciones ope_ventaAcciones">
              <button type="button" className="btn_secundario" onClick={vaciar} disabled={carrito.lineas.length === 0}>
                Vaciar
              </button>
              <button type="button" className="btn_primario ope_botonCobrar" onClick={() => setDialogo('cobrar')} disabled={!listo}>
                Cobrar {formatoDinero(totales.total)}
              </button>
            </div>
          </aside>
        </div>
      )}

      {punto && (
        <>
          <VentasCliente abierto={dialogo === 'cliente'} consumidorFinal={punto.consumidorFinal} alElegir={elegirCliente} alCerrar={() => setDialogo(null)} />
          {turno && documento && (
            <VentasCobrar
              abierto={dialogo === 'cobrar'}
              total={totales.total}
              cliente={cliente}
              formasPago={punto.formasPago}
              puedeCredito={tienePermiso('ventas.credito')}
              armarVenta={() => ({
                idCliente: cliente.id,
                idDocumentoTipo: documento.id,
                nombreCliente: documento.esFiscal ? carrito.nombreCliente : '',
                rtnCliente: documento.esFiscal ? carrito.rtnCliente : '',
                exonerada,
                lineas: carrito.lineas.map((l) => ({ idProducto: l.producto.id, cantidad: l.cantidad, descuento: l.descuento || 0 })),
              })}
              alVender={(venta) => {
                setCarrito({ ...CARRITO_VACIO });
                emitir('ventaCambiada', venta);
                emitir('turnoCambiado', venta);
              }}
              alCerrar={() => {
                setDialogo(null);
                buscadorRef.current?.enfocar();
              }}
            />
          )}
          <VentasImpresion abierto={dialogo === 'impresion'} alCerrar={() => setDialogo(null)} />
        </>
      )}
    </div>
  );
}

// Campo numérico que se edita como texto y avisa el número al salir (o con Enter).
function EntradaNumero({ valor, etiqueta, alCambiar, invalido = false, clase = '' }) {
  const [texto, setTexto] = useState(String(valor));
  const [previo, setPrevio] = useState(valor);
  if (valor !== previo) {
    setPrevio(valor);
    setTexto(String(valor));
  }
  const confirmar = () => {
    const n = leerNumero(texto);
    if (n === null || Number.isNaN(n) || n < 0) setTexto(String(valor));
    else if (n !== valor) alCambiar(n);
  };
  return (
    <input
      className={clase}
      inputMode="decimal"
      value={texto}
      aria-label={etiqueta}
      aria-invalid={invalido || undefined}
      onChange={(e) => setTexto(e.target.value)}
      onBlur={confirmar}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          confirmar();
        }
      }}
      autoComplete="off"
    />
  );
}
