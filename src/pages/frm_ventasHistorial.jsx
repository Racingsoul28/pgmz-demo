import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { useAuth } from '../auth/ctx_auth.jsx';
import { listarVentas } from '../api/api_ventas.js';
import { formatoDinero, formatoFechaHora, formatoNumero, hoyIso } from '../utl_formato.js';
import { escuchar } from '../utl_eventos.js';
import { ESTADOS_VENTA, numeroVenta } from '../utl_ventas.js';

// Consulta de ventas de la sucursal (ventas.ver): por fechas, estado y búsqueda (número, cliente o
// RTN). Empieza en las de hoy. Cada venta se abre en su propia pestaña.
export default function VentasHistorial() {
  const { usuario } = useAuth();
  const navegar = useNavigate();
  const hoy = hoyIso();
  const [filtros, setFiltros] = useState({ desde: hoy, hasta: hoy, estado: '', buscar: '', idSucursal: '' });
  const [buscarEscrito, setBuscarEscrito] = useState('');
  const [pagina, setPagina] = useState(1);
  const [resultado, setResultado] = useState(null);
  const [error, setError] = useState('');
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let vigente = true;
    listarVentas({ ...filtros, pagina })
      .then((r) => {
        if (!vigente) return;
        setResultado(r);
        setError('');
      })
      .catch((e) => vigente && setError(e.message));
    return () => {
      vigente = false;
    };
  }, [filtros, pagina, version]);
  useEffect(() => escuchar('ventaCambiada', () => setVersion((v) => v + 1)), []);

  useEffect(() => {
    const t = setTimeout(() => {
      setFiltros((f) => (f.buscar === buscarEscrito.trim() ? f : { ...f, buscar: buscarEscrito.trim() }));
      setPagina(1);
    }, 300);
    return () => clearTimeout(t);
  }, [buscarEscrito]);

  const cambiarFiltro = (campo, valor) => {
    setFiltros((f) => ({ ...f, [campo]: valor }));
    setPagina(1);
  };
  const ventas = resultado?.ventas ?? [];
  const resumen = resultado?.resumen;
  const paginas = resultado ? Math.max(1, Math.ceil(resultado.total / resultado.porPagina)) : 1;

  const tarjeta = (titulo, valor, estado, clase) => (
    <button
      type="button"
      className={`ope_dato ${clase ?? ''} ${estado && filtros.estado === estado ? 'ope_datoActivo' : ''}`}
      onClick={() => estado && cambiarFiltro('estado', filtros.estado === estado ? '' : estado)}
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
          <h1 className="gen_tituloPagina">Consultar ventas</h1>
          <p className="gen_textoSecundario pro_resumen">Ventas de la sucursal, sus pagos y las anuladas.</p>
        </div>
      </header>

      {error && (
        <p className="inp_error" role="alert">
          {error}
        </p>
      )}

      {resumen && (
        <section className="ope_datos" aria-label="Resumen de las ventas filtradas">
          {tarjeta(`Vendido (${formatoNumero(resumen.ventas)} ventas)`, formatoDinero(resumen.total))}
          {tarjeta('Por cobrar al crédito', formatoDinero(resumen.alCredito), 'pendiente', resumen.alCredito > 0 ? 'ope_datoAlerta' : '')}
          {tarjeta('Anuladas', formatoNumero(resumen.anuladas), 'anulada', resumen.anuladas ? 'ope_datoPeligro' : '')}
        </section>
      )}

      <section className="lay_tarjeta pro_listado" aria-label="Ventas">
        <div className="pro_filtros ope_filtros">
          <label className="inp_campo">
            <span>Buscar</span>
            <input type="search" value={buscarEscrito} onChange={(e) => setBuscarEscrito(e.target.value)} placeholder="Número, cliente o RTN" maxLength={60} />
          </label>
          <label className="inp_campo ope_campoFecha">
            <span>Desde</span>
            <input type="date" value={filtros.desde} max={filtros.hasta || undefined} onChange={(e) => cambiarFiltro('desde', e.target.value)} />
          </label>
          <label className="inp_campo ope_campoFecha">
            <span>Hasta</span>
            <input type="date" value={filtros.hasta} min={filtros.desde || undefined} onChange={(e) => cambiarFiltro('hasta', e.target.value)} />
          </label>
          <label className="inp_campo">
            <span>Mostrar</span>
            <select value={filtros.estado} onChange={(e) => cambiarFiltro('estado', e.target.value)}>
              <option value="">Todas</option>
              <option value="pagada">Pagadas</option>
              <option value="pendiente">Al crédito (con saldo)</option>
              <option value="anulada">Anuladas</option>
            </select>
          </label>
          {resultado?.sucursales.length > 1 && (
            <label className="inp_campo">
              <span>Sucursal</span>
              <select value={filtros.idSucursal || usuario.sucursal.id} onChange={(e) => cambiarFiltro('idSucursal', Number(e.target.value) === usuario.sucursal.id ? '' : e.target.value)}>
                {resultado.sucursales.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.nombre}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>

        {resultado &&
          (ventas.length === 0 ? (
            <p className="lay_tarjetaVacio">Ninguna venta coincide con los filtros.</p>
          ) : (
            <>
              <div className="pro_tablaContenedor">
                <table className="tbl_datos pro_tabla">
                  <thead>
                    <tr>
                      <th scope="col">Documento</th>
                      <th scope="col">Cliente</th>
                      <th scope="col" className="tbl_numero">
                        Total
                      </th>
                      <th scope="col" className="tbl_numero tbl_ocultarMovil">
                        Saldo
                      </th>
                      <th scope="col">Estado</th>
                      <th scope="col">
                        <span className="gen_soloLectores">Acciones</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {ventas.map((v) => {
                      const e = ESTADOS_VENTA[v.estado] ?? ESTADOS_VENTA.en_proceso;
                      return (
                        <tr key={v.id} className={v.estado === 'anulada' ? 'pro_filaInactiva' : undefined}>
                          <td>
                            <span className="pro_nombre pro_mono">{numeroVenta(v)}</span>
                            <span className="pro_detalle">
                              {v.documento} · {formatoFechaHora(v.fecha)} · {v.usuario}
                            </span>
                          </td>
                          <td>
                            {v.cliente}
                            <span className="pro_detalle">{v.condicion === 'credito' ? 'Al crédito' : 'De contado'}</span>
                          </td>
                          <td className="tbl_numero ope_cifra">{formatoDinero(v.total)}</td>
                          <td className={`tbl_numero ope_cifra tbl_ocultarMovil ${v.saldo > 0 && v.diasParaVencer < 0 ? 'ope_textoPeligro' : ''}`}>
                            {v.saldo > 0 ? formatoDinero(v.saldo) : <span className="pro_sinDato">—</span>}
                          </td>
                          <td>
                            <span className={`eti_estado ${e.clase}`}>{v.estado === 'pagada' && v.condicion === 'credito' ? 'Crédito pagado' : e.texto}</span>
                          </td>
                          <td className="pro_acciones">
                            <button type="button" className="btn_secundario pro_boton" onClick={() => navegar(`/ventas/${v.id}`)}>
                              Ver
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              {paginas > 1 && (
                <nav className="pro_paginacion" aria-label="Páginas de la lista">
                  <span className="gen_textoSecundario">{resultado.total} ventas</span>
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
                </nav>
              )}
            </>
          ))}
      </section>
    </div>
  );
}
