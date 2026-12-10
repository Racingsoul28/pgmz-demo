import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useAuth } from '../auth/ctx_auth.jsx';
import { listarAuxiliares } from '../api/api_productosAuxiliares.js';
import { guardarPrecios, listarPrecios } from '../api/api_productosPrecios.js';
import DialogoConfirmar from '../components/cmp_dialogoConfirmar.jsx';
import { usePestana } from '../components/cmp_pestanas.jsx';
import { formatoDinero } from '../utl_formato.js';
import { emitir, escuchar } from '../utl_eventos.js';
import { margen, nombreCompleto, opcionesCategorias, textoMargen, validarPrecio } from '../utl_productos.js';
import { plural } from '../utl_productosAuxiliares.js';
import ProductosPreciosCopiar from './frm_productosPreciosCopiar.jsx';

const POR_PAGINA = 100;
const texto2 = (n) => (n === null || n === undefined ? '' : Number(n).toFixed(2));

// Pantalla «Precios por sucursal» (pestaña propia, dentro de Productos). Requiere productos.precios.
//   - Precios de los productos activos en una sucursal, con costo promedio y margen.
//   - «Comparar con» muestra el precio de otra sucursal y permite usarlo fila por fila.
//   - Los cambios se acumulan (aunque se cambie de página) y se guardan juntos, previa confirmación.
//   - «Copiar precios» copia de una sucursal a otra (frm_productosPreciosCopiar).
export default function ProductosPrecios() {
  const id = useId();
  const { usuario, tienePermiso } = useAuth();
  const puedeCambiar = tienePermiso('productos.precios');
  const pestana = usePestana();
  const [listas, setListas] = useState(null);
  const [filtros, setFiltros] = useState({ sucursal: usuario.sucursal.id, referencia: '', buscar: '', categoria: '', sinPrecio: false });
  const [buscarEscrito, setBuscarEscrito] = useState('');
  const [pagina, setPagina] = useState(1);
  const [datos, setDatos] = useState(null);
  const [cambios, setCambios] = useState({}); // { idProducto: { texto, anterior, producto } }
  const [errores, setErrores] = useState({});
  const [error, setError] = useState('');
  const [aviso, setAviso] = useState('');
  const [confirmar, setConfirmar] = useState(false);
  const [copiando, setCopiando] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [version, setVersion] = useState(0);
  const tablaRef = useRef(null);

  useEffect(() => {
    listarAuxiliares().then(setListas).catch(() => {});
  }, []);
  useEffect(() => escuchar('auxiliaresProductosGuardados', setListas), []);

  useEffect(() => {
    const t = setTimeout(() => {
      setFiltros((f) => (f.buscar === buscarEscrito.trim() ? f : { ...f, buscar: buscarEscrito.trim() }));
      setPagina(1);
    }, 300);
    return () => clearTimeout(t);
  }, [buscarEscrito]);

  useEffect(() => {
    let vigente = true;
    listarPrecios({ ...filtros, sinPrecio: filtros.sinPrecio ? '1' : '', pagina, porPagina: POR_PAGINA })
      .then((d) => {
        if (!vigente) return;
        setDatos(d);
        setError('');
      })
      .catch((e) => vigente && setError(e.message));
    return () => {
      vigente = false;
    };
  }, [filtros, pagina, version]);

  // Precios guardados en otra pantalla (pestaña de un producto): se recarga si no hay cambios aquí.
  const pendientes = Object.keys(cambios).length;
  const pendientesRef = useRef(pendientes);
  pendientesRef.current = pendientes;
  useEffect(() => {
    const recargar = () => pendientesRef.current === 0 && setVersion((v) => v + 1);
    const dejar = [escuchar('productoGuardado', recargar), escuchar('preciosGuardados', recargar)];
    return () => dejar.forEach((fn) => fn());
  }, []);

  useEffect(() => {
    pestana?.ponerCambiosPendientes(pendientes > 0);
  }, [pendientes, pestana]);

  const sucursal = datos?.sucursales.find((s) => s.id === datos.idSucursal);
  const referencia = datos?.sucursales.find((s) => s.id === datos.idReferencia);
  const sucursalesActivas = datos?.sucursales.filter((s) => s.activo || s.id === filtros.sucursal) ?? [];

  function cambiarFiltro(campo, valor) {
    setFiltros((f) => ({ ...f, [campo]: valor }));
    setPagina(1);
  }

  function escribir(p, valor) {
    const limpio = valor.replace(',', '.');
    setAviso('');
    setErrores(({ [p.id]: _q, ...r }) => r);
    setCambios((c) => {
      const { [p.id]: anterior, ...resto } = c;
      // Si vuelve al precio guardado, deja de contar como cambio.
      if (limpio.trim() === texto2(p.precio)) return resto;
      return { ...resto, [p.id]: { texto: limpio, anterior: anterior?.anterior !== undefined ? anterior.anterior : p.precio, producto: p } };
    });
  }

  function revisar(p) {
    const c = cambios[p.id];
    if (!c) return;
    const problema = validarPrecio(c.texto.trim());
    if (problema) setErrores((e) => ({ ...e, [p.id]: problema }));
  }

  const lista = useMemo(() => Object.entries(cambios).map(([idProducto, c]) => ({ idProducto: Number(idProducto), ...c })), [cambios]);

  function intentarGuardar() {
    const errs = {};
    for (const c of lista) {
      const problema = validarPrecio(c.texto.trim());
      if (problema) errs[c.idProducto] = problema;
    }
    setErrores(errs);
    if (Object.keys(errs).length) {
      setError(Object.keys(errs).length === 1 ? 'Corrige el precio marcado.' : `Corrige los ${Object.keys(errs).length} precios marcados.`);
      requestAnimationFrame(() => tablaRef.current?.querySelector('input[aria-invalid="true"]')?.focus());
      return;
    }
    setError('');
    setConfirmar(true);
  }

  async function guardar() {
    setGuardando(true);
    try {
      const r = await guardarPrecios(
        datos.idSucursal,
        lista.map((c) => ({ idProducto: c.idProducto, precio: c.texto.trim(), anterior: c.anterior })),
      );
      setCambios({});
      setErrores({});
      setAviso(`Se guardaron ${plural(r.guardados, 'precio', 'precios')} en ${sucursal.nombre}.`);
      emitir('preciosGuardados', r.precios.map((p) => p.idProducto));
      setVersion((v) => v + 1);
    } catch (err) {
      if (err.codigo === 'conflicto') {
        // Se actualiza el «anterior» de los que cambió otra persona; los cambios escritos se conservan.
        const actuales = new Map(err.detalles.actuales.map((a) => [a.idProducto, a.precio]));
        setCambios((c) =>
          Object.fromEntries(
            Object.entries(c).map(([k, v]) => [k, actuales.has(Number(k)) ? { ...v, anterior: actuales.get(Number(k)), producto: { ...v.producto, precio: actuales.get(Number(k)) } } : v]),
          ),
        );
        setErrores(Object.fromEntries([...actuales].map(([k, precio]) => [k, `Otra persona lo cambió a ${precio === null ? 'sin precio' : formatoDinero(precio)}. Revisa y vuelve a guardar.`])));
        setVersion((v) => v + 1);
      } else if (err.detalles?.campos) setErrores(err.detalles.campos);
      setError(err.message);
    } finally {
      setGuardando(false);
      setConfirmar(false);
    }
  }

  function copiado(r) {
    setCopiando(false);
    setAviso(`Se copiaron ${plural(r.productos, 'precio', 'precios')}.`);
    emitir('preciosGuardados', []);
    setVersion((v) => v + 1);
  }

  const productos = datos?.productos ?? [];
  const paginas = datos ? Math.max(1, Math.ceil(datos.total / datos.porPagina)) : 1;

  return (
    <div className="pro_pantalla">
      <header className="pro_cabecera">
        <div>
          <h1 className="gen_tituloPagina">Precios por sucursal</h1>
          <p className="gen_textoSecundario pro_resumen">
            {datos
              ? `${sucursal?.nombre ?? ''} · ${datos.sinPrecio === 0 ? 'todos los productos activos tienen precio' : `${plural(datos.sinPrecio, 'producto activo', 'productos activos')} sin precio`}`
              : 'Cargando…'}
          </p>
        </div>
        {puedeCambiar && datos && datos.sucursales.filter((s) => s.activo).length > 1 && (
          <button type="button" className="btn_secundario" onClick={() => setCopiando(true)} disabled={pendientes > 0}>
            Copiar precios entre sucursales
          </button>
        )}
      </header>

      {error && (
        <p className="inp_error" role="alert">
          {error}
        </p>
      )}
      {aviso && (
        <p className="gen_aviso" role="status">
          {aviso}
        </p>
      )}

      {!puedeCambiar && <p className="gen_aviso">Puedes consultar los precios, pero no cambiarlos.</p>}

      <section className="lay_tarjeta pro_listado" aria-label="Precios">
        <div className="pro_filtros pro_filtrosPrecios">
          <label className="inp_campo">
            <span>Sucursal</span>
            <select value={filtros.sucursal} onChange={(e) => cambiarFiltro('sucursal', Number(e.target.value))} disabled={pendientes > 0}>
              {sucursalesActivas.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.nombre}
                </option>
              ))}
            </select>
            {pendientes > 0 && <span className="inp_ayuda">Guarda o descarta los cambios para cambiar de sucursal.</span>}
          </label>
          {datos && datos.sucursales.length > 1 && (
            <label className="inp_campo">
              <span>Comparar con</span>
              <select value={filtros.referencia} onChange={(e) => cambiarFiltro('referencia', e.target.value ? Number(e.target.value) : '')}>
                <option value="">Ninguna</option>
                {datos.sucursales
                  .filter((s) => s.id !== datos.idSucursal)
                  .map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.nombre}
                      {!s.activo ? ' (inactiva)' : ''}
                    </option>
                  ))}
              </select>
            </label>
          )}
          <label className="inp_campo pro_filtroBuscar">
            <span>Buscar</span>
            <input
              type="search"
              value={buscarEscrito}
              onChange={(e) => setBuscarEscrito(e.target.value)}
              placeholder="Nombre, código o código de barras"
              maxLength={80}
              autoComplete="off"
            />
          </label>
          <label className="inp_campo">
            <span>Categoría</span>
            <select value={filtros.categoria} onChange={(e) => cambiarFiltro('categoria', e.target.value)}>
              <option value="">Todas</option>
              {listas &&
                opcionesCategorias(listas.categorias, filtros.categoria).map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.texto}
                  </option>
                ))}
            </select>
          </label>
          <label className="pro_casilla pro_filtroCasilla">
            <input type="checkbox" checked={filtros.sinPrecio} onChange={(e) => cambiarFiltro('sinPrecio', e.target.checked)} />
            <span>Solo sin precio</span>
          </label>
        </div>

        {datos &&
          (productos.length === 0 ? (
            <p className="lay_tarjetaVacio">
              {filtros.buscar || filtros.categoria || filtros.sinPrecio ? 'Ningún producto coincide con los filtros.' : 'No hay productos activos.'}
            </p>
          ) : (
            <>
              <div className="pro_tablaContenedor" ref={tablaRef}>
                <table className="tbl_datos pro_tabla pro_tablaPrecios">
                  <thead>
                    <tr>
                      <th scope="col">Producto</th>
                      {referencia && (
                        <th scope="col" className="tbl_numero">
                          {referencia.nombre}
                        </th>
                      )}
                      <th scope="col" className="tbl_numero tbl_ocultarMovil">
                        Costo prom.
                      </th>
                      <th scope="col" className="tbl_numero">
                        Precio actual
                      </th>
                      <th scope="col" className="tbl_numero">
                        Nuevo precio
                      </th>
                      <th scope="col" className="tbl_numero tbl_ocultarMovil">
                        Margen
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {productos.map((p) => {
                      const c = cambios[p.id];
                      const valor = c ? c.texto : texto2(p.precio);
                      const nuevo = c && !validarPrecio(c.texto.trim()) ? Number(c.texto) : p.precio;
                      const m = margen(nuevo, p.costoPromedio, p.porcentajeImpuesto);
                      const usarReferencia = referencia && p.precioReferencia !== null && p.precioReferencia !== nuevo;
                      return (
                        <tr key={p.id} className={c ? 'pro_filaCambiada' : undefined}>
                          <td>
                            <span className="pro_nombre">{nombreCompleto(p)}</span>
                            <span className="pro_detalle">
                              <span className="pro_mono">{p.codigo}</span>
                              {p.marca && ` · ${p.marca}`} · {p.categoriaPadre ? `${p.categoriaPadre} › ${p.categoria}` : p.categoria}
                            </span>
                          </td>
                          {referencia && (
                            <td className="tbl_numero">
                              {p.precioReferencia !== null ? formatoDinero(p.precioReferencia) : <span className="pro_sinDato">—</span>}
                              {usarReferencia && puedeCambiar && (
                                <button type="button" className="btn_enlace pro_usar" onClick={() => escribir(p, texto2(p.precioReferencia))}>
                                  Usar
                                </button>
                              )}
                            </td>
                          )}
                          <td className="tbl_numero tbl_ocultarMovil">{p.costoPromedio > 0 ? formatoDinero(p.costoPromedio) : <span className="pro_sinDato">—</span>}</td>
                          <td className="tbl_numero">{p.precio !== null ? formatoDinero(p.precio) : <span className="pro_sinDato">Sin precio</span>}</td>
                          <td className="tbl_numero">
                            <label className="inp_campo pro_campoPrecio">
                              <span className="gen_soloLectores">Nuevo precio de {nombreCompleto(p)}</span>
                              <input
                                value={valor}
                                onChange={(e) => escribir(p, e.target.value)}
                                onBlur={() => revisar(p)}
                                inputMode="decimal"
                                maxLength={12}
                                placeholder="0.00"
                                disabled={guardando || !puedeCambiar}
                                {...(errores[p.id] ? { 'aria-invalid': 'true', 'aria-describedby': `${id}-e${p.id}` } : {})}
                              />
                            </label>
                            {errores[p.id] && (
                              <span id={`${id}-e${p.id}`} className="inp_errorCampo pro_errorPrecio">
                                {errores[p.id]}
                              </span>
                            )}
                          </td>
                          <td className={`tbl_numero tbl_ocultarMovil${m !== null && m < 0 ? ' pro_margenNegativo' : ''}`}>{m !== null ? textoMargen(m) : <span className="pro_sinDato">—</span>}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <nav className="pro_paginacion" aria-label="Páginas de la lista">
                <span className="gen_textoSecundario">
                  {(datos.pagina - 1) * datos.porPagina + 1}–{Math.min(datos.total, datos.pagina * datos.porPagina)} de {datos.total}
                </span>
                {paginas > 1 && (
                  <span className="pro_paginas">
                    <button type="button" className="btn_secundario pro_boton" disabled={pagina <= 1} onClick={() => setPagina((n) => n - 1)}>
                      Anterior
                    </button>
                    <span>
                      Página {pagina} de {paginas}
                    </span>
                    <button type="button" className="btn_secundario pro_boton" disabled={pagina >= paginas} onClick={() => setPagina((n) => n + 1)}>
                      Siguiente
                    </button>
                  </span>
                )}
              </nav>
            </>
          ))}
      </section>

      {puedeCambiar && (
        <div className={`pro_barraGuardar${pendientes > 0 ? ' pro_barraActiva' : ''}`} role="region" aria-label="Cambios de precios">
          <span>{pendientes > 0 ? `${plural(pendientes, 'precio cambiado', 'precios cambiados')} sin guardar` : 'Sin cambios'}</span>
          <span className="pro_paginas">
            <button
              type="button"
              className="btn_secundario"
              disabled={pendientes === 0 || guardando}
              onClick={() => {
                setCambios({});
                setErrores({});
                setError('');
              }}
            >
              Descartar
            </button>
            <button type="button" className="btn_primario" disabled={pendientes === 0 || guardando} onClick={intentarGuardar}>
              {guardando ? 'Guardando…' : 'Guardar precios'}
            </button>
          </span>
        </div>
      )}

      <DialogoConfirmar
        abierto={confirmar}
        titulo={`¿Guardar ${plural(pendientes, 'precio', 'precios')} en ${sucursal?.nombre ?? ''}?`}
        textoConfirmar="Guardar precios"
        ocupado={guardando}
        alConfirmar={guardar}
        alCancelar={() => setConfirmar(false)}
      >
        <p>Los precios nuevos rigen desde ya para las ventas de esta sucursal. El anterior queda en el historial.</p>
        <ul className="pro_resumenCambios">
          {lista.slice(0, 12).map((c) => (
            <li key={c.idProducto}>
              <span>{nombreCompleto(c.producto)}</span>
              <span className="pro_mono">
                {c.anterior === null ? 'Sin precio' : formatoDinero(c.anterior)} → {formatoDinero(Number(c.texto))}
              </span>
            </li>
          ))}
          {lista.length > 12 && <li>… y {lista.length - 12} más.</li>}
        </ul>
      </DialogoConfirmar>

      {datos && copiando && (
        <ProductosPreciosCopiar
          sucursales={datos.sucursales}
          idDestino={datos.idSucursal}
          listas={listas}
          alCopiar={copiado}
          alCerrar={() => setCopiando(false)}
        />
      )}
    </div>
  );
}
