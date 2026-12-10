import { useEffect, useId, useState } from 'react';
import { useAuth } from '../auth/ctx_auth.jsx';
import { borrarNumeracion, cambiarNumeracion, listarCajas } from '../api/api_cajas.js';
import DialogoConfirmar from '../components/cmp_dialogoConfirmar.jsx';
import { formatoFechaHora, formatoNumero } from '../utl_formato.js';
import { detalleNumeracion, estadoNumeracion, numeroDocumento } from '../utl_cajas.js';
import SucursalCajaFormulario from './frm_sucursalesEditarCajasFormulario.jsx';
import SucursalNumeracion from './frm_sucursalesEditarNumeracion.jsx';

const plural = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;

// Tarjeta «Cajas y numeración» de la pantalla de una sucursal (frm_sucursalesEditar).
// Cada caja es un punto de emisión del SAR: se le registran los rangos de facturas y notas de
// crédito (CAI) y de tickets internos. Cada cambio se guarda al momento.
//   sucursal  → { id, nombre, codigoEstablecimiento, activo }
//   alCambiar(cajas) → para que la pantalla actualice el total de cajas
export default function SucursalCajas({ sucursal, alCambiar }) {
  const { tienePermiso } = useAuth();
  const id = useId();
  const puedeEditar = tienePermiso('sucursales.editar');
  const puedeNumerar = tienePermiso('sucursales.numeracion');

  const [cajas, setCajas] = useState(null);
  const [tipos, setTipos] = useState([]);
  const [error, setError] = useState('');
  const [aviso, setAviso] = useState('');
  const [editandoCaja, setEditandoCaja] = useState(undefined); // undefined = cerrado, null = agregar
  const [numerando, setNumerando] = useState(null); // caja a la que se registra numeración
  const [porConfirmar, setPorConfirmar] = useState(null); // { accion: 'desactivar'|'borrar', caja, numeracion }
  const [ocupado, setOcupado] = useState(false);

  useEffect(() => {
    let vigente = true;
    listarCajas(sucursal.id)
      .then((r) => {
        if (!vigente) return;
        setCajas(r.cajas);
        setTipos(r.tiposDocumento);
      })
      .catch((e) => vigente && setError(e.message));
    return () => {
      vigente = false;
    };
  }, [sucursal.id]);

  function aplicar(r, texto) {
    setCajas(r.cajas);
    setTipos(r.tiposDocumento);
    alCambiar?.(r.cajas);
    setAviso(texto);
    setError('');
  }

  async function ejecutar(accion, texto) {
    setOcupado(true);
    setAviso('');
    try {
      aplicar(await accion(), texto);
    } catch (e) {
      setError(e.message);
    } finally {
      setOcupado(false);
      setPorConfirmar(null);
    }
  }

  const activar = (caja, n) => ejecutar(() => cambiarNumeracion(caja.id, n.id, true), `Se activó la numeración de «${n.documento}» en ${caja.nombre}.`);
  function confirmar() {
    const { accion, caja, numeracion: n } = porConfirmar;
    if (accion === 'borrar') ejecutar(() => borrarNumeracion(caja.id, n.id), `Se borró el rango ${n.rangoInicial}–${n.rangoFinal} de «${n.documento}».`);
    else ejecutar(() => cambiarNumeracion(caja.id, n.id, false), `Se desactivó la numeración de «${n.documento}» en ${caja.nombre}.`);
  }

  const alertas = cajas?.flatMap((c) => (c.activo ? c.numeraciones.filter((n) => n.activo && (n.alerta || n.vencida || n.agotada)) : [])) ?? [];

  return (
    <section className="lay_tarjeta suc_cajas" aria-labelledby={`${id}-titulo`}>
      <div className="lay_tarjetaCabecera suc_cajasCabecera">
        <div>
          <h2 id={`${id}-titulo`}>Cajas y numeración</h2>
          <p>
            Cada caja es un punto de emisión del SAR. Registra en ella el rango autorizado (CAI) de facturas y notas de crédito; los tickets internos no
            son fiscales.
          </p>
        </div>
        {puedeEditar && sucursal.activo && (
          <button type="button" className="btn_secundario" onClick={() => setEditandoCaja(null)} disabled={!cajas}>
            Agregar caja
          </button>
        )}
      </div>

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
      {alertas.length > 0 && (
        <p className="gen_aviso suc_numAviso" role="status">
          {plural(alertas.length, 'numeración necesita', 'numeraciones necesitan')} atención: solicita al SAR un nuevo rango antes de que se termine o
          venza.
        </p>
      )}

      {!cajas ? (
        !error && <p className="gen_textoSecundario">Cargando…</p>
      ) : cajas.length === 0 ? (
        <p className="lay_tarjetaVacio">Esta sucursal no tiene cajas. Sin caja no se pueden abrir turnos ni vender.</p>
      ) : (
        <div className="suc_cajasLista">
          {cajas.map((c) => (
            <article key={c.id} className={`suc_caja ${c.activo ? '' : 'suc_cajaInactiva'}`} aria-label={c.nombre}>
              <header className="suc_cajaCabecera">
                <div>
                  <h3 className="suc_cajaNombre">
                    {c.nombre}
                    {!c.activo && <span className="suc_etiqueta">Inactiva</span>}
                  </h3>
                  <span className="suc_detalle">
                    Punto de emisión <span className="suc_mono">{c.puntoEmision}</span>
                    {c.documentos > 0 && ` · ${plural(c.documentos, 'documento emitido', 'documentos emitidos')}`}
                    {c.turnoAbierto && ` · Turno abierto por ${c.turnoAbierto.usuario} desde ${formatoFechaHora(c.turnoAbierto.desde)}`}
                  </span>
                </div>
                <div className="suc_cajaAcciones">
                  {puedeNumerar && c.activo && (
                    <button type="button" className="btn_secundario suc_boton" onClick={() => setNumerando(c)} disabled={ocupado}>
                      Registrar numeración
                    </button>
                  )}
                  {puedeEditar && (
                    <button type="button" className="btn_enlace" onClick={() => setEditandoCaja(c)} disabled={ocupado} aria-label={`Editar ${c.nombre}`}>
                      Editar
                    </button>
                  )}
                </div>
              </header>

              {c.numeraciones.length === 0 ? (
                <p className="lay_tarjetaVacio">Sin numeración: no puede emitir documentos.</p>
              ) : (
                <div className="pro_tablaContenedor">
                  <table className="tbl_datos suc_numTabla">
                    <thead>
                      <tr>
                        <th scope="col">Documento</th>
                        <th scope="col">Rango</th>
                        <th scope="col" className="tbl_ocultarMovil">
                          Uso
                        </th>
                        <th scope="col">Estado</th>
                        {puedeNumerar && (
                          <th scope="col">
                            <span className="gen_soloLectores">Acciones</span>
                          </th>
                        )}
                      </tr>
                    </thead>
                    <tbody>
                      {c.numeraciones.map((n) => {
                        const estado = estadoNumeracion(n);
                        const tipo = tipos.find((t) => t.id === n.idDocumentoTipo);
                        return (
                          <tr key={n.id} className={n.activo ? undefined : 'suc_numFilaInactiva'}>
                            <td>
                              {n.documento}
                              <span className="suc_detalle">{n.esFiscal ? <span className="suc_mono">CAI {n.cai}</span> : 'No fiscal'}</span>
                            </td>
                            <td>
                              <span className="suc_mono">
                                {formatoNumero(n.rangoInicial)}–{formatoNumero(n.rangoFinal)}
                              </span>
                              <span className="suc_detalle suc_mono">
                                {n.usados > 0 ? 'Último ' : 'Primero '}
                                {numeroDocumento(sucursal.codigoEstablecimiento, c.puntoEmision, tipo, n.usados > 0 ? n.numeroActual : n.rangoInicial)}
                              </span>
                            </td>
                            <td className="tbl_ocultarMovil">
                              <span className="suc_detalle suc_numUso">{detalleNumeracion(n)}</span>
                            </td>
                            <td>
                              <span className={`eti_estado suc_numEstado ${estado.clase}`}>{estado.texto}</span>
                            </td>
                            {puedeNumerar && (
                              <td className="suc_numAcciones">
                                {n.activo ? (
                                  <button
                                    type="button"
                                    className="btn_enlace pro_quitar"
                                    onClick={() => setPorConfirmar({ accion: 'desactivar', caja: c, numeracion: n })}
                                    disabled={ocupado}
                                    aria-label={`Desactivar la numeración de ${n.documento}`}
                                  >
                                    Desactivar
                                  </button>
                                ) : (
                                  c.activo &&
                                  !n.vencida &&
                                  !n.agotada && (
                                    <button type="button" className="btn_enlace" onClick={() => activar(c, n)} disabled={ocupado} aria-label={`Activar la numeración de ${n.documento}`}>
                                      Activar
                                    </button>
                                  )
                                )}
                                {n.usados === 0 && (
                                  <button
                                    type="button"
                                    className="btn_enlace pro_quitar"
                                    onClick={() => setPorConfirmar({ accion: 'borrar', caja: c, numeracion: n })}
                                    disabled={ocupado}
                                    aria-label={`Borrar el rango de ${n.documento}`}
                                  >
                                    Borrar
                                  </button>
                                )}
                              </td>
                            )}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </article>
          ))}
        </div>
      )}

      {cajas && (
        <>
          <SucursalCajaFormulario
            abierto={editandoCaja !== undefined}
            sucursal={sucursal}
            caja={editandoCaja ?? null}
            cajas={cajas}
            alGuardar={(r, texto) => {
              aplicar(r, texto);
              setEditandoCaja(undefined);
            }}
            alCerrar={() => setEditandoCaja(undefined)}
          />
          <SucursalNumeracion
            abierto={numerando !== null}
            sucursal={sucursal}
            caja={numerando}
            tipos={tipos}
            alGuardar={(r, texto) => {
              aplicar(r, texto);
              setNumerando(null);
            }}
            alCerrar={() => setNumerando(null)}
          />
        </>
      )}

      <DialogoConfirmar
        abierto={porConfirmar !== null}
        titulo={porConfirmar?.accion === 'borrar' ? '¿Borrar este rango?' : '¿Desactivar esta numeración?'}
        textoConfirmar={porConfirmar?.accion === 'borrar' ? 'Borrar rango' : 'Desactivar'}
        peligroso
        ocupado={ocupado}
        alConfirmar={confirmar}
        alCancelar={() => setPorConfirmar(null)}
      >
        {porConfirmar?.accion === 'borrar' ? (
          <p>Todavía no se usó ningún número. Bórralo solo si lo registraste por error.</p>
        ) : (
          <p>
            {porConfirmar?.caja.nombre} no podrá emitir «{porConfirmar?.numeracion.documento}» hasta que registres o actives otro rango.
          </p>
        )}
      </DialogoConfirmar>
    </section>
  );
}
