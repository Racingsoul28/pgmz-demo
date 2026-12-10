import { useEffect, useId, useState } from 'react';
import { useNavigate } from 'react-router';
import { useAuth } from '../auth/ctx_auth.jsx';
import { abrirTurno, estadoCaja, listarTurnos } from '../api/api_caja.js';
import { formatoDinero, formatoFechaHora } from '../utl_formato.js';
import { emitir, escuchar } from '../utl_eventos.js';
import { leerNumero } from '../utl_inventario.js';
import CajaCerrar from './frm_cajaCerrar.jsx';
import CajaCreditos from './frm_cajaCreditos.jsx';
import CajaMovimiento from './frm_cajaMovimiento.jsx';
import { ResumenTurno } from './frm_cajaTurno.jsx';

// Aplicativo Caja. Sin turno abierto: se elige la caja y el fondo inicial para abrirlo (sin turno
// no se puede vender). Con turno: su resumen, entradas y salidas de efectivo y el cierre.
// Abajo, el historial de turnos (todos los de la sucursal con caja.supervisar; si no, los propios).
export default function Caja() {
  const { usuario, tienePermiso } = useAuth();
  const navegar = useNavigate();
  const id = useId();
  const puedeOperar = tienePermiso('caja.operar');
  const supervisa = tienePermiso('caja.supervisar');
  const puedeCobrarCredito = tienePermiso('caja.abonos');
  const [estado, setEstado] = useState(null);
  const [historial, setHistorial] = useState(null);
  const [filtroEstado, setFiltroEstado] = useState('');
  const [pagina, setPagina] = useState(1);
  const [error, setError] = useState('');
  const [aviso, setAviso] = useState('');
  const [apertura, setApertura] = useState({ idCaja: '', montoInicial: '', observacion: '' });
  const [erroresApertura, setErroresApertura] = useState({});
  const [abriendo, setAbriendo] = useState(false);
  const [dialogo, setDialogo] = useState(null); // 'entrada' | 'salida' | 'cerrar' | 'credito'
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let vigente = true;
    estadoCaja()
      .then((r) => {
        if (!vigente) return;
        setEstado(r);
        const libre = r.cajas.find((c) => !c.idTurno);
        setApertura((a) => (a.idCaja && r.cajas.some((c) => String(c.id) === a.idCaja && !c.idTurno) ? a : { ...a, idCaja: libre ? String(libre.id) : '' }));
      })
      .catch((e) => vigente && setError(e.message));
    return () => {
      vigente = false;
    };
  }, [version]);

  useEffect(() => {
    let vigente = true;
    listarTurnos({ estado: filtroEstado, pagina })
      .then((r) => vigente && setHistorial(r))
      .catch((e) => vigente && setError(e.message));
    return () => {
      vigente = false;
    };
  }, [filtroEstado, pagina, version]);
  useEffect(() => escuchar('turnoCambiado', () => setVersion((v) => v + 1)), []);

  const turno = estado?.turno;
  const turnoAqui = turno && turno.idSucursal === usuario.sucursal.id;

  function actualizar(t, texto) {
    setEstado((e) => ({ ...e, turno: t.estado === 'abierto' ? t : null }));
    setAviso(texto);
    setError('');
    emitir('turnoCambiado', t);
  }

  async function abrir(e) {
    e.preventDefault();
    const monto = leerNumero(apertura.montoInicial) ?? 0;
    const x = {};
    if (!apertura.idCaja) x.idCaja = 'Elige la caja.';
    if (Number.isNaN(monto) || monto < 0) x.montoInicial = 'Indica el fondo inicial (0 o más).';
    else if (Math.abs(Math.round(monto * 100) - monto * 100) > 1e-6) x.montoInicial = 'Hasta 2 decimales.';
    setErroresApertura(x);
    if (Object.keys(x).length) return;
    setAbriendo(true);
    try {
      const r = await abrirTurno({ idCaja: Number(apertura.idCaja), montoInicial: monto, observacion: apertura.observacion.trim() });
      setApertura({ idCaja: '', montoInicial: '', observacion: '' });
      actualizar(r.turno, `Turno ${r.turno.folio} abierto en ${r.turno.caja}. Ya puedes vender.`);
    } catch (err) {
      setErroresApertura(err.detalles?.campos ?? { general: err.message });
      if (err.detalles?.codigo === 'turno_propio') setVersion((v) => v + 1);
    } finally {
      setAbriendo(false);
    }
  }

  const turnos = historial?.turnos ?? [];
  const paginas = historial ? Math.max(1, Math.ceil(historial.total / historial.porPagina)) : 1;
  const errorDe = (campo) => (erroresApertura[campo] ? { 'aria-invalid': 'true', 'aria-describedby': `${id}-${campo}` } : {});
  const mensaje = (campo) =>
    erroresApertura[campo] && (
      <span id={`${id}-${campo}`} className="inp_errorCampo">
        {erroresApertura[campo]}
      </span>
    );

  return (
    <div className="pro_pantalla">
      <header className="pro_cabecera">
        <div>
          <h1 className="gen_tituloPagina">Caja</h1>
          <p className="gen_textoSecundario pro_resumen">
            {turno ? `Turno ${turno.folio} en ${turno.caja} · desde ${formatoFechaHora(turno.fechaApertura)}` : 'Abre un turno para poder vender.'}
          </p>
        </div>
        {(turnoAqui || puedeCobrarCredito) && estado && (
          <div className="ope_cabeceraAcciones">
            {puedeCobrarCredito && (
              <button type="button" className="btn_secundario" onClick={() => setDialogo('credito')}>
                Cobrar crédito
              </button>
            )}
            {turnoAqui && tienePermiso('caja.movimientos') && (
              <>
                <button type="button" className="btn_secundario" onClick={() => setDialogo('entrada')}>
                  Entrada de efectivo
                </button>
                <button type="button" className="btn_secundario" onClick={() => setDialogo('salida')}>
                  Salida de efectivo
                </button>
              </>
            )}
            {turnoAqui && (
              <button type="button" className="btn_primario" onClick={() => setDialogo('cerrar')}>
                Cerrar turno
              </button>
            )}
          </div>
        )}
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

      {estado && turno && !turnoAqui && (
        <p className="gen_aviso">
          Tu turno {turno.folio} está abierto en «{turno.caja}» de {turno.sucursal}. Inicia sesión en esa sucursal para usarlo o cerrarlo.
        </p>
      )}

      {estado && !turno && puedeOperar && (
        <section className="lay_tarjeta" aria-labelledby={`${id}-abrir`}>
          <div className="lay_tarjetaCabecera">
            <h2 id={`${id}-abrir`}>Abrir turno</h2>
            <p>Cuenta el efectivo con que empiezas (el fondo para dar cambio).</p>
          </div>
          {estado.cajas.length === 0 ? (
            <p className="lay_tarjetaVacio">Esta sucursal no tiene cajas activas. Regístralas en Administración › Sucursales.</p>
          ) : (
            <form className="ope_formulario" onSubmit={abrir} noValidate>
              {erroresApertura.general && (
                <p className="inp_error" role="alert">
                  {erroresApertura.general}
                </p>
              )}
              <fieldset className="ope_opciones ope_cajas">
                <legend>Caja</legend>
                {estado.cajas.map((c) => (
                  <label key={c.id} className={`ope_opcion ${c.idTurno ? 'ope_opcionOcupada' : ''}`}>
                    <input
                      type="radio"
                      name={`${id}-caja`}
                      value={c.id}
                      checked={apertura.idCaja === String(c.id)}
                      onChange={() => setApertura((a) => ({ ...a, idCaja: String(c.id) }))}
                      disabled={abriendo || Boolean(c.idTurno)}
                    />
                    <span>
                      <span className="ope_opcionNombre">{c.nombre}</span>
                      <span className="inp_ayuda">
                        Punto {c.puntoEmision} · {c.idTurno ? `la atiende ${c.usuarioTurno} desde ${formatoFechaHora(c.aperturaTurno)}` : 'libre'}
                      </span>
                    </span>
                  </label>
                ))}
              </fieldset>
              {mensaje('idCaja')}
              <div className="ope_configCampos">
                <label className="inp_campo">
                  <span>Fondo inicial (L)</span>
                  <input inputMode="decimal" value={apertura.montoInicial} onChange={(e) => setApertura((a) => ({ ...a, montoInicial: e.target.value }))} placeholder="0.00" disabled={abriendo} autoComplete="off" {...errorDe('montoInicial')} />
                  {mensaje('montoInicial')}
                </label>
                <label className="inp_campo">
                  <span>
                    Nota <span className="pro_opcional">(opcional)</span>
                  </span>
                  <input value={apertura.observacion} onChange={(e) => setApertura((a) => ({ ...a, observacion: e.target.value }))} maxLength={500} disabled={abriendo} {...errorDe('observacion')} />
                  {mensaje('observacion')}
                </label>
              </div>
              <div className="ope_acciones">
                <button type="submit" className="btn_primario" disabled={abriendo || !estado.cajas.some((c) => !c.idTurno)}>
                  {abriendo ? 'Abriendo…' : 'Abrir turno'}
                </button>
              </div>
            </form>
          )}
        </section>
      )}

      {turnoAqui && <ResumenTurno turno={turno} />}

      <section className="lay_tarjeta pro_listado" aria-labelledby={`${id}-historial`}>
        <div className="lay_tarjetaCabecera ope_tarjetaCabecera">
          <div>
            <h2 id={`${id}-historial`}>{supervisa ? 'Turnos de la sucursal' : 'Mis turnos'}</h2>
          </div>
          <label className="inp_campo ope_filtroCorto">
            <span>Mostrar</span>
            <select
              value={filtroEstado}
              onChange={(e) => {
                setFiltroEstado(e.target.value);
                setPagina(1);
              }}
            >
              <option value="">Todos</option>
              <option value="abierto">Abiertos</option>
              <option value="cerrado">Cerrados</option>
            </select>
          </label>
        </div>
        {historial &&
          (turnos.length === 0 ? (
            <p className="lay_tarjetaVacio">Todavía no hay turnos.</p>
          ) : (
            <>
              <div className="pro_tablaContenedor">
                <table className="tbl_datos pro_tabla">
                  <thead>
                    <tr>
                      <th scope="col">Turno</th>
                      {supervisa && <th scope="col">Cajero</th>}
                      <th scope="col" className="tbl_numero tbl_ocultarMovil">
                        Ventas
                      </th>
                      <th scope="col" className="tbl_numero">
                        Diferencia
                      </th>
                      <th scope="col">
                        <span className="gen_soloLectores">Acciones</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {turnos.map((t) => (
                      <tr key={t.id}>
                        <td>
                          <span className="pro_nombre">
                            {t.caja} <span className="pro_mono gen_textoSecundario">{t.folio}</span>
                          </span>
                          <span className="pro_detalle">
                            {formatoFechaHora(t.fechaApertura)}
                            {t.fechaCierre ? ` → ${formatoFechaHora(t.fechaCierre)}` : ' · abierto'}
                          </span>
                        </td>
                        {supervisa && <td>{t.usuario}</td>}
                        <td className="tbl_numero ope_cifra tbl_ocultarMovil">
                          {formatoDinero(t.totalVentas)}
                          <span className="pro_detalle">{t.ventas} ventas</span>
                        </td>
                        <td className={`tbl_numero ope_cifra ${t.diferencia < 0 ? 'ope_textoPeligro' : t.diferencia > 0 ? 'ope_textoAlerta' : ''}`}>
                          {t.estado === 'abierto' ? <span className="eti_estado ope_estadoOk">Abierto</span> : t.diferencia === 0 ? 'Cuadra' : formatoDinero(t.diferencia)}
                        </td>
                        <td className="pro_acciones">
                          <button type="button" className="btn_secundario pro_boton" onClick={() => navegar(`/caja/turnos/${t.id}`)}>
                            Ver
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {paginas > 1 && (
                <nav className="pro_paginacion" aria-label="Páginas de la lista">
                  <span className="gen_textoSecundario">{historial.total} turnos</span>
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

      {puedeCobrarCredito && estado && (
        <CajaCreditos
          abierto={dialogo === 'credito'}
          formasPago={estado.formasPago ?? []}
          hayTurno={Boolean(turnoAqui)}
          alGuardar={(v) => {
            emitir('ventaCambiada', v); // refresca la consulta de ventas si está abierta
            setVersion((n) => n + 1);
          }}
          alCerrar={() => setDialogo(null)}
        />
      )}
      {turnoAqui && (
        <>
          <CajaMovimiento
            abierto={dialogo === 'entrada' || dialogo === 'salida'}
            tipo={dialogo === 'salida' ? 'salida' : 'entrada'}
            turno={turno}
            alGuardar={(t) => {
              const tipo = dialogo;
              setDialogo(null);
              actualizar(t, tipo === 'salida' ? 'Salida de efectivo registrada.' : 'Entrada de efectivo registrada.');
            }}
            alCerrar={() => setDialogo(null)}
          />
          <CajaCerrar
            abierto={dialogo === 'cerrar'}
            turno={turno}
            propio
            alGuardar={(t) => {
              setDialogo(null);
              const dif = t.diferencia;
              actualizar(t, `Turno ${t.folio} cerrado. ${dif === 0 ? 'El efectivo cuadra.' : `${dif > 0 ? 'Sobran' : 'Faltan'} ${formatoDinero(Math.abs(dif))} (esperado ${formatoDinero(t.montoEsperado)}).`}`);
            }}
            alCerrar={() => setDialogo(null)}
          />
        </>
      )}
    </div>
  );
}
