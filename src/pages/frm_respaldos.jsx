import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { useAuth } from '../auth/ctx_auth.jsx';
import { puedeElegirDestino } from '../api/api_cliente.js';
import { borrarBaseAnterior, consultarRespaldos, descargarRespaldo, respaldarAhora, verificarRespaldo } from '../api/api_respaldos.js';
import DialogoConfirmar from '../components/cmp_dialogoConfirmar.jsx';
import { formatoFechaHora, formatoNumero } from '../utl_formato.js';
import { formatoTamano, hace } from '../utl_respaldos.js';
import RespaldoRestaurar from './frm_respaldosRestaurar.jsx';

const CONSULTAR_OCUPADO_MS = 2000; // mientras el servicio ejecuta una orden
const CONSULTAR_LIBRE_MS = 30000;
const DIAS_COPIA_EXTERNA = 7; // avisar si no se ha sacado una copia fuera del servidor en estos días

const plural = (n, uno, varios) => `${formatoNumero(n)} ${n === 1 ? uno : varios}`;

const horasTexto = (horas) =>
  horas.length === 0 ? '—' : horas.length === 1 ? horas[0] : `${horas.slice(0, -1).join(', ')} y ${horas.at(-1)}`;

const TEXTO_ORDEN = { respaldo: 'Respaldo manual', verificar: 'Verificación', restaurar: 'Restauración' };

