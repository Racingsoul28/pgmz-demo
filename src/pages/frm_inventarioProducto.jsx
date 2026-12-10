import { useEffect, useId, useState } from 'react';
import { useAuth } from '../auth/ctx_auth.jsx';
import { configurarInventario, obtenerInventarioProducto } from '../api/api_inventario.js';
import { usePestana } from '../components/cmp_pestanas.jsx';
import { formatoDinero, formatoFechaCorta, formatoFechaHora } from '../utl_formato.js';
import { emitir, escuchar } from '../utl_eventos.js';
import { ESTADOS_EXISTENCIA, ESTADOS_LOTE, errorCantidad, leerNumero, textoMovimiento, textoVencimiento } from '../utl_inventario.js';
import { nombreCompleto, textoCantidad } from '../utl_productos.js';

// Ficha de inventario de un producto en una sucursal (pestaña propia):
//   existencia, costo y valor; mínimo, máximo y ubicación (inventario.configurar, solo en la sucursal
//   de la sesión); existencia en las otras sucursales; lotes (si controla caducidad) y kardex
//   (inventario.kardex) con filtro de fechas.
//   idProducto, idSucursal (null = la de la sesión)
export default function InventarioProducto({ idProducto, idSucursal = null }) {
  const id = useId();
  const { usuario, tienePermiso } = useAuth();
  const pestana = usePestana();
  const [datos, setDatos] = useState(null);
  const [error, setError] = useState('');
  const [fechas, setFechas] = useState({ desde: '', hasta: '' });
  const [pagina, setPagina] = useState(1);
  const [conAgotados, setConAgotados] = useState(false);
  const [version, setVersion] = useState(0);
  const [config, setConfig] = useState(null); // formulario de mínimo/máximo/ubicación
  const [errores, setErrores] = useState({});
  const [guardando, setGuardando] = useState(false);
  const [aviso, setAviso] = useState('');

  useEffect(() => {
    let vigente = true;
    obtenerInventarioProducto(idProducto, { idSucursal: idSucursal ?? '', ...fechas, pagina, agotados: conAgotados ? '1' : '' })
      .then((r) => {
        if (!vigente) return;
        setDatos(r);
        setError('');
      })
      .catch((e) => vigente && setError(e.message));
    return () => {
      vigente = false;
    };
  }, [idProducto, idSucursal, fechas, pagina, conAgotados, version]);
  useEffect(() => escuchar('inventarioCambiado', () => setVersion((v) => v + 1)), []);
  useEffect(() => {
    if (datos) pestana?.ponerTitulo(`Inventario · ${nombreCompleto(datos.producto)}`);
  }, [datos, pestana]);

  if (error && !datos) {
    return (
      <div className="pro_pantalla">
        <h1 className="gen_tituloPagina">Inventario</h1>
        <p className="inp_error" role="alert">
          {error}
        </p>
      </div>
    );
  }
  if (!datos) return <p className="gen_textoSecundario">Cargando…</p>;

  const { producto: p, sucursales, lotes, kardex } = datos;
  const sucursal = sucursales.find((s) => s.idSucursal === datos.idSucursal);
  const esSesion = datos.idSucursal === usuario.sucursal.id;
  const puedeConfigurar = tienePermiso('inventario.configurar') && esSesion;
  const estado = ESTADOS_EXISTENCIA[p.estado];
  const paginas = Math.max(1, Math.ceil(kardex.total / kardex.porPagina));

  function abrirConfig() {
    setAviso('');
    setErrores({});
    setConfig({ stockMinimo: String(p.stockMinimo ?? 0), stockMaximo: p.stockMaximo === null ? '' : String(p.stockMaximo), ubicacion: p.ubicacion });
  }

  async function guardarConfig(e) {
    e.preventDefault();
    const locales = {};
    const min = errorCantidad(config.stockMinimo, p.permiteDecimales, { permitirCero: true, nombre: 'el mínimo' });
    if (min) locales.stockMinimo = min;
    if (config.stockMaximo.trim()) {
      const max = errorCantidad(config.stockMaximo, p.permiteDecimales, { permitirCero: true, nombre: 'el máximo' });
      if (max) locales.stockMaximo = max;
      else if (!min && leerNumero(config.stockMaximo) < leerNumero(config.stockMinimo)) locales.stockMaximo = 'No puede ser menor que el mínimo.';
    }
    if (config.ubicacion.trim().length > 40) locales.ubicacion = 'Hasta 40 caracteres.';
    if (Object.keys(locales).length) return setErrores(locales);
    setGuardando(true);
    try {
      await configurarInventario(p.id, {
        stockMinimo: leerNumero(config.stockMinimo),
        stockMaximo: config.stockMaximo.trim() ? leerNumero(config.stockMaximo) : null,
        ubicacion: config.ubicacion.trim(),
      });
      setConfig(null);
      setAviso('Se guardaron el mínimo, el máximo y la ubicación.');
      setVersion((v) => v + 1);
      emitir('inventarioCambiado');
    } catch (err) {
      setErrores(err.detalles?.campos ?? { general: err.message });
    } finally {
      setGuardando(false);
    }
  }

  const campoConfig = (nombre, etiqueta, extra = {}) => (
    <label className="inp_campo">
      <span>{etiqueta}</span>
      <input
        name={nombre}
        value={config[nombre]}
        onChange={(e) => {
          setConfig((c) => ({ ...c, [nombre]: e.target.value }));
          setErrores(({ [nombre]: _q, ...r }) => r);
        }}
        autoComplete="off"
        disabled={guardando}
        {...(errores[nombre] ? { 'aria-invalid': 'true', 'aria-describedby': `${id}-${nombre}-error` } : {})}
        {...extra}
      />
      {errores[nombre] && (
        <span id={`${id}-${nombre}-error`} className="inp_errorCampo">
          {errores[nombre]}
        </span>
      )}
    </label>
  );

  return (
    <div className="pro_pantalla">
      <header className="pro_cabecera">
        <div>
          <h1 className="gen_tituloPagina">{nombreCompleto(p)}</h1>
          <p className="gen_textoSecundario pro_resumen">
            <span className="pro_mono">{p.codigo}</span> · {p.categoria}
            {p.marca && ` · ${p.marca}`}
            {p.codigoBarras && (
              <>
                {' · '}
                <span className="pro_mono">{p.codigoBarras}</span>
              </>
            )}
            {!p.activo && ' · Producto inactivo'}
          </p>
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

      <div className="ope_ficha">
        <section className="lay_tarjeta" aria-labelledby={`${id}-existencia`}>
          <div className="lay_tarjetaCabecera">
            <h2 id={`${id}-existencia`}>Existencia en {sucursal?.sucursal ?? 'la sucursal'}</h2>
            {!esSesion && <p>Solo consulta: tu sesión es de otra sucursal.</p>}
          </div>
          <dl className="ope_cifras">
            <div>
              <dt>Existencia</dt>
              <dd className="ope_cifraGrande">{textoCantidad(p.existencia, p.unidad)}</dd>
            </div>
            <div>
              <dt>Estado</dt>
              <dd>
                <span className={`eti_estado ${estado.clase}`}>{estado.texto}</span>
              </dd>
            </div>
            <div>
              <dt>Costo promedio</dt>
              <dd>{p.costoPromedio > 0 ? formatoDinero(p.costoPromedio) : '—'}</dd>
            </div>
            <div>
              <dt>Valor</dt>
              <dd>{formatoDinero(p.valor)}</dd>
            </div>
          </dl>

          {config ? (
            <form className="ope_config" onSubmit={guardarConfig} noValidate>
              {errores.general && (
                <p className="inp_error" role="alert">
                  {errores.general}
                </p>
              )}
              <div className="ope_configCampos">
                {campoConfig('stockMinimo', `Mínimo (${p.unidad})`, { inputMode: 'decimal', autoFocus: true })}
                {campoConfig('stockMaximo', `Máximo (${p.unidad}, opcional)`, { inputMode: 'decimal' })}
                {campoConfig('ubicacion', 'Ubicación (opcional)', { maxLength: 40, placeholder: 'Pasillo 2, anaquel B' })}
              </div>
              <div className="ope_acciones">
                <button type="button" className="btn_secundario" onClick={() => setConfig(null)} disabled={guardando}>
                  Cancelar
                </button>
                <button type="submit" className="btn_primario" disabled={guardando}>
                  {guardando ? 'Guardando…' : 'Guardar'}
                </button>
              </div>
            </form>
          ) : (
            <dl className="ope_cifras ope_cifrasSecundarias">
              <div>
                <dt>Mínimo</dt>
                <dd>{p.stockMinimo > 0 ? textoCantidad(p.stockMinimo, p.unidad) : 'Sin mínimo'}</dd>
              </div>
              <div>
                <dt>Máximo</dt>
                <dd>{p.stockMaximo !== null ? textoCantidad(p.stockMaximo, p.unidad) : '—'}</dd>
              </div>
              <div>
                <dt>Ubicación</dt>
                <dd>{p.ubicacion || '—'}</dd>
              </div>
              {puedeConfigurar && (
                <div className="ope_cifraAccion">
                  <button type="button" className="btn_enlace" onClick={abrirConfig}>
                    Cambiar mínimo y ubicación
                  </button>
                </div>
              )}
            </dl>
          )}
        </section>

        {sucursales.length > 1 && (
          <section className="lay_tarjeta" aria-labelledby={`${id}-sucursales`}>
            <div className="lay_tarjetaCabecera">
              <h2 id={`${id}-sucursales`}>Por sucursal</h2>
            </div>
            <ul className="pro_listaSimple">
              {sucursales.map((s) => (
                <li key={s.idSucursal}>
                  <span className="pro_nombre">
                    {s.sucursal}
                    {s.idSucursal === datos.idSucursal && <span className="pro_detalle">La que estás viendo</span>}
                  </span>
                  <span className="ope_cifra">{textoCantidad(s.existencia, p.unidad)}</span>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>

      {p.controlaCaducidad && (
        <section className="lay_tarjeta" aria-labelledby={`${id}-lotes`}>
          <div className="lay_tarjetaCabecera ope_tarjetaCabecera">
            <div>
              <h2 id={`${id}-lotes`}>Lotes</h2>
              <p>Al vender sale primero el lote que vence primero. Los vencidos no se venden: dalos de baja con un ajuste «Baja por caducidad».</p>
            </div>
            <label className="pro_casilla">
              <input type="checkbox" checked={conAgotados} onChange={(e) => setConAgotados(e.target.checked)} />
              <span>Ver agotados</span>
            </label>
          </div>
          {lotes.length === 0 ? (
            <p className="lay_tarjetaVacio">No hay lotes con existencia.</p>
          ) : (
            <div className="pro_tablaContenedor">
              <table className="tbl_datos pro_tabla">
                <thead>
                  <tr>
                    <th scope="col">Vence</th>
                    <th scope="col">Lote</th>
                    <th scope="col" className="tbl_numero">
                      Existencia
                    </th>
                    <th scope="col" className="tbl_numero tbl_ocultarMovil">
                      Costo
                    </th>
                    <th scope="col">Estado</th>
                  </tr>
                </thead>
                <tbody>
                  {lotes.map((l) => {
                    const e = l.agotado ? { texto: 'Agotado', clase: 'ope_estadoNeutro' } : ESTADOS_LOTE[l.estado];
                    return (
                      <tr key={l.id} className={l.agotado ? 'pro_filaInactiva' : undefined}>
                        <td>
                          {formatoFechaCorta(l.fechaCaducidad)}
                          {!l.agotado && <span className="pro_detalle">{textoVencimiento(l.diasParaVencer)}</span>}
                        </td>
                        <td>{l.numeroLote ? <span className="pro_mono">{l.numeroLote}</span> : <span className="pro_sinDato">Sin número</span>}</td>
                        <td className="tbl_numero">{textoCantidad(l.existencia, p.unidad)}</td>
                        <td className="tbl_numero tbl_ocultarMovil">{formatoDinero(l.costoUnitario)}</td>
                        <td>
                          <span className={`eti_estado ${e.clase}`}>{e.texto}</span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      <section className="lay_tarjeta" aria-labelledby={`${id}-kardex`}>
        <div className="lay_tarjetaCabecera ope_tarjetaCabecera">
          <div>
            <h2 id={`${id}-kardex`}>Kardex</h2>
            <p>Cada entrada y salida, con la existencia que quedó después.</p>
          </div>
          {!kardex.sinPermiso && (
            <div className="ope_fechas">
              <label className="inp_campo">
                <span>Desde</span>
                <input
                  type="date"
                  value={fechas.desde}
                  max={fechas.hasta || undefined}
                  onChange={(e) => {
                    setFechas((f) => ({ ...f, desde: e.target.value }));
                    setPagina(1);
                  }}
                />
              </label>
              <label className="inp_campo">
                <span>Hasta</span>
                <input
                  type="date"
                  value={fechas.hasta}
                  min={fechas.desde || undefined}
                  onChange={(e) => {
                    setFechas((f) => ({ ...f, hasta: e.target.value }));
                    setPagina(1);
                  }}
                />
              </label>
            </div>
          )}
        </div>
        {kardex.sinPermiso ? (
          <p className="lay_tarjetaVacio">Necesitas el permiso «Ver el kardex» para consultar los movimientos.</p>
        ) : kardex.movimientos.length === 0 ? (
          <p className="lay_tarjetaVacio">{fechas.desde || fechas.hasta ? 'No hay movimientos en esas fechas.' : 'Todavía no tiene movimientos en esta sucursal.'}</p>
        ) : (
          <>
            <div className="pro_tablaContenedor">
              <table className="tbl_datos pro_tabla">
                <thead>
                  <tr>
                    <th scope="col">Fecha</th>
                    <th scope="col">Movimiento</th>
                    {p.controlaCaducidad && (
                      <th scope="col" className="tbl_ocultarMovil">
                        Lote
                      </th>
                    )}
                    <th scope="col" className="tbl_numero">
                      Cantidad
                    </th>
                    <th scope="col" className="tbl_numero tbl_ocultarMovil">
                      Costo
                    </th>
                    <th scope="col" className="tbl_numero">
                      Queda
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {kardex.movimientos.map((m) => (
                    <tr key={m.id}>
                      <td className="ope_fecha">{formatoFechaHora(m.fecha)}</td>
                      <td>
                        <span className={`eti_tipo ${m.efecto > 0 ? 'eti_tipoEntrada' : 'eti_tipoVenta'}`}>{m.tipo}</span>
                        <span className="pro_detalle">{[m.documento, m.usuario, m.observacion].filter(Boolean).join(' · ')}</span>
                      </td>
                      {p.controlaCaducidad && (
                        <td className="tbl_ocultarMovil">
                          {m.fechaCaducidad ? (
                            <>
                              {formatoFechaCorta(m.fechaCaducidad)}
                              {m.numeroLote && <span className="pro_detalle pro_mono">{m.numeroLote}</span>}
                            </>
                          ) : (
                            <span className="pro_sinDato">—</span>
                          )}
                        </td>
                      )}
                      <td className={`tbl_numero ope_cifra ${m.cantidad > 0 ? 'ope_textoOk' : 'ope_textoPeligro'}`}>{textoMovimiento(m.cantidad, p.unidad)}</td>
                      <td className="tbl_numero tbl_ocultarMovil">{formatoDinero(m.costoUnitario)}</td>
                      <td className="tbl_numero ope_cifra">{textoCantidad(m.existenciaResultante)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <nav className="pro_paginacion" aria-label="Páginas del kardex">
              <span className="gen_textoSecundario">
                {kardex.total} movimiento{kardex.total === 1 ? '' : 's'}
              </span>
              {paginas > 1 && (
                <span className="pro_paginas">
                  <button type="button" className="btn_secundario pro_boton" disabled={pagina <= 1} onClick={() => setPagina((n) => n - 1)}>
                    Más recientes
                  </button>
                  <span>
                    Página {pagina} de {paginas}
                  </span>
                  <button type="button" className="btn_secundario pro_boton" disabled={pagina >= paginas} onClick={() => setPagina((n) => n + 1)}>
                    Anteriores
                  </button>
                </span>
              )}
            </nav>
          </>
        )}
      </section>
    </div>
  );
}
