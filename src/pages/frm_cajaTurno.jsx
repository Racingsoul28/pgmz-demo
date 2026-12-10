import { useEffect, useId, useState } from 'react';
import { useAuth } from '../auth/ctx_auth.jsx';
import { usePestana } from '../components/cmp_pestanas.jsx';
import { obtenerTurno } from '../api/api_caja.js';
import { formatoDinero, formatoFechaHora } from '../utl_formato.js';
import { emitir } from '../utl_eventos.js';
import CajaCerrar from './frm_cajaCerrar.jsx';

// Resumen de un turno: cobros por forma de pago, efectivo esperado (si se puede ver), movimientos
// de efectivo y el resultado del cierre. Lo usan la pantalla de Caja (turno abierto) y la pestaña
// de cada turno.
export function ResumenTurno({ turno }) {
  const id = useId();
  const e = turno.efectivo;
  const cerrado = turno.estado === 'cerrado';
  return (
    <>
      {cerrado && (
        <section className="lay_tarjeta" aria-label="Cierre">
          <dl className="ope_cifras">
            <div>
              <dt>Efectivo esperado</dt>
              <dd className="ope_cifraGrande">{formatoDinero(turno.montoEsperado)}</dd>
            </div>
            <div>
              <dt>Contado</dt>
              <dd className="ope_cifraGrande">{formatoDinero(turno.montoContado)}</dd>
            </div>
            <div>
              <dt>Diferencia</dt>
              <dd className={`ope_cifraGrande ${turno.diferencia < 0 ? 'ope_textoPeligro' : turno.diferencia > 0 ? 'ope_textoAlerta' : 'ope_textoOk'}`}>
                {turno.diferencia === 0 ? 'Cuadra' : `${turno.diferencia > 0 ? 'Sobran' : 'Faltan'} ${formatoDinero(Math.abs(turno.diferencia))}`}
              </dd>
            </div>
            <div>
              <dt>Cerró</dt>
              <dd>
                {turno.cerradoPor ?? turno.usuario}
                <span className="pro_detalle">{formatoFechaHora(turno.fechaCierre)}</span>
              </dd>
            </div>
          </dl>
        </section>
      )}

      <div className="ope_ficha">
        <section className="lay_tarjeta" aria-labelledby={`${id}-cobros`}>
          <div className="lay_tarjetaCabecera">
            <h2 id={`${id}-cobros`}>Ventas y cobros</h2>
            <p>
              {turno.ventas} {turno.ventas === 1 ? 'venta' : 'ventas'} por {formatoDinero(turno.totalVentas)}
            </p>
          </div>
          {turno.cobros.length === 0 ? (
            <p className="lay_tarjetaVacio">Todavía no hay cobros en este turno.</p>
          ) : (
            <ul className="pro_listaSimple">
              {turno.cobros.map((c) => (
                <li key={c.formaPago}>
                  <span className="pro_nombre">
                    {c.formaPago}
                    <span className="pro_detalle">{c.cantidad} cobros</span>
                  </span>
                  <span className="ope_cifra">{formatoDinero(c.monto)}</span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="lay_tarjeta" aria-labelledby={`${id}-efectivo`}>
          <div className="lay_tarjetaCabecera">
            <h2 id={`${id}-efectivo`}>Efectivo</h2>
            {!e && <p>Lo esperado se muestra al cerrar el turno.</p>}
          </div>
          {e ? (
            <dl className="ope_totales ope_totalesIzquierda">
              <div>
                <dt>Fondo inicial</dt>
                <dd>{formatoDinero(e.montoInicial)}</dd>
              </div>
              <div>
                <dt>Ventas en efectivo</dt>
                <dd>{formatoDinero(e.ventasEfectivo)}</dd>
              </div>
              {e.abonosEfectivo > 0 && (
                <div>
                  <dt>Abonos de clientes</dt>
                  <dd>{formatoDinero(e.abonosEfectivo)}</dd>
                </div>
              )}
              <div>
                <dt>Entradas</dt>
                <dd>{formatoDinero(e.entradas)}</dd>
              </div>
              <div>
                <dt>Salidas</dt>
                <dd>−{formatoDinero(e.salidas)}</dd>
              </div>
              {e.devoluciones > 0 && (
                <div>
                  <dt>Devoluciones</dt>
                  <dd>−{formatoDinero(e.devoluciones)}</dd>
                </div>
              )}
              {e.pagosProveedores > 0 && (
                <div>
                  <dt>Pagos a proveedores</dt>
                  <dd>−{formatoDinero(e.pagosProveedores)}</dd>
                </div>
              )}
              <div className="ope_totalFinal">
                <dt>Esperado en gaveta</dt>
                <dd>{formatoDinero(e.montoEsperado)}</dd>
              </div>
            </dl>
          ) : (
            <dl className="ope_cifras">
              <div>
                <dt>Fondo inicial</dt>
                <dd>{formatoDinero(turno.montoInicial)}</dd>
              </div>
            </dl>
          )}
        </section>
      </div>

      <section className="lay_tarjeta" aria-labelledby={`${id}-movimientos`}>
        <div className="lay_tarjetaCabecera">
          <h2 id={`${id}-movimientos`}>Entradas y salidas de efectivo</h2>
        </div>
        {turno.movimientos.length === 0 ? (
          <p className="lay_tarjetaVacio">Sin entradas ni salidas.</p>
        ) : (
          <div className="pro_tablaContenedor">
            <table className="tbl_datos pro_tabla">
              <thead>
                <tr>
                  <th scope="col">Hora</th>
                  <th scope="col">Motivo</th>
                  <th scope="col" className="tbl_numero">
                    Monto
                  </th>
                </tr>
              </thead>
              <tbody>
                {turno.movimientos.map((m) => (
                  <tr key={`${m.origen}-${m.id}`} className={m.origen === 'pagoAnulado' ? 'pro_filaInactiva' : undefined}>
                    <td className="ope_fecha">
                      {formatoFechaHora(m.fecha)}
                      <span className="pro_detalle">{m.usuario}</span>
                    </td>
                    <td>{m.concepto}</td>
                    <td className={`tbl_numero ope_cifra ${m.origen === 'pagoAnulado' ? 'ope_tachado' : m.tipo === 'salida' ? 'ope_textoPeligro' : 'ope_textoOk'}`}>
                      {m.tipo === 'salida' ? '−' : '+'}
                      {formatoDinero(m.monto)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}

// Pestaña de un turno (desde el historial de Caja). Un supervisor puede cerrar el turno abierto de otro.
export default function CajaTurno({ idTurno }) {
  const { usuario, tienePermiso } = useAuth();
  const pestana = usePestana();
  const [turno, setTurno] = useState(null);
  const [error, setError] = useState('');
  const [cerrando, setCerrando] = useState(false);
  const [aviso, setAviso] = useState('');

  useEffect(() => {
    let vigente = true;
    obtenerTurno(idTurno)
      .then((r) => vigente && setTurno(r.turno))
      .catch((e) => vigente && setError(e.message));
    return () => {
      vigente = false;
    };
  }, [idTurno]);
  useEffect(() => {
    if (turno) pestana?.ponerTitulo(`Turno ${turno.folio}`);
  }, [turno, pestana]);

  if (error && !turno) {
    return (
      <p className="inp_error" role="alert">
        {error}
      </p>
    );
  }
  if (!turno) return <p className="gen_textoSecundario">Cargando turno…</p>;

  const propio = turno.idUsuario === usuario.id;
  const puedeCerrar = turno.estado === 'abierto' && turno.idSucursal === usuario.sucursal.id && (propio ? tienePermiso('caja.operar') : tienePermiso('caja.supervisar'));

  return (
    <div className="pro_pantalla">
      <header className="pro_cabecera">
        <div>
          <h1 className="gen_tituloPagina">
            {turno.caja} <span className="pro_mono ope_folio">{turno.folio}</span>
          </h1>
          <p className="gen_textoSecundario pro_resumen">
            <span className={`eti_estado ope_estadoEnLinea ${turno.estado === 'abierto' ? 'ope_estadoOk' : 'ope_estadoNeutro'}`}>{turno.estado === 'abierto' ? 'Abierto' : 'Cerrado'}</span> · {turno.sucursal} · {turno.usuario} · desde{' '}
            {formatoFechaHora(turno.fechaApertura)}
          </p>
        </div>
        {puedeCerrar && (
          <div className="ope_cabeceraAcciones">
            <button type="button" className="btn_primario" onClick={() => setCerrando(true)}>
              Cerrar turno
            </button>
          </div>
        )}
      </header>
      {aviso && (
        <p className="gen_aviso" role="status">
          {aviso}
        </p>
      )}
      {turno.observacion && <p className="gen_textoSecundario">Nota: {turno.observacion}</p>}
      <ResumenTurno turno={turno} />
      {puedeCerrar && (
        <CajaCerrar
          abierto={cerrando}
          turno={turno}
          propio={propio}
          alGuardar={(t) => {
            setCerrando(false);
            setTurno(t);
            setAviso('Turno cerrado.');
            emitir('turnoCambiado', t);
          }}
          alCerrar={() => setCerrando(false)}
        />
      )}
    </div>
  );
}
