import { useEffect, useId, useMemo, useState } from 'react';
import { listarProductos } from '../api/api_productos.js';
import { asignarProducto, editarAsignacion, quitarAsignacion } from '../api/api_proveedores.js';
import DialogoConfirmar from '../components/cmp_dialogoConfirmar.jsx';
import { formatoDinero, formatoFechaCorta } from '../utl_formato.js';
import { nombreCompleto } from '../utl_productos.js';
import { plural } from '../utl_productosAuxiliares.js';

const normal = (t) => String(t ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

// Tarjeta «Productos que surte» de la pestaña de un proveedor (frm_proveedoresEditar).
// Cada cambio se guarda al momento. «Su código» es como el proveedor llama al producto en sus
// facturas; el preferido es a quien se le pide primero (un producto tiene a lo sumo uno).
// Último costo y última compra los registran las compras. Un producto que ya tiene compras con
// este proveedor no se quita de la lista: solo se inactiva (una compra nueva lo vuelve a activar).
//   proveedor  → con listaProductos
//   editable   → con proveedores.editar (y el proveedor activo)
//   puedeBuscar → con productos.ver (para buscar productos que agregar)
//   alGuardar(productos, texto del aviso)
export default function ProveedorProductos({ proveedor, editable, puedeBuscar, alGuardar }) {
  const id = useId();
  const productos = proveedor.listaProductos;
  const [filtro, setFiltro] = useState('');
  const [buscar, setBuscar] = useState('');
  const [resultados, setResultados] = useState(null);
  const [elegido, setElegido] = useState(null); // { producto, codigoProveedor, esPreferido }
  const [editando, setEditando] = useState(null); // { idProducto, codigoProveedor }
  const [porQuitar, setPorQuitar] = useState(null);
  const [ocupado, setOcupado] = useState(false);
  const [mensaje, setMensaje] = useState('');
  const [errorCodigo, setErrorCodigo] = useState('');

  // Búsqueda de productos para agregar (300 ms después de dejar de escribir).
  useEffect(() => {
    const termino = buscar.trim();
    if (termino.length < 2) {
      setResultados(null);
      return;
    }
    let vigente = true;
    const t = setTimeout(() => {
      listarProductos({ buscar: termino, estado: 'activos', porPagina: 8 })
        .then((r) => vigente && setResultados(r.productos))
        .catch((e) => vigente && setMensaje(e.message));
    }, 300);
    return () => {
      vigente = false;
      clearTimeout(t);
    };
  }, [buscar]);

  const visibles = useMemo(() => {
    const t = normal(filtro.trim());
    if (!t) return productos;
    return productos.filter((p) => [p.nombre, p.presentacion, p.codigo, p.codigoProveedor].some((x) => normal(x).includes(t)));
  }, [productos, filtro]);

  async function ejecutar(accion, texto) {
    setOcupado(true);
    setMensaje('');
    try {
      const r = await accion();
      alGuardar(r.productos, r.preferidoAnterior ? `${texto} Ya no es el preferido de «${r.preferidoAnterior}».` : texto);
      return true;
    } catch (err) {
      setMensaje(err.message);
      return false;
    } finally {
      setOcupado(false);
    }
  }

  const revisarCodigo = (v) => (v.trim().length > 50 ? 'El código no puede pasar de 50 caracteres.' : '');

  async function agregar(e) {
    e.preventDefault();
    const problema = revisarCodigo(elegido.codigoProveedor);
    if (problema) return setErrorCodigo(problema);
    const { producto, codigoProveedor, esPreferido } = elegido;
    const ok = await ejecutar(
      () => asignarProducto(proveedor.id, { idProducto: producto.id, codigoProveedor: codigoProveedor.trim(), esPreferido }),
      `Se agregó «${nombreCompleto(producto)}».`,
    );
    if (ok) {
      setElegido(null);
      setBuscar('');
      setResultados(null);
    }
  }

  async function guardarCodigo(p) {
    const problema = revisarCodigo(editando.codigoProveedor);
    if (problema) return setErrorCodigo(problema);
    const codigo = editando.codigoProveedor.trim();
    if (codigo === p.codigoProveedor) return setEditando(null);
    const ok = await ejecutar(
      () => editarAsignacion(proveedor.id, p.id, { codigoProveedor: codigo, esPreferido: p.esPreferido }),
      `Se guardó el código del proveedor para «${nombreCompleto(p)}».`,
    );
    if (ok) setEditando(null);
  }

  const cambiarPreferido = (p, esPreferido) =>
    ejecutar(
      () => editarAsignacion(proveedor.id, p.id, { codigoProveedor: p.codigoProveedor, esPreferido }),
      esPreferido ? `${proveedor.nombre} es ahora el proveedor preferido de «${nombreCompleto(p)}».` : `«${nombreCompleto(p)}» ya no tiene proveedor preferido.`,
    );

  // Activa o inactiva el producto en la lista (los que ya tienen compras no se quitan).
  const cambiarEnLista = (p, activo) =>
    ejecutar(
      () => editarAsignacion(proveedor.id, p.id, { codigoProveedor: p.codigoProveedor, esPreferido: activo && p.esPreferido, activo }),
      activo ? `«${nombreCompleto(p)}» vuelve a estar en la lista.` : `«${nombreCompleto(p)}» quedó inactivo en la lista.`,
    );

  async function quitar() {
    const p = porQuitar;
    if (p.compras > 0) await cambiarEnLista(p, false);
    else await ejecutar(() => quitarAsignacion(proveedor.id, p.id), `Se quitó «${nombreCompleto(p)}» de la lista.`);
    setPorQuitar(null);
  }

  const asignados = new Set(productos.map((p) => p.id));
  const vigente = (p) => p.activo && p.enLista;
  const activos = productos.filter(vigente).length;

  return (
    <section className="lay_tarjeta prv_productos" aria-labelledby={`${id}-titulo`}>
      <div className="lay_tarjetaCabecera">
        <h2 id={`${id}-titulo`}>Productos que surte</h2>
        <p>
          {productos.length
            ? `${plural(activos, 'producto activo', 'productos activos')}${productos.length > activos ? ` · ${productos.length - activos} inactivos` : ''}. `
            : ''}
          El preferido es a quien se le pide primero; el último costo lo registran las compras.
        </p>
      </div>
      {mensaje && (
        <p className="inp_error pro_mensajeTarjeta" role="alert">
          {mensaje}
        </p>
      )}

      {editable && puedeBuscar && (
        <div className="prv_agregar">
          {!elegido ? (
            <>
              <label className="inp_campo prv_buscarProducto">
                <span>Agregar producto</span>
                <input
                  type="search"
                  value={buscar}
                  onChange={(e) => setBuscar(e.target.value)}
                  placeholder="Busca por nombre, código o código de barras"
                  maxLength={80}
                  autoComplete="off"
                  disabled={ocupado}
                />
              </label>
              {resultados &&
                (resultados.length === 0 ? (
                  <p className="inp_ayuda">Ningún producto activo coincide con «{buscar.trim()}».</p>
                ) : (
                  <ul className="prv_resultados" aria-label="Productos encontrados">
                    {resultados.map((r) => (
                      <li key={r.id}>
                        <span>
                          <span className="pro_nombre">{nombreCompleto(r)}</span>
                          <span className="pro_detalle">
                            <span className="pro_mono">{r.codigo}</span>
                            {r.marca && ` · ${r.marca.nombre}`}
                          </span>
                        </span>
                        {asignados.has(r.id) ? (
                          <span className="pro_sinDato">Ya está en la lista</span>
                        ) : (
                          <button
                            type="button"
                            className="btn_secundario pro_boton"
                            onClick={() => {
                              setErrorCodigo('');
                              setElegido({ producto: r, codigoProveedor: '', esPreferido: false });
                            }}
                            aria-label={`Elegir ${nombreCompleto(r)}`}
                          >
                            Elegir
                          </button>
                        )}
                      </li>
                    ))}
                  </ul>
                ))}
            </>
          ) : (
            <form className="prv_elegido" onSubmit={agregar} noValidate>
              <p className="prv_elegidoNombre">
                <span className="pro_nombre">{nombreCompleto(elegido.producto)}</span>{' '}
                <span className="pro_mono pro_detalle prv_enLinea">{elegido.producto.codigo}</span>
              </p>
              <div className="prv_elegidoCampos">
                <label className="inp_campo">
                  <span>
                    Su código <span className="pro_opcional">(opcional)</span>
                  </span>
                  <input
                    name="codigoProveedor"
                    value={elegido.codigoProveedor}
                    onChange={(e) => {
                      setErrorCodigo('');
                      setElegido((x) => ({ ...x, codigoProveedor: e.target.value }));
                    }}
                    maxLength={50}
                    autoComplete="off"
                    autoFocus
                    placeholder="Como sale en sus facturas"
                    disabled={ocupado}
                    {...(errorCodigo ? { 'aria-invalid': 'true', 'aria-describedby': `${id}-codigo-error` } : {})}
                  />
                </label>
                <label className="pro_casilla">
                  <input
                    type="checkbox"
                    checked={elegido.esPreferido}
                    onChange={(e) => setElegido((x) => ({ ...x, esPreferido: e.target.checked }))}
                    disabled={ocupado}
                  />
                  <span>Proveedor preferido</span>
                </label>
                <button type="submit" className="btn_primario" disabled={ocupado}>
                  {ocupado ? 'Agregando…' : 'Agregar'}
                </button>
                <button type="button" className="btn_enlace" onClick={() => setElegido(null)} disabled={ocupado}>
                  Cancelar
                </button>
              </div>
              {errorCodigo && (
                <span id={`${id}-codigo-error`} className="inp_errorCampo">
                  {errorCodigo}
                </span>
              )}
            </form>
          )}
        </div>
      )}

      {productos.length > 10 && (
        <div className="prv_filtroLista">
          <label className="inp_campo">
            <span>Filtrar la lista</span>
            <input type="search" value={filtro} onChange={(e) => setFiltro(e.target.value)} maxLength={80} autoComplete="off" placeholder="Nombre o código" />
          </label>
        </div>
      )}

      {productos.length === 0 ? (
        <p className="lay_tarjetaVacio">
          Todavía no tiene productos asignados.{editable && puedeBuscar ? ' Búscalos arriba para agregarlos.' : ''}
        </p>
      ) : visibles.length === 0 ? (
        <p className="lay_tarjetaVacio">Ningún producto de la lista coincide con «{filtro.trim()}».</p>
      ) : (
        <div className="pro_tablaContenedor">
          <table className="tbl_datos pro_tabla">
            <thead>
              <tr>
                <th scope="col">Producto</th>
                <th scope="col">Su código</th>
                <th scope="col" className="tbl_numero tbl_ocultarMovil">
                  Último costo
                </th>
                <th scope="col" className="tbl_ocultarMovil">
                  Preferido
                </th>
                {editable && (
                  <th scope="col">
                    <span className="gen_soloLectores">Acciones</span>
                  </th>
                )}
              </tr>
            </thead>
            <tbody>
              {visibles.map((p) => (
                <tr key={p.id} className={vigente(p) ? undefined : 'pro_filaInactiva'}>
                  <td>
                    <span className="pro_nombre">{nombreCompleto(p)}</span>
                    <span className="pro_detalle">
                      <span className="pro_mono">{p.codigo}</span> · {p.unidad}
                      {!p.activo ? ' · Producto inactivo' : !p.enLista && ' · Ya no lo surte'}
                    </span>
                  </td>
                  <td>
                    {editando?.idProducto === p.id ? (
                      <span className="pro_factorEdicion">
                        <label className="inp_campo">
                          <span className="gen_soloLectores">Código del proveedor para {nombreCompleto(p)}</span>
                          <input
                            value={editando.codigoProveedor}
                            onChange={(e) => {
                              setErrorCodigo('');
                              setEditando({ idProducto: p.id, codigoProveedor: e.target.value });
                            }}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                guardarCodigo(p);
                              }
                              if (e.key === 'Escape') {
                                e.preventDefault();
                                setEditando(null);
                              }
                            }}
                            maxLength={50}
                            autoFocus
                            disabled={ocupado}
                            className="prv_campoCodigo"
                            {...(errorCodigo ? { 'aria-invalid': 'true' } : {})}
                          />
                        </label>
                        <button type="button" className="btn_secundario pro_boton" onClick={() => guardarCodigo(p)} disabled={ocupado}>
                          Guardar
                        </button>
                        <button type="button" className="btn_enlace" onClick={() => setEditando(null)} disabled={ocupado}>
                          Cancelar
                        </button>
                      </span>
                    ) : p.codigoProveedor ? (
                      <span className="pro_mono">{p.codigoProveedor}</span>
                    ) : (
                      <span className="pro_sinDato">—</span>
                    )}
                    {editando?.idProducto === p.id && errorCodigo && <span className="inp_errorCampo">{errorCodigo}</span>}
                  </td>
                  <td className="tbl_numero tbl_ocultarMovil">
                    {p.ultimoCosto !== null ? (
                      <>
                        {formatoDinero(p.ultimoCosto)}
                        {p.ultimaCompra && <span className="pro_detalle">{formatoFechaCorta(p.ultimaCompra)}</span>}
                      </>
                    ) : (
                      <span className="pro_sinDato">Sin compras</span>
                    )}
                  </td>
                  <td className="tbl_ocultarMovil">
                    {p.esPreferido ? (
                      <span className="pro_etiqueta pro_etiquetaPrincipal">Preferido</span>
                    ) : p.otroPreferido ? (
                      <span className="pro_detalle">Preferido: {p.otroPreferido}</span>
                    ) : (
                      <span className="pro_sinDato">—</span>
                    )}
                  </td>
                  {editable && (
                    <td className="prv_accionesProducto">
                      {editando?.idProducto !== p.id && (
                        <button
                          type="button"
                          className="btn_enlace"
                          onClick={() => {
                            setErrorCodigo('');
                            setEditando({ idProducto: p.id, codigoProveedor: p.codigoProveedor });
                          }}
                          disabled={ocupado}
                          aria-label={`Cambiar el código del proveedor para ${nombreCompleto(p)}`}
                        >
                          Su código
                        </button>
                      )}
                      {p.esPreferido ? (
                        <button type="button" className="btn_enlace" onClick={() => cambiarPreferido(p, false)} disabled={ocupado} aria-label={`Quitar preferido de ${nombreCompleto(p)}`}>
                          Quitar preferido
                        </button>
                      ) : (
                        vigente(p) && (
                          <button type="button" className="btn_enlace" onClick={() => cambiarPreferido(p, true)} disabled={ocupado} aria-label={`Hacer preferido para ${nombreCompleto(p)}`}>
                            Hacer preferido
                          </button>
                        )
                      )}
                      {p.compras === 0 || p.enLista ? (
                        <button
                          type="button"
                          className="btn_enlace pro_quitar"
                          onClick={() => setPorQuitar(p)}
                          disabled={ocupado}
                          aria-label={`${p.compras === 0 ? 'Quitar' : 'Inactivar'} ${nombreCompleto(p)}`}
                        >
                          {p.compras === 0 ? 'Quitar' : 'Inactivar'}
                        </button>
                      ) : (
                        <button type="button" className="btn_enlace" onClick={() => cambiarEnLista(p, true)} disabled={ocupado} aria-label={`Activar ${nombreCompleto(p)}`}>
                          Activar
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

      <DialogoConfirmar
        abierto={porQuitar !== null}
        titulo={`¿${porQuitar?.compras > 0 ? 'Inactivar' : 'Quitar'} «${porQuitar ? nombreCompleto(porQuitar) : ''}» de ${proveedor.nombre}?`}
        textoConfirmar={porQuitar?.compras > 0 ? 'Inactivar en la lista' : 'Quitar de la lista'}
        peligroso
        ocupado={ocupado}
        alConfirmar={quitar}
        alCancelar={() => setPorQuitar(null)}
      >
        {porQuitar?.compras > 0 ? (
          <p>
            Tiene {plural(porQuitar.compras, 'compra registrada', 'compras registradas')} con este proveedor, por eso no se quita: queda inactivo y
            conserva su último costo. Una compra nueva lo vuelve a activar.
          </p>
        ) : (
          <p>Ya no aparecerá como producto de este proveedor.</p>
        )}
        {porQuitar?.esPreferido && <p>Es su proveedor preferido: el producto quedará sin preferido.</p>}
      </DialogoConfirmar>
    </section>
  );
}
