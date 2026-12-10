import { useEffect, useId, useState } from 'react';
import { useSistema } from '../ctx_sistema.jsx';
import { formatoFechaHora } from '../utl_formato.js';
import { RANGOS, calcularRango, exportarCsv, textoRango } from '../utl_reportes.js';
import Impresion from './cmp_impresion.jsx';
import ReporteTabla from './cmp_reporteTabla.jsx';

// Marco común de los reportes: filtros (rango de fechas y sucursal), pestañas de agrupación,
// tarjetas de resumen, las tablas, imprimir en carta y exportar a CSV (Excel).
//
//   reporte       → { nombre } de REPORTES (utl_reportes.js)
//   descripcion   → texto bajo el título
//   cargar        → (filtros) => Promise<datos>   (api_reportes.js)
//   conRango      → el reporte se filtra por fechas (inventario y cuentas son «al momento»)
//   rangoInicial  → clave de RANGOS con que abre
//   opciones      → { campo, etiqueta, valores: [{ valor, nombre }], local } pestañas; con local: true
//                   no se mandan al servidor (solo cambian qué se muestra)
//   armar         → (datos, opcion) => { resumen: [{ titulo, valor, clase }], secciones: [{ titulo,
//                   columnas, filas, totales, vacio }], nota }
export default function Reporte({ reporte, descripcion, cargar, conRango = true, rangoInicial = 'hoy', opciones, armar }) {
  const { nombre: nombreSistema } = useSistema();
  const id = useId();
  const [filtros, setFiltros] = useState(() => ({
    rango: rangoInicial,
    ...calcularRango(rangoInicial),
    idSucursal: '',
    opcion: opciones?.valores[0].valor ?? '',
  }));
  const [datos, setDatos] = useState(null);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState('');
  const [version, setVersion] = useState(0);
  const [imprimiendo, setImprimiendo] = useState(false);

  const opcionServidor = opciones && !opciones.local ? filtros.opcion : '';
  useEffect(() => {
    let vigente = true;
    setCargando(true);
    const pedido = { idSucursal: filtros.idSucursal };
    if (conRango) Object.assign(pedido, { desde: filtros.desde, hasta: filtros.hasta });
    if (opcionServidor) pedido[opciones.campo] = opcionServidor;
    cargar(pedido)
      .then((d) => {
        if (!vigente) return;
        setDatos(d);
        setError('');
      })
      .catch((e) => vigente && setError(e.message))
      .finally(() => vigente && setCargando(false));
    return () => {
      vigente = false;
    };
    // cargar y opciones son fijos en cada reporte: no hace falta repetir la consulta por ellos.
  }, [filtros.idSucursal, filtros.desde, filtros.hasta, opcionServidor, conRango, version]);

  const cambiar = (cambios) => setFiltros((f) => ({ ...f, ...cambios }));
  const elegirRango = (clave) => cambiar({ rango: clave, ...calcularRango(clave) });
  const cambiarFecha = (campo, valor) => {
    if (!valor) return;
    setFiltros((f) => {
      const n = { ...f, rango: 'otro', [campo]: valor };
      if (n.desde > n.hasta) n[campo === 'desde' ? 'hasta' : 'desde'] = valor;
      return n;
    });
  };

  // Lo que se muestra corresponde a los datos recibidos (y a la opción con que se pidieron).
  const vista = datos ? armar(datos, opciones?.local ? filtros.opcion : (datos[opciones?.campo] ?? filtros.opcion)) : null;
  const sucursal = datos?.sucursales.find((s) => s.id === datos.idSucursal);
  const nombreOpcion = opciones?.valores.find((v) => v.valor === filtros.opcion)?.nombre;
  const subtitulo = [
    sucursal?.nombre,
    conRango && datos ? textoRango(datos.desde, datos.hasta) : 'Al momento de generarlo',
    nombreOpcion,
  ].filter(Boolean).join(' · ');

  const exportar = () => {
    const sufijo = [filtros.opcion, conRango ? `${datos.desde}_${datos.hasta}` : datos.generado.slice(0, 10)].filter(Boolean).join('_');
    exportarCsv(
      `reporte_${reporte.ruta}_${sufijo}.csv`,
      [`${nombreSistema} — ${reporte.nombre}`, subtitulo, `Generado: ${formatoFechaHora(datos.generado)}`],
      vista.secciones.filter((s) => s.filas.length > 0),
    );
  };

  return (
    <div className="pro_pantalla rep_pantalla">
      <header className="pro_cabecera">
        <div>
          <h1 className="gen_tituloPagina">{reporte.nombre}</h1>
          <p className="gen_textoSecundario pro_resumen">{descripcion}</p>
        </div>
        <div className="rep_acciones">
          <button type="button" className="btn_secundario" onClick={() => setVersion((v) => v + 1)} disabled={cargando}>
            Actualizar
          </button>
          <button type="button" className="btn_secundario" onClick={() => setImprimiendo(true)} disabled={!vista || cargando}>
            Imprimir
          </button>
          <button type="button" className="btn_primario" onClick={exportar} disabled={!vista || cargando}>
            Exportar a Excel
          </button>
        </div>
      </header>

      <section className="lay_tarjeta rep_filtros" aria-label="Filtros del reporte">
        {conRango && (
          <>
            <div className="rep_rangos" role="group" aria-label="Rango de fechas">
              {RANGOS.map((r) => (
                <button
                  key={r.clave}
                  type="button"
                  className={`btn_secundario rep_rango ${filtros.rango === r.clave ? 'rep_rangoActivo' : ''}`}
                  aria-pressed={filtros.rango === r.clave}
                  onClick={() => elegirRango(r.clave)}
                >
                  {r.nombre}
                </button>
              ))}
            </div>
            <label className="inp_campo ope_campoFecha">
              <span>Desde</span>
              <input type="date" value={filtros.desde} onChange={(e) => cambiarFecha('desde', e.target.value)} />
            </label>
            <label className="inp_campo ope_campoFecha">
              <span>Hasta</span>
              <input type="date" value={filtros.hasta} onChange={(e) => cambiarFecha('hasta', e.target.value)} />
            </label>
          </>
        )}
        {datos?.sucursales.length > 1 && (
          <label className="inp_campo">
            <span>Sucursal</span>
            <select value={datos.idSucursal} onChange={(e) => cambiar({ idSucursal: e.target.value })}>
              {datos.sucursales.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.nombre}
                </option>
              ))}
            </select>
          </label>
        )}
        {!conRango && datos && (
          <p className="gen_textoSecundario rep_generado">Datos al {formatoFechaHora(datos.generado)}.</p>
        )}
      </section>

      {error && (
        <p className="inp_error" role="alert">
          {error}
        </p>
      )}

      {!vista && cargando && <p className="gen_textoSecundario">Cargando el reporte…</p>}

      {vista && (
        <div className={cargando ? 'rep_actualizando' : undefined} aria-busy={cargando}>
          {vista.resumen?.length > 0 && (
            <section className="ope_datos rep_resumen" aria-label="Resumen">
              {vista.resumen.map((r) => (
                <div key={r.titulo} className={`ope_dato ${r.clase ?? ''}`}>
                  <span className="ope_datoTitulo">{r.titulo}</span>
                  <span className="ope_datoValor">{r.valor}</span>
                </div>
              ))}
            </section>
          )}

          <section className="lay_tarjeta pro_listado rep_contenido" aria-label={reporte.nombre}>
            {opciones && (
              <div className="pro_pestanas" role="tablist" aria-label={opciones.etiqueta}>
                {opciones.valores.map((v) => (
                  <button
                    key={v.valor}
                    type="button"
                    role="tab"
                    id={`${id}-${v.valor}`}
                    aria-selected={filtros.opcion === v.valor}
                    aria-controls={`${id}-panel`}
                    className="pro_pestana"
                    onClick={() => cambiar({ opcion: v.valor })}
                  >
                    {v.nombre}
                  </button>
                ))}
              </div>
            )}
            <div id={`${id}-panel`} role={opciones ? 'tabpanel' : undefined} aria-labelledby={opciones ? `${id}-${filtros.opcion}` : undefined}>
              {vista.secciones.map((s, i) => (
                <div key={s.titulo ?? i} className="rep_seccion">
                  {s.titulo && <h2 className="rep_seccionTitulo">{s.titulo}</h2>}
                  {s.texto && <p className="gen_textoSecundario rep_seccionTexto">{s.texto}</p>}
                  <ReporteTabla columnas={s.columnas} filas={s.filas} totales={s.totales} vacio={s.vacio} />
                </div>
              ))}
              {vista.nota && <p className="gen_textoSecundario rep_nota">{vista.nota}</p>}
            </div>
          </section>
        </div>
      )}

      {imprimiendo && vista && (
        <Impresion pagina="carta" alTerminar={() => setImprimiendo(false)}>
          <div className="imp_documento rep_impreso">
            <header className="rep_impresoEncabezado">
              <p className="imp_negocio">{nombreSistema}</p>
              <h1>{reporte.nombre}</h1>
              <p>{subtitulo}</p>
              <p className="rep_impresoGenerado">Generado: {formatoFechaHora(datos.generado)}</p>
            </header>
            {vista.resumen?.length > 0 && (
              <dl className="rep_impresoResumen">
                {vista.resumen.map((r) => (
                  <div key={r.titulo}>
                    <dt>{r.titulo}</dt>
                    <dd>{r.valor}</dd>
                  </div>
                ))}
              </dl>
            )}
            {vista.secciones.map((s, i) => (
              <section key={s.titulo ?? i} className="rep_impresoSeccion">
                {s.titulo && <h2>{s.titulo}</h2>}
                <ReporteTabla columnas={s.columnas} filas={s.filas} totales={s.totales} vacio={s.vacio} impreso />
              </section>
            ))}
            {vista.nota && <p className="rep_impresoNota">{vista.nota}</p>}
          </div>
        </Impresion>
      )}
    </div>
  );
}
