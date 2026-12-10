import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { useAuth } from '../auth/ctx_auth.jsx';
import { listarCompras, opcionesCompras } from '../api/api_compras.js';
import { formatoDinero, formatoFechaCorta, formatoNumero } from '../utl_formato.js';
import { emitir, escuchar } from '../utl_eventos.js';
import { ESTADOS_COMPRA, estadoPago, importe } from '../utl_compras.js';
import CompraAgregar from './frm_comprasAgregar.jsx';

// Aplicativo Compras: compras de la sucursal con lo que se debe a los proveedores.
// Las tarjetas del resumen filtran la lista (borradores, por pagar, vencidas).
export default function Compras() {
  const { usuario, tienePermiso } = useAuth();
  const navegar = useNavigate();
  const puedeCrear = tienePermiso('compras.crear');
  const [filtros, setFiltros] = useState({ estado: '', idProveedor: '', buscar: '', idSucursal: '' });
  const [buscarEscrito, setBuscarEscrito] = useState('');
  const [pagina, setPagina] = useState(1);
  const [resultado, setResultado] = useState(null);
  const [opciones, setOpciones] = useState(null);
  const [error, setError] = useState('');
  const [agregando, setAgregando] = useState(false);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    opcionesCompras()
      .then(setOpciones)
      .catch((e) => setError(e.message));
  }, []);

  useEffect(() => {
    let vigente = true;
    listarCompras({ ...filtros, pagina })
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
  useEffect(() => escuchar('compraGuardada', () => setVersion((v) => v + 1)), []);

  // La búsqueda espera a que se deje de escribir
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
  const abrir = (c) => navegar(`/compras/${c.id}`);
  const compras = resultado?.compras ?? [];
  const resumen = resultado?.resumen;
  const paginas = resultado ? Math.max(1, Math.ceil(resultado.total / resultado.porPagina)) : 1;
  const esSesion = !filtros.idSucursal || Number(filtros.idSucursal) === usuario.sucursal.id;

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
          <h1 className="gen_tituloPagina">Compras</h1>
          <p className="gen_textoSecundario pro_resumen">Mercadería recibida de los proveedores y lo que se les debe.</p>
        </div>
        {puedeCrear && esSesion && (
          <button type="button" className="btn_primario" disabled={!opciones} onClick={() => setAgregando(true)}>
            Nueva compra
          </button>
        )}
      </header>

      {error && (
        <p className="inp_error" role="alert">
          {error}
        </p>
      )}

      {resumen && (
        <section className="ope_datos" aria-label="Resumen de compras">
          {tarjeta('Comprado este mes', formatoDinero(resumen.compradoMes))}
          {tarjeta('Por pagar', `${formatoDinero(resumen.porPagar)}`, 'porPagar', resumen.porPagar > 0 ? 'ope_datoAlerta' : '')}
          {tarjeta(`Vencido (${formatoNumero(resumen.vencidas)})`, formatoDinero(resumen.vencido), 'vencidas', resumen.vencidas ? 'ope_datoPeligro' : '')}
          {tarjeta('Borradores', formatoNumero(resumen.borradores), 'borrador', resumen.borradores ? 'ope_datoAlerta' : '')}
        </section>
      )}

      <section className="lay_tarjeta pro_listado" aria-label="Compras">
        <div className="pro_filtros ope_filtros">
          <label className="inp_campo">
            <span>Buscar</span>
            <input type="search" value={buscarEscrito} onChange={(e) => setBuscarEscrito(e.target.value)} placeholder="Nº de factura, proveedor o folio" maxLength={60} />
          </label>
          <label className="inp_campo">
            <span>Proveedor</span>
            <select value={filtros.idProveedor} onChange={(e) => cambiarFiltro('idProveedor', e.target.value)}>
              <option value="">Todos</option>
              {(opciones?.proveedores ?? []).map((p) => (
                <option key={p.id} value={p.id}>
                  {p.nombre}
                </option>
              ))}
            </select>
          </label>
          <label className="inp_campo">
            <span>Mostrar</span>
            <select value={filtros.estado} onChange={(e) => cambiarFiltro('estado', e.target.value)}>
              <option value="">Todas</option>
              <option value="borrador">Borradores</option>
              <option value="recibida">Recibidas</option>
              <option value="porPagar">Por pagar</option>
              <option value="vencidas">Vencidas</option>
              <option value="anulada">Anuladas</option>
            </select>
          </label>
          {resultado?.sucursales.length > 1 && (
            <label className="inp_campo">
              <span>Sucursal</span>
              <select
                value={filtros.idSucursal || usuario.sucursal.id}
                onChange={(e) => cambiarFiltro('idSucursal', Number(e.target.value) === usuario.sucursal.id ? '' : e.target.value)}
              >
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
          (compras.length === 0 ? (
            <p className="lay_tarjetaVacio">{filtros.estado || filtros.buscar || filtros.idProveedor ? 'Ninguna compra coincide con los filtros.' : 'Todavía no hay compras en esta sucursal.'}</p>
          ) : (
            <>
              <div className="pro_tablaContenedor">
                <table className="tbl_datos pro_tabla">
                  <thead>
                    <tr>
                      <th scope="col">Proveedor</th>
                      <th scope="col" className="tbl_ocultarMovil">
                        Factura
                      </th>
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
                    {compras.map((c) => {
                      const e = ESTADOS_COMPRA[c.estado];
                      const pago = estadoPago(c);
                      const total = c.estado === 'borrador' ? c.totalDetalle : c.total;
                      return (
                        <tr key={c.id} className={c.estado === 'anulada' ? 'pro_filaInactiva' : undefined}>
                          <td>
                            <span className="pro_nombre">{c.proveedor}</span>
                            <span className="pro_detalle">
                              <span className="pro_mono">{c.folio}</span> · {formatoFechaCorta(c.fechaDocumento)} · {c.lineas} productos
                            </span>
                          </td>
                          <td className="tbl_ocultarMovil">
                            {c.numeroFactura ? <span className="pro_mono">{c.numeroFactura}</span> : <span className="pro_sinDato">Sin factura</span>}
                            <span className="pro_detalle">{c.condicion === 'credito' ? 'Al crédito' : 'De contado'}</span>
                          </td>
                          <td className="tbl_numero ope_cifra">{importe(total, c)}</td>
                          <td className={`tbl_numero ope_cifra tbl_ocultarMovil ${c.saldo > 0 && c.diasParaVencer < 0 ? 'ope_textoPeligro' : ''}`}>
                            {c.saldo > 0 ? importe(c.saldo, c) : <span className="pro_sinDato">—</span>}
                          </td>
                          <td>
                            <span className={`eti_estado ${e.clase}`}>{e.texto}</span>
                            {pago && c.condicion === 'credito' && <span className={`eti_estado ${pago.clase} ope_estadoSecundario`}>{pago.texto}</span>}
                          </td>
                          <td className="pro_acciones">
                            <button type="button" className="btn_secundario pro_boton" onClick={() => abrir(c)}>
                              {c.estado === 'borrador' && puedeCrear && esSesion ? 'Continuar' : 'Ver'}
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
                  <span className="gen_textoSecundario">{resultado.total} compras</span>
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

      {opciones && puedeCrear && (
        <CompraAgregar
          abierto={agregando}
          proveedores={opciones.proveedores}
          sucursal={usuario.sucursal.nombre}
          alGuardar={(c) => {
            setAgregando(false);
            emitir('compraGuardada', c);
            abrir(c);
          }}
          alCerrar={() => setAgregando(false)}
        />
      )}
    </div>
  );
}
