import { useEffect, useId, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { useAuth } from '../auth/ctx_auth.jsx';
import { listarExistencias } from '../api/api_inventario.js';
import { formatoDinero, formatoFechaCorta, formatoNumero } from '../utl_formato.js';
import { escuchar } from '../utl_eventos.js';
import { ESTADOS_EXISTENCIA } from '../utl_inventario.js';
import { nombreCompleto, textoCantidad } from '../utl_productos.js';

const POR_PAGINA = 50;

// Pantalla del aplicativo Inventario (módulo Operación): existencias de la sucursal.
//   - Resumen: valor del inventario, productos por reponer, agotados y lotes por vencer.
//   - Lista paginada con búsqueda (sirve el lector), categoría y estado. Se puede consultar otra
//     sucursal asignada al usuario. Cada producto abre su ficha (lotes y kardex) en otra pestaña.
//   - «Ajustes de inventario»: conteos, carga inicial y bajas (frm_inventarioAjustes).
//   - «Traslados»: mercadería enviada a otras sucursales o recibida de ellas (frm_inventarioTraslados).
export default function Inventario() {
  const id = useId();
  const { usuario } = useAuth();
  const navegar = useNavigate();
  const buscarRef = useRef(null);

  const [filtros, setFiltros] = useState({ buscar: '', categoria: '', estado: 'todos', idSucursal: '' });
  const [buscarEscrito, setBuscarEscrito] = useState('');
  const [pagina, setPagina] = useState(1);
  const [resultado, setResultado] = useState(null);
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState('');
  const [version, setVersion] = useState(0);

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
    listarExistencias({ ...filtros, pagina, porPagina: POR_PAGINA })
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

  // Lo que cambia existencias en otras pestañas (ajustes, compras, ventas) recarga la lista.
  useEffect(() => escuchar('inventarioCambiado', () => setVersion((v) => v + 1)), []);

  function cambiarFiltro(campo, valor) {
    setFiltros((f) => ({ ...f, [campo]: valor }));
    setPagina(1);
  }

  const idSucursal = resultado?.idSucursal ?? usuario.sucursal.id;
  const abrir = (p) => navegar(`/inventario/producto/${p.id}${idSucursal !== usuario.sucursal.id ? `/sucursal/${idSucursal}` : ''}`);

  async function buscarAhora(e) {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const termino = buscarEscrito.trim();
    if (!termino) return;
    try {
      const r = await listarExistencias({ ...filtros, buscar: termino, pagina: 1, porPagina: POR_PAGINA });
      setFiltros((f) => ({ ...f, buscar: termino }));
      setPagina(1);
      setResultado(r);
      if (r.productos.length === 1) abrir(r.productos[0]);
    } catch (err) {
      setError(err.message);
    }
  }

  const productos = resultado?.productos ?? [];
  const resumen = resultado?.resumen;
  const paginas = resultado ? Math.max(1, Math.ceil(resultado.total / resultado.porPagina)) : 1;
  const hayFiltros = filtros.buscar || filtros.categoria || filtros.estado !== 'todos';
  const desde = resultado && resultado.total > 0 ? (resultado.pagina - 1) * resultado.porPagina + 1 : 0;
  const hasta = resultado ? Math.min(resultado.total, resultado.pagina * resultado.porPagina) : 0;
  const sucursales = resultado?.sucursales ?? [];
  const otraSucursal = idSucursal !== usuario.sucursal.id;

  const tarjeta = (titulo, valor, estado, clase) => (
    <button
      type="button"
      className={`ope_dato ${clase ?? ''} ${filtros.estado === estado ? 'ope_datoActivo' : ''}`}
      onClick={() => estado && cambiarFiltro('estado', filtros.estado === estado ? 'todos' : estado)}
      disabled={!estado}
      aria-pressed={estado ? filtros.estado === estado : undefined}
    >
      <span className="ope_datoTitulo">{titulo}</span>
      <span className="ope_datoValor">{valor}</span>
    </button>
  );

  return (
    <div className="pro_pantalla">
      <header className="pro_cabecera">
        <div>
          <h1 className="gen_tituloPagina">Inventario</h1>
          <p className="gen_textoSecundario pro_resumen">
            {resultado ? `Existencias de ${sucursales.find((s) => s.id === idSucursal)?.nombre ?? 'la sucursal'}` : 'Cargando…'}
            {otraSucursal && ' (solo consulta: tu sesión es de otra sucursal)'}
          </p>
        </div>
        <div className="ope_cabeceraAcciones">
          <button type="button" className="btn_secundario" onClick={() => navegar('/inventario/ajustes')}>
            Ajustes de inventario
          </button>
          <button type="button" className="btn_secundario" onClick={() => navegar('/inventario/traslados')}>
            Traslados
          </button>
        </div>
      </header>

      {error && (
        <p className="inp_error" role="alert">
          {error}
        </p>
      )}

      {resumen && (
        <section className="ope_datos" aria-label="Resumen del inventario">
          {tarjeta('Valor del inventario', formatoDinero(resumen.valor), null)}
          {tarjeta('Productos', formatoNumero(resumen.productos), null)}
          {tarjeta('Por reponer', formatoNumero(resumen.bajos + resumen.agotados), 'bajo', resumen.bajos + resumen.agotados ? 'ope_datoAlerta' : '')}
          {tarjeta('Agotados', formatoNumero(resumen.agotados), 'agotados', resumen.agotados ? 'ope_datoPeligro' : '')}
          {tarjeta('Lotes por vencer o vencidos', formatoNumero(resumen.lotesPorVencer + resumen.lotesVencidos), 'caducidad', resumen.lotesVencidos ? 'ope_datoPeligro' : resumen.lotesPorVencer ? 'ope_datoAlerta' : '')}
        </section>
      )}

      <section className="lay_tarjeta pro_listado" aria-label="Existencias">
        <div className="pro_filtros ope_filtros">
          <label className="inp_campo pro_filtroBuscar">
            <span>Buscar</span>
            <input
              ref={buscarRef}
              type="search"
              value={buscarEscrito}
              onChange={(e) => setBuscarEscrito(e.target.value)}
              onKeyDown={buscarAhora}
              placeholder="Nombre, código, código de barras o ubicación"
              maxLength={80}
              autoComplete="off"
            />
          </label>
          <label className="inp_campo">
            <span>Categoría</span>
            <select value={filtros.categoria} onChange={(e) => cambiarFiltro('categoria', e.target.value)}>
              <option value="">Todas</option>
              {(resultado?.categorias ?? []).map((c) => (
                <option key={c.id} value={c.id}>
                  {c.padre ? `${c.padre} › ${c.nombre}` : c.nombre}
                </option>
              ))}
            </select>
          </label>
          <label className="inp_campo">
            <span>Mostrar</span>
            <select value={filtros.estado} onChange={(e) => cambiarFiltro('estado', e.target.value)}>
              <option value="todos">Todos</option>
              <option value="conExistencia">Con existencia</option>
              <option value="bajo">Por reponer</option>
              <option value="agotados">Agotados</option>
              <option value="caducidad">Lotes por vencer o vencidos</option>
            </select>
          </label>
          {sucursales.length > 1 && (
            <label className="inp_campo">
              <span>Sucursal</span>
              <select value={idSucursal} onChange={(e) => cambiarFiltro('idSucursal', Number(e.target.value) === usuario.sucursal.id ? '' : e.target.value)}>
                {sucursales.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.nombre}
                  </option>
                ))}
              </select>
            </label>
          )}
          {hayFiltros && (
            <button
              type="button"
              className="btn_enlace pro_limpiar"
              onClick={() => {
                setBuscarEscrito('');
                setFiltros((f) => ({ ...f, buscar: '', categoria: '', estado: 'todos' }));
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
              {hayFiltros
                ? 'Ningún producto coincide con la búsqueda o el filtro.'
                : 'No hay productos que controlen existencia. Agrégalos en Catálogos → Productos.'}
            </p>
          ) : (
            <>
              <div className={`pro_tablaContenedor ${cargando ? 'ope_cargando' : ''}`} aria-busy={cargando}>
                <table className="tbl_datos pro_tabla" aria-describedby={`${id}-rango`}>
                  <thead>
                    <tr>
                      <th scope="col">Producto</th>
                      <th scope="col" className="tbl_numero">
                        Existencia
                      </th>
                      <th scope="col" className="tbl_numero tbl_ocultarMovil">
                        Mínimo
                      </th>
                      <th scope="col" className="tbl_numero tbl_ocultarMovil">
                        Costo promedio
                      </th>
                      <th scope="col" className="tbl_numero tbl_ocultarMovil">
                        Valor
                      </th>
                      <th scope="col">Estado</th>
                      <th scope="col">
                        <span className="gen_soloLectores">Acciones</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {productos.map((p) => {
                      const estado = ESTADOS_EXISTENCIA[p.estado];
                      return (
                        <tr key={p.id} className={p.activo ? undefined : 'pro_filaInactiva'}>
                          <td>
                            <span className="pro_nombre">{nombreCompleto(p)}</span>
                            <span className="pro_detalle">
                              <span className="pro_mono">{p.codigo}</span> · {p.categoria}
                              {p.ubicacion && ` · ${p.ubicacion}`}
                              {!p.activo && ' · Producto inactivo'}
                            </span>
                          </td>
                          <td className="tbl_numero">
                            <span className="ope_cifra">{textoCantidad(p.existencia, p.unidad)}</span>
                            {p.controlaCaducidad && p.proximoVencimiento && (
                              <span className={`pro_detalle ${p.vencidos ? 'ope_textoPeligro' : p.porVencer ? 'ope_textoAlerta' : ''}`}>
                                {p.vencidos ? `${p.vencidos} lote${p.vencidos > 1 ? 's' : ''} vencido${p.vencidos > 1 ? 's' : ''}` : `Próximo vence ${formatoFechaCorta(p.proximoVencimiento)}`}
                              </span>
                            )}
                          </td>
                          <td className="tbl_numero tbl_ocultarMovil">{p.stockMinimo > 0 ? textoCantidad(p.stockMinimo) : <span className="pro_sinDato">—</span>}</td>
                          <td className="tbl_numero tbl_ocultarMovil">{p.costoPromedio > 0 ? formatoDinero(p.costoPromedio) : <span className="pro_sinDato">—</span>}</td>
                          <td className="tbl_numero tbl_ocultarMovil">{p.valor ? formatoDinero(p.valor) : <span className="pro_sinDato">—</span>}</td>
                          <td>
                            <span className={`eti_estado ${estado.clase}`}>{estado.texto}</span>
                          </td>
                          <td className="pro_acciones">
                            <button type="button" className="btn_secundario pro_boton" onClick={() => abrir(p)} aria-label={`Ver el inventario de ${nombreCompleto(p)}`}>
                              Ver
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
    </div>
  );
}
