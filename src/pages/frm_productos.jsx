import { useEffect, useId, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { useAuth } from '../auth/ctx_auth.jsx';
import { listarProductos } from '../api/api_productos.js';
import { listarAuxiliares } from '../api/api_productosAuxiliares.js';
import { formatoDinero } from '../utl_formato.js';
import { emitir, escuchar } from '../utl_eventos.js';
import { nombreCompleto, opcionesCategorias, textoCantidad } from '../utl_productos.js';
import { plural } from '../utl_productosAuxiliares.js';
import ProductoAgregar from './frm_productosAgregar.jsx';
import ProductosAuxiliares from './frm_productosAuxiliares.jsx';

const POR_PAGINA = 50;

// Pantalla del aplicativo Productos (módulo Catálogos).
//   - Lista paginada con búsqueda (nombre, código interno o código de barras: sirve el lector),
//     filtros por categoría, marca y estado. Precio y existencia son los de la sucursal de la sesión.
//   - Con productos.editar: «Agregar producto» (ventana) y «Editar» (pestaña propia); sin él, «Ver».
//   - Sección «Categorías, marcas y unidades» (frm_productosAuxiliares).
export default function Productos() {
  const id = useId();
  const { usuario, tienePermiso } = useAuth();
  const navegar = useNavigate();
  const puedeEditar = tienePermiso('productos.editar');
  const puedePrecios = tienePermiso('productos.precios');
  const buscarRef = useRef(null);

  const [listas, setListas] = useState(null);
  const [filtros, setFiltros] = useState({ buscar: '', categoria: '', marca: '', estado: 'activos' });
  const [buscarEscrito, setBuscarEscrito] = useState('');
  const [pagina, setPagina] = useState(1);
  const [resultado, setResultado] = useState(null);
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState('');
  const [aviso, setAviso] = useState('');
  const [agregando, setAgregando] = useState(false);
  const [version, setVersion] = useState(0); // sube para forzar una recarga

  useEffect(() => {
    listarAuxiliares()
      .then(setListas)
      .catch((e) => setError(e.message));
  }, []);
  useEffect(() => escuchar('auxiliaresProductosGuardados', setListas), []);

  // La búsqueda se aplica 300 ms después de dejar de escribir.
  useEffect(() => {
    const t = setTimeout(() => {
      setFiltros((f) => (f.buscar === buscarEscrito.trim() ? f : { ...f, buscar: buscarEscrito.trim() }));
      setPagina(1);
    }, 300);
    return () => clearTimeout(t);
  }, [buscarEscrito]);

  useEffect(() => {
    let vigente = true;
    setCargando(true);
    listarProductos({ ...filtros, pagina, porPagina: POR_PAGINA })
      .then((r) => {
        if (!vigente) return;
        setResultado(r);
        setError('');
      })
      .catch((e) => vigente && setError(e.message))
      .finally(() => vigente && setCargando(false));
    return () => {
      vigente = false;
    };
  }, [filtros, pagina, version]);

  // Guardado en su pestaña o en el alta: se recarga la página actual.
  useEffect(() => {
    const recargar = () => setVersion((v) => v + 1);
    const dejar = [escuchar('productoGuardado', recargar), escuchar('preciosGuardados', recargar)];
    return () => dejar.forEach((fn) => fn());
  }, []);

  function cambiarFiltro(campo, valor) {
    setFiltros((f) => ({ ...f, [campo]: valor }));
    setPagina(1);
  }

  const abrir = (p) => navegar(`/productos/editar/${p.id}`);

  // Enter en la búsqueda (o el lector de códigos): si hay un solo resultado, se abre.
  async function buscarAhora(e) {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const termino = buscarEscrito.trim();
    if (!termino) return;
    try {
      const r = await listarProductos({ ...filtros, buscar: termino, pagina: 1, porPagina: POR_PAGINA });
      setFiltros((f) => ({ ...f, buscar: termino }));
      setPagina(1);
      setResultado(r);
      if (r.productos.length === 1) abrir(r.productos[0]);
    } catch (err) {
      setError(err.message);
    }
  }

  function productoAgregado(p, { seguir }) {
    emitir('productoGuardado', p);
    if (!seguir) {
      setAgregando(false);
      setAviso(`Se agregó ${p.codigo} «${nombreCompleto(p)}».`);
    }
  }

  const productos = resultado?.productos ?? [];
  const paginas = resultado ? Math.max(1, Math.ceil(resultado.total / resultado.porPagina)) : 1;
  const hayFiltros = filtros.buscar || filtros.categoria || filtros.marca || filtros.estado !== 'activos';
  const desde = resultado && resultado.total > 0 ? (resultado.pagina - 1) * resultado.porPagina + 1 : 0;
  const hasta = resultado ? Math.min(resultado.total, resultado.pagina * resultado.porPagina) : 0;

  return (
    <div className="pro_pantalla">
      <header className="pro_cabecera">
        <div>
          <h1 className="gen_tituloPagina">Productos</h1>
          <p className="gen_textoSecundario pro_resumen">
            {resultado
              ? `${plural(resultado.totales.activos, 'producto activo', 'productos activos')}` +
                (resultado.totales.total !== resultado.totales.activos
                  ? ` · ${resultado.totales.total - resultado.totales.activos} inactivos`
                  : '') +
                ` · Precios y existencias de ${usuario.sucursal.nombre}`
              : 'Cargando…'}
          </p>
        </div>
        <div className="pro_botonesCabecera">
          {puedePrecios && (
            <button type="button" className="btn_secundario" onClick={() => navegar('/productos/precios')}>
              Precios por sucursal
            </button>
          )}
          {puedeEditar && (
            <button
              type="button"
              className="btn_primario"
              disabled={!listas}
              onClick={() => {
                setAviso('');
                setAgregando(true);
              }}
            >
              Agregar producto
            </button>
          )}
        </div>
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

      <section className="lay_tarjeta pro_listado" aria-label="Lista de productos">
        <div className="pro_filtros">
          <label className="inp_campo pro_filtroBuscar">
            <span>Buscar</span>
            <input
              ref={buscarRef}
              type="search"
              value={buscarEscrito}
              onChange={(e) => setBuscarEscrito(e.target.value)}
              onKeyDown={buscarAhora}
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
          <label className="inp_campo">
            <span>Marca</span>
            <select value={filtros.marca} onChange={(e) => cambiarFiltro('marca', e.target.value)}>
              <option value="">Todas</option>
              {listas?.marcas.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.nombre}
                  {!m.activo ? ' (inactiva)' : ''}
                </option>
              ))}
            </select>
          </label>
          <label className="inp_campo">
            <span>Estado</span>
            <select value={filtros.estado} onChange={(e) => cambiarFiltro('estado', e.target.value)}>
              <option value="activos">Activos</option>
              <option value="inactivos">Inactivos</option>
              <option value="todos">Todos</option>
            </select>
          </label>
          {hayFiltros && (
            <button
              type="button"
              className="btn_enlace pro_limpiar"
              onClick={() => {
                setBuscarEscrito('');
                setFiltros({ buscar: '', categoria: '', marca: '', estado: 'activos' });
                setPagina(1);
                buscarRef.current?.focus();
              }}
            >
              Quitar filtros
            </button>
          )}
        </div>

        {resultado &&
          (productos.length === 0 ? (
            <p className="lay_tarjetaVacio">
              {resultado.totales.total === 0
                ? puedeEditar
                  ? 'Todavía no hay productos. Usa «Agregar producto» para empezar el catálogo.'
                  : 'Todavía no hay productos registrados.'
                : 'Ningún producto coincide con la búsqueda o los filtros.'}
            </p>
          ) : (
            <>
              <div className="pro_tablaContenedor" aria-busy={cargando}>
                <table className="tbl_datos pro_tabla">
                  <thead>
                    <tr>
                      <th scope="col">Producto</th>
                      <th scope="col" className="tbl_ocultarMovil">
                        Categoría
                      </th>
                      <th scope="col" className="tbl_numero">
                        Precio
                      </th>
                      <th scope="col" className="tbl_numero tbl_ocultarMovil">
                        Existencia
                      </th>
                      <th scope="col" className="tbl_ocultarMovil">
                        Estado
                      </th>
                      <th scope="col">
                        <span className="gen_soloLectores">Acciones</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {productos.map((p) => {
                      const bajo = p.controlaExistencia && p.existencia !== null && p.existencia <= (p.stockMinimo ?? 0) && p.stockMinimo > 0;
                      return (
                        <tr key={p.id} className={p.activo ? undefined : 'pro_filaInactiva'}>
                          <td>
                            <span className="pro_nombre">{nombreCompleto(p)}</span>
                            <span className="pro_detalle">
                              <span className="pro_mono">{p.codigo}</span>
                              {p.marca && ` · ${p.marca.nombre}`}
                              {p.codigoBarras && (
                                <>
                                  {' · '}
                                  <span className="pro_mono">{p.codigoBarras}</span>
                                  {p.codigos > 1 && ` (+${p.codigos - 1})`}
                                </>
                              )}
                            </span>
                          </td>
                          <td className="tbl_ocultarMovil">
                            {p.categoria.padre ? (
                              <>
                                {p.categoria.nombre}
                                <span className="pro_detalle">{p.categoria.padre}</span>
                              </>
                            ) : (
                              p.categoria.nombre
                            )}
                          </td>
                          <td className="tbl_numero">
                            {p.precio !== null ? formatoDinero(p.precio) : <span className="pro_sinDato">Sin precio</span>}
                          </td>
                          <td className="tbl_numero tbl_ocultarMovil">
                            {!p.controlaExistencia ? (
                              <span className="pro_sinDato">No se controla</span>
                            ) : (
                              <span className={bajo ? 'pro_bajo' : undefined}>
                                {textoCantidad(p.existencia ?? 0, p.unidad.codigo)}
                              </span>
                            )}
                          </td>
                          <td className="tbl_ocultarMovil">
                            <span className={`eti_estado pro_estado ${p.activo ? 'pro_estadoActivo' : 'pro_estadoInactivo'}`}>
                              {p.activo ? 'Activo' : 'Inactivo'}
                            </span>
                          </td>
                          <td className="pro_acciones">
                            <button
                              type="button"
                              className="btn_secundario pro_boton"
                              onClick={() => abrir(p)}
                              aria-label={`${puedeEditar ? 'Editar' : 'Ver'} ${nombreCompleto(p)}`}
                            >
                              {puedeEditar ? 'Editar' : 'Ver'}
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <nav className="pro_paginacion" aria-label="Páginas de la lista">
                <span className="gen_textoSecundario" id={`${id}-rango`}>
                  {desde}–{hasta} de {resultado.total}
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

      <ProductosAuxiliares />

      {puedeEditar && listas && (
        <ProductoAgregar
          abierto={agregando}
          listas={listas}
          sucursal={usuario.sucursal.nombre}
          puedePrecios={puedePrecios}
          alGuardar={productoAgregado}
          alCerrar={() => setAgregando(false)}
        />
      )}
    </div>
  );
}