// Aplicativo Respaldos (Administración): estado del respaldo automático, lista de respaldos
// con descarga, verificación y restauración, bases anteriores y el registro del servicio.
// Las operaciones las ejecuta el contenedor «respaldo»: la pantalla deja la orden y consulta
// hasta que termina.
export default function Respaldos() {
  const { tienePermiso, seguirRestauracion } = useAuth();
  const id = useId();
  const puedeCrear = tienePermiso('respaldos.crear');
  const puedeDescargar = tienePermiso('respaldos.descargar');
  const puedeRestaurar = tienePermiso('respaldos.restaurar');

  const [datos, setDatos] = useState(null);
  const [error, setError] = useState('');
  const [aviso, setAviso] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [descargando, setDescargando] = useState('');
  const [restaurar, setRestaurar] = useState(null); // respaldo elegido para restaurar
  const [borrar, setBorrar] = useState(null); // base anterior a borrar
  const [borrando, setBorrando] = useState(false);
  const seguidas = useRef(new Set()); // órdenes pedidas desde esta pantalla

  const cargar = useCallback(async () => {
    try {
      const d = await consultarRespaldos();
      setDatos(d);
      // Avisa cuando termina una orden pedida desde aquí.
      for (const o of d.ordenes) {
        if (!seguidas.current.has(o.id) || o.estado === 'pendiente' || o.estado === 'en_curso') continue;
        seguidas.current.delete(o.id);
        if (o.estado === 'ok') {
          setAviso(`${TEXTO_ORDEN[o.tipo] ?? 'Operación'} terminada: ${o.mensaje ?? 'listo.'}`);
          setError('');
        } else {
          setError(`${TEXTO_ORDEN[o.tipo] ?? 'La operación'} no se completó: ${o.mensaje ?? 'revisa el registro.'}`);
        }
      }
      return d;
    } catch (e) {
      setError(e.message);
      return null;
    }
  }, []);

  // Consulta periódica: seguida mientras hay una orden en curso.
  const ocupado = datos?.ordenes.some((o) => o.estado === 'pendiente' || o.estado === 'en_curso') ?? false;
  useEffect(() => {
    let vigente = true;
    let temporizador;
    const ciclo = async () => {
      const d = await cargar();
      if (!vigente) return;
      const sigueOcupado = d?.ordenes.some((o) => o.estado === 'pendiente' || o.estado === 'en_curso');
      temporizador = setTimeout(ciclo, sigueOcupado ? CONSULTAR_OCUPADO_MS : CONSULTAR_LIBRE_MS);
    };
    temporizador = setTimeout(ciclo, ocupado ? CONSULTAR_OCUPADO_MS : CONSULTAR_LIBRE_MS);
    return () => {
      vigente = false;
      clearTimeout(temporizador);
    };
  }, [cargar, ocupado]);

  useEffect(() => {
    cargar();
  }, [cargar]);

  async function pedir(accion, textoEnCurso) {
    setEnviando(true);
    setError('');
    try {
      const { orden } = await accion();
      seguidas.current.add(orden.id);
      setAviso(textoEnCurso);
      await cargar();
    } catch (e) {
      setError(e.message);
    } finally {
      setEnviando(false);
    }
  }

  async function descargar(r) {
    setDescargando(r.archivo);
    setError('');
    try {
      if (await descargarRespaldo(r.archivo)) {
        setAviso(
          puedeElegirDestino()
            ? `Se guardó el respaldo ${r.archivo}.`
            : `Se descargó ${r.archivo}. Si no lo guardaste directo en la USB, está en la carpeta Descargas: cópialo a la USB.`,
        );
        await cargar();
      }
    } catch (e) {
      setError(e.message);
    } finally {
      setDescargando('');
    }
  }

  async function confirmarBorrar() {
    setBorrando(true);
    try {
      await borrarBaseAnterior(borrar.nombre);
      setAviso(`Se borró la base ${borrar.nombre}.`);
      setError('');
      setBorrar(null);
      await cargar();
    } catch (e) {
      setError(e.message);
      setBorrar(null);
    } finally {
      setBorrando(false);
    }
  }

  const servicio = datos?.servicio;
  const respaldos = datos?.respaldos ?? [];
  const ultimo = respaldos[0];
  const totalBytes = respaldos.reduce((s, r) => s + r.tamano, 0);
  const atrasado = servicio && ultimo && Date.now() - new Date(ultimo.fecha) > ((servicio.maxHoras ?? 12) + 2) * 3600000;
  const enCurso = datos?.ordenes.find((o) => o.estado === 'pendiente' || o.estado === 'en_curso');
  const bloqueado = enviando || ocupado || !servicio?.activo;
  const descarga = datos?.ultimaDescarga;
  const copiaAtrasada = datos && (!descarga || Date.now() - new Date(descarga.fecha) > DIAS_COPIA_EXTERNA * 86400000);

  const tarjeta = (titulo, valor, clase, detalle) => (
    <div className={`ope_dato ${clase ?? ''}`}>
      <span className="ope_datoTitulo">{titulo}</span>
      <span className="ope_datoValor">{valor}</span>
      {detalle && <span className="gen_textoSecundario res_datoDetalle">{detalle}</span>}
    </div>
  );

  return (
    <div className="pro_pantalla">
      <header className="pro_cabecera">
        <div>
          <h1 className="gen_tituloPagina">Respaldos</h1>
          <p className="gen_textoSecundario pro_resumen">Copias de seguridad de toda la información del sistema.</p>
        </div>
        {puedeCrear && datos && (
          <button
            type="button"
            className="btn_primario"
            disabled={bloqueado}
            onClick={() => pedir(respaldarAhora, 'Respaldando… el servicio está creando y verificando el respaldo.')}
          >
            {enCurso?.tipo === 'respaldo' ? 'Respaldando…' : 'Respaldar ahora'}
          </button>
        )}
      </header>

      {error && (
        <p className="inp_error" role="alert">
          {error}
        </p>
      )}
      {aviso && !error && (
        <p className="gen_aviso" role="status">
          {aviso}
        </p>
      )}

      {datos && !servicio.activo && (
        <p className="inp_error" role="alert">
          El respaldo automático no está funcionando
          {servicio.ultimoLatido ? ` (última señal ${hace(servicio.ultimoLatido)})` : ''}. En el servidor, revisa el contenedor
          «respaldo»: <code>docker compose -f docker-compose.prod.yml up -d respaldo</code>
        </p>
      )}
      {datos && !datos.carpeta && (
        <p className="inp_error" role="alert">
          El servidor no encuentra la carpeta de respaldos. Revisa la configuración (RESPALDO_RUTA).
        </p>
      )}
      {atrasado && (
        <p className="inp_error" role="alert">
          El último respaldo es de {hace(ultimo.fecha)}: debería haber uno cada {servicio.maxHoras ?? 12} horas como máximo.
        </p>
      )}
      {servicio?.migracionesPendientes > 0 && (
        <p className="gen_aviso" role="status">
          Hay {plural(servicio.migracionesPendientes, 'migración pendiente', 'migraciones pendientes')} de la base de datos.
          Se aplican en el servidor (database/doc_respaldosMigraciones.txt, sección 5).
        </p>
      )}

      {datos && (
        <section className="ope_datos" aria-label="Estado de los respaldos">
          {tarjeta(
            'Último respaldo',
            ultimo ? hace(ultimo.fecha) : 'Ninguno',
            !ultimo || atrasado ? 'ope_datoPeligro' : '',
            ultimo && formatoFechaHora(ultimo.fecha),
          )}
          {tarjeta(
            'Respaldo automático',
            servicio.activo ? 'Funcionando' : 'Detenido',
            servicio.activo ? '' : 'ope_datoPeligro',
            servicio.horas.length > 0 && `Todos los días a las ${horasTexto(servicio.horas)}`,
          )}
          {tarjeta('Respaldos guardados', formatoNumero(respaldos.length), '', `${formatoTamano(totalBytes)} en total`)}
          {tarjeta(
            'Se conservan',
            servicio.dias ? `${servicio.dias} días` : '—',
            '',
            servicio.minimo && `Siempre al menos los ${servicio.minimo} más recientes`,
          )}
        </section>
      )}

      {enCurso && (
        <p className="gen_aviso res_enCurso" role="status">
          <span className="res_girando" aria-hidden="true" />
          {enCurso.estado === 'pendiente' ? 'En espera: ' : 'En curso: '}
          {TEXTO_ORDEN[enCurso.tipo] ?? enCurso.tipo}
          {enCurso.archivo && ` de ${enCurso.archivo}`}
          {enCurso.usuario && ` (pedido por ${enCurso.usuario})`}
        </p>
      )}

      {datos && puedeDescargar && (
        <section className="lay_tarjeta" aria-labelledby={`${id}-externa`}>
          <div className="lay_tarjetaCabecera">
            <h2 id={`${id}-externa`}>Copia fuera del servidor</h2>
            <p>
              Si el servidor se daña o se lo roban, los respaldos que tiene dentro se pierden con él. Saca una copia a una USB o a un disco
              externo al menos una vez por semana, desde cualquier computadora de la red, y guárdala fuera de la tienda.
            </p>
          </div>
          <div className="res_externa">
            <p className={copiaAtrasada ? 'inp_error' : 'gen_textoSecundario'} role={copiaAtrasada ? 'alert' : undefined}>
              {descarga
                ? `Última copia descargada ${hace(descarga.fecha)} (${formatoFechaHora(descarga.fecha)}) por ${descarga.usuario ?? '—'}.`
                : 'Todavía no se ha descargado ninguna copia.'}
              {copiaAtrasada && ` Descarga una ahora: se recomienda al menos cada ${DIAS_COPIA_EXTERNA} días.`}
            </p>
            {ultimo && (
              <button type="button" className="btn_primario" disabled={Boolean(descargando)} onClick={() => descargar(ultimo)}>
                {descargando === ultimo.archivo ? 'Descargando…' : 'Descargar el más reciente'}
              </button>
            )}
          </div>
          <ol className="res_pasos gen_textoSecundario">
            <li>Conecta la USB o el disco externo a esta computadora.</li>
            {puedeElegirDestino() ? (
              <li>Presiona «Descargar el más reciente» y elige la USB en la ventana que se abre.</li>
            ) : (
              <li>
                Presiona «Descargar el más reciente». Si el navegador no pregunta dónde guardar, el archivo queda en la carpeta Descargas:
                cópialo a la USB. (Para que pregunte siempre: Configuración del navegador → Descargas → «Preguntar dónde guardar cada
                archivo».)
              </li>
            )}
            <li>Retira la USB con «Quitar hardware de forma segura». Con dos USB que se alternan, una siempre queda fuera.</li>
          </ol>
        </section>
      )}

      <section className="lay_tarjeta pro_listado" aria-labelledby={`${id}-lista`}>
        <div className="lay_tarjetaCabecera">
          <h2 id={`${id}-lista`}>Respaldos</h2>
          <p>Cada respaldo se comprueba restaurándolo en una base temporal. Cualquiera se puede descargar para guardarlo fuera del servidor.</p>
        </div>
        {datos &&
          (respaldos.length === 0 ? (
            <p className="lay_tarjetaVacio">Todavía no hay respaldos.</p>
          ) : (
            <div className="pro_tablaContenedor">
              <table className="tbl_datos pro_tabla">
                <thead>
                  <tr>
                    <th scope="col">Fecha</th>
                    <th scope="col" className="tbl_ocultarMovil">
                      Motivo
                    </th>
                    <th scope="col" className="tbl_numero tbl_ocultarMovil">
                      Tamaño
                    </th>
                    <th scope="col">Verificación</th>
                    <th scope="col">
                      <span className="gen_soloLectores">Acciones</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {respaldos.map((r) => (
                    <tr key={r.archivo}>
                      <td>
                        <span className="pro_nombre">{formatoFechaHora(r.fecha)}</span>
                        <span className="pro_detalle pro_mono">{r.archivo}</span>
                      </td>
                      <td className="tbl_ocultarMovil">{r.motivoTexto}</td>
                      <td className="tbl_numero tbl_ocultarMovil">{formatoTamano(r.tamano)}</td>
                      <td>
                        {r.verificacion ? (
                          <>
                            <span className={`eti_estado ${r.verificacion.ok ? 'ope_estadoOk' : 'ope_estadoPeligro'}`}>
                              {r.verificacion.ok ? 'Se puede restaurar' : 'Con errores'}
                            </span>
                            <span className="pro_detalle" title={r.verificacion.detalle}>
                              {r.verificacion.ok ? r.verificacion.detalle.replace(/^\d+ tablas; /, '') : r.verificacion.detalle}
                            </span>
                          </>
                        ) : (
                          <span className="eti_estado ope_estadoNeutro">Sin verificar</span>
                        )}
                      </td>
                      <td className="pro_acciones res_acciones">
                        {puedeDescargar && (
                          <button
                            type="button"
                            className="btn_secundario pro_boton"
                            disabled={Boolean(descargando)}
                            onClick={() => descargar(r)}
                            aria-label={`Descargar el respaldo del ${formatoFechaHora(r.fecha)}`}
                          >
                            {descargando === r.archivo ? 'Descargando…' : 'Descargar'}
                          </button>
                        )}
                        {puedeCrear && (
                          <button
                            type="button"
                            className="btn_secundario pro_boton"
                            disabled={bloqueado}
                            onClick={() => pedir(() => verificarRespaldo(r.archivo), `Verificando ${r.archivo}…`)}
                            aria-label={`Verificar el respaldo del ${formatoFechaHora(r.fecha)}`}
                          >
                            Verificar
                          </button>
                        )}
                        {puedeRestaurar && (
                          <button
                            type="button"
                            className="btn_peligro pro_boton"
                            disabled={bloqueado || r.verificacion?.ok === false}
                            title={r.verificacion?.ok === false ? 'Este respaldo no pasó la verificación' : undefined}
                            onClick={() => setRestaurar(r)}
                            aria-label={`Restaurar el respaldo del ${formatoFechaHora(r.fecha)}`}
                          >
                            Restaurar
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}
      </section>

      {datos?.anteriores.length > 0 && (
        <section className="lay_tarjeta" aria-labelledby={`${id}-anteriores`}>
          <div className="lay_tarjetaCabecera">
            <h2 id={`${id}-anteriores`}>Bases anteriores</h2>
            <p>
              Al restaurar, la base que estaba en uso se guarda con este nombre por si hay que volver a ella. Cuando confirmes que todo está
              bien, bórrala para liberar espacio.
            </p>
          </div>
          <ul className="res_anteriores">
            {datos.anteriores.map((b) => (
              <li key={b.nombre}>
                <span>
                  <span className="pro_mono">{b.nombre}</span>
                  <span className="pro_detalle">{formatoTamano(b.tamano)}</span>
                </span>
                {puedeRestaurar && (
                  <button type="button" className="btn_secundario pro_boton" onClick={() => setBorrar(b)}>
                    Borrar
                  </button>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      {datos && (
        <section className="lay_tarjeta">
          <details className="res_registroDetalle">
            <summary>Registro del servicio de respaldos</summary>
            {datos.registro.length === 0 ? (
              <p className="lay_tarjetaVacio">El registro está vacío.</p>
            ) : (
              <pre className="res_registro">{[...datos.registro].reverse().join('\n')}</pre>
            )}
          </details>
        </section>
      )}

      {puedeRestaurar && (
        <RespaldoRestaurar
          respaldo={restaurar}
          alCerrar={() => setRestaurar(null)}
          alPedir={(orden) => {
            setRestaurar(null);
            seguirRestauracion(orden.id);
          }}
        />
      )}

      <DialogoConfirmar
        abierto={Boolean(borrar)}
        titulo="Borrar base anterior"
        textoConfirmar="Borrar"
        peligroso
        ocupado={borrando}
        alConfirmar={confirmarBorrar}
        alCancelar={() => setBorrar(null)}
      >
        <p>
          Se borrará para siempre la base <strong>{borrar?.nombre}</strong>. Su contenido sigue en el respaldo «Antes de restaurar» que
          se hizo al restaurar.
        </p>
      </DialogoConfirmar>
    </div>
  );
}
