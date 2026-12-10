import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { useAuth } from '../auth/ctx_auth.jsx';
import { useSistema } from '../ctx_sistema.jsx';
import { guardarParametros, listarParametros } from '../api/api_parametros.js';
import DialogoConfirmar from '../components/cmp_dialogoConfirmar.jsx';
import Icono from '../components/cmp_iconos.jsx';
import { usePestana } from '../components/cmp_pestanas.jsx';
import { formatoFechaHora } from '../utl_formato.js';
import { revisarValor, textoValor } from '../utl_parametros.js';

// Compara sin distinguir mayúsculas ni tildes.
const normalizar = (texto) =>
  (texto ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();

const plural = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;

// ¿El valor en pantalla es distinto del guardado? (un valor inválido cuenta como cambio)
function estaModificado(p, borrador) {
  if (borrador === undefined) return false;
  const r = revisarValor(borrador, p.tipoDato, p.reglas);
  return r.error ? true : r.valor !== p.valor;
}

// Campo de captura según el tipo de dato y las reglas del parámetro.
function Control({ p, idCampo, valor, error, idError, alCambiar }) {
  const comunes = {
    id: idCampo,
    'aria-invalid': error ? 'true' : undefined,
    'aria-describedby': error ? idError : undefined,
  };

  if (p.tipoDato === 'booleano') {
    const activo = valor === 'true';
    return (
      <label className="par_interruptor">
        <input
          {...comunes}
          type="checkbox"
          role="switch"
          checked={activo}
          onChange={(e) => alCambiar(e.target.checked ? 'true' : 'false')}
        />
        <span className="par_interruptorPista" aria-hidden="true" />
        <span className="par_interruptorTexto">{activo ? 'Sí' : 'No'}</span>
      </label>
    );
  }

  if (p.reglas.opciones) {
    const conocida = p.reglas.opciones.some((o) => o.valor === valor);
    return (
      <select {...comunes} value={valor} onChange={(e) => alCambiar(e.target.value)}>
        {!conocida && <option value={valor}>{valor || 'Elige una opción'}</option>}
        {p.reglas.opciones.map((o) => (
          <option key={o.valor} value={o.valor}>
            {o.nombre}
          </option>
        ))}
      </select>
    );
  }

  if (p.tipoDato === 'numero') {
    return (
      <span className="par_numero">
        <input
          {...comunes}
          type="number"
          inputMode={p.reglas.entero ? 'numeric' : 'decimal'}
          step={p.reglas.entero ? 1 : 'any'}
          min={p.reglas.min}
          max={p.reglas.max}
          value={valor}
          onChange={(e) => alCambiar(e.target.value)}
        />
        {p.reglas.unidad && <span className="par_unidad">{p.reglas.unidad}</span>}
      </span>
    );
  }

  if (p.tipoDato === 'json' || (p.reglas.maxLargo ?? 0) > 150) {
    return (
      <textarea
        {...comunes}
        rows={p.tipoDato === 'json' ? 5 : 2}
        maxLength={p.reglas.maxLargo}
        value={valor}
        onChange={(e) => alCambiar(e.target.value)}
      />
    );
  }

  return (
    <input
      {...comunes}
      type={p.tipoDato === 'fecha' ? 'date' : p.reglas.correo ? 'email' : 'text'}
      maxLength={p.reglas.maxLargo}
      value={valor}
      onChange={(e) => alCambiar(e.target.value)}
    />
  );
}

export default function Parametros() {
  const { tienePermiso } = useAuth();
  const { recargar: recargarSistema } = useSistema();
  const pestana = usePestana();
  const id = useId();
  const secciones = useRef({});

  const [grupos, setGrupos] = useState(null); // como están guardados
  const [errorCarga, setErrorCarga] = useState('');
  const [borradores, setBorradores] = useState({}); // { [idParametro]: valor en pantalla }
  const [erroresServidor, setErroresServidor] = useState({}); // { [idParametro]: mensaje }
  const [busqueda, setBusqueda] = useState('');
  const [mensaje, setMensaje] = useState('');
  const [conflicto, setConflicto] = useState(false);
  const [aviso, setAviso] = useState('');
  const [revisar, setRevisar] = useState(false); // ventana con el resumen de cambios
  const [guardando, setGuardando] = useState(false);

  // Si cambian los permisos de parámetros (otro administrador), se vuelve a pedir la lista:
  // pueden aparecer o desaparecer grupos, o quedar de solo consulta.
  const clavePermisos = ['parametros.ver', 'parametros.editar', 'parametros.facturacion'].map(tienePermiso).join();

  const cargar = useCallback(() => {
    let vigente = true;
    listarParametros()
      .then((g) => {
        if (!vigente) return;
        setGrupos(g);
        setErrorCarga('');
        // Se conservan los cambios de los parámetros que todavía se pueden editar.
        const editables = new Set(g.filter((x) => x.puedeEditar).flatMap((x) => x.parametros.filter((p) => p.editable).map((p) => p.id)));
        setBorradores((b) => Object.fromEntries(Object.entries(b).filter(([k]) => editables.has(Number(k)))));
      })
      .catch((e) => vigente && setErrorCarga(e.message));
    return () => {
      vigente = false;
    };
  }, []);

  useEffect(() => cargar(), [cargar, clavePermisos]);

  const todos = useMemo(() => grupos?.flatMap((g) => g.parametros.map((p) => ({ ...p, grupo: g }))) ?? [], [grupos]);

  // Parámetros con cambios: [{ p, valor, error }]
  const cambios = useMemo(
    () =>
      todos
        .filter((p) => estaModificado(p, borradores[p.id]))
        .map((p) => {
          const r = revisarValor(borradores[p.id], p.tipoDato, p.reglas);
          return { p, valor: r.valor, error: r.error };
        }),
    [todos, borradores],
  );
  const conErrores = cambios.filter((c) => c.error);
  const hayCambios = cambios.length > 0;

  useEffect(() => {
    pestana?.ponerCambiosPendientes(hayCambios);
  }, [hayCambios, pestana]);

  // Grupos con los parámetros que coinciden con la búsqueda.
  const filtrados = useMemo(() => {
    if (!grupos) return [];
    const termino = normalizar(busqueda.trim());
    if (!termino) return grupos;
    return grupos
      .map((g) => ({
        ...g,
        parametros: normalizar(g.titulo).includes(termino)
          ? g.parametros
          : g.parametros.filter((p) => [p.nombre, p.descripcion, p.clave].some((v) => normalizar(v).includes(termino))),
      }))
      .filter((g) => g.parametros.length > 0);
  }, [grupos, busqueda]);

  function cambiar(p, valor) {
    setAviso('');
    setBorradores((b) => ({ ...b, [p.id]: valor }));
    setErroresServidor((e) => {
      if (!(p.id in e)) return e;
      const { [p.id]: _, ...resto } = e;
      return resto;
    });
  }

  function deshacer(p) {
    setBorradores(({ [p.id]: _, ...resto }) => resto);
    setErroresServidor(({ [p.id]: _, ...resto }) => resto);
  }

  function descartar() {
    setBorradores({});
    setErroresServidor({});
    setMensaje('');
    setConflicto(false);
  }

  function irAGrupo(idGrupo) {
    secciones.current[idGrupo]?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function enfocarPrimerError(idParametro) {
    requestAnimationFrame(() => document.getElementById(`${id}-p${idParametro}`)?.focus());
  }

  function intentarGuardar(e) {
    e.preventDefault();
    if (!hayCambios || guardando) return;
    if (conErrores.length) {
      setMensaje(
        conErrores.length === 1
          ? 'Corrige el parámetro marcado antes de guardar.'
          : `Corrige los ${conErrores.length} parámetros marcados antes de guardar.`,
      );
      enfocarPrimerError(conErrores[0].p.id);
      return;
    }
    setMensaje('');
    setRevisar(true);
  }

  async function guardar() {
    setGuardando(true);
    try {
      const nuevos = await guardarParametros(cambios.map(({ p, valor }) => ({ id: p.id, valor, anterior: p.valor })));
      setGrupos(nuevos);
      if (cambios.some(({ p }) => p.clave === 'sistema_nombre')) recargarSistema();
      setBorradores({});
      setErroresServidor({});
      setMensaje('');
      setConflicto(false);
      setAviso(
        cambios.length === 1
          ? `Se guardó «${cambios[0].p.nombre}».`
          : `Se guardaron ${cambios.length} parámetros.`,
      );
    } catch (err) {
      setMensaje(err.message);
      setConflicto(err.codigo === 'conflicto');
      if (err.detalles?.campos) {
        setErroresServidor(err.detalles.campos);
        enfocarPrimerError(Object.keys(err.detalles.campos)[0]);
      }
    } finally {
      setGuardando(false);
      setRevisar(false);
    }
  }

  // Tras un conflicto: valores actuales del servidor (los cambios en pantalla se pierden).
  function cargarActuales() {
    descartar();
    cargar();
  }

  if (errorCarga && !grupos) {
    return (
      <div className="par_pantalla">
        <h1 className="gen_tituloPagina">Parámetros</h1>
        <p className="inp_error" role="alert">
          {errorCarga}
        </p>
      </div>
    );
  }
  if (!grupos) return <p className="gen_textoSecundario">Cargando…</p>;

  const soloConsulta = grupos.filter((g) => !g.puedeEditar).length;
  const algunoEditable = grupos.some((g) => g.puedeEditar);
  const cambiosPorGrupo = (idGrupo) => cambios.filter((c) => c.p.grupo.id === idGrupo).length;

  return (
    <div className="par_pantalla">
      <header className="par_cabecera">
        <div>
          <h1 className="gen_tituloPagina">Parámetros</h1>
          <p className="gen_textoSecundario par_resumen">
            {plural(todos.length, 'parámetro', 'parámetros')} en {plural(grupos.length, 'grupo', 'grupos')}
            {soloConsulta > 0 && algunoEditable && ` ·${plural(soloConsulta, 'grupo', 'grupos')} solo de consulta`}
          </p>
        </div>
        {todos.length > 0 && (
          <label className="inp_campo par_buscar">
            <span>Buscar</span>
            <input
              type="search"
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)}
              placeholder="Nombre o descripción del parámetro"
              maxLength={60}
            />
          </label>
        )}
      </header>

      {aviso && (
        <p className="gen_aviso" role="status">
          {aviso}
        </p>
      )}
      {mensaje && (
        <div className="inp_error par_mensaje" role="alert">
          <span>{mensaje}</span>
          {conflicto && (
            <button type="button" className="btn_secundario" onClick={cargarActuales}>
              Cargar valores actuales
            </button>
          )}
        </div>
      )}
      {!algunoEditable && grupos.length > 0 && (
        <p className="gen_aviso">Puedes consultar los parámetros, pero no modificarlos.</p>
      )}

      {grupos.length === 0 ? (
        <section className="lay_tarjeta">
          <p className="lay_tarjetaVacio">No tienes acceso a ningún grupo de parámetros.</p>
        </section>
      ) : (
        <div className="par_cuerpo">
          <nav className="lay_tarjeta par_indice" aria-label="Grupos de parámetros">
            <p className="par_indiceTitulo">Grupos</p>
            <ul>
              {grupos.map((g) => {
                const n = cambiosPorGrupo(g.id);
                const visible = filtrados.some((f) => f.id === g.id);
                return (
                  <li key={g.id}>
                    <button
                      type="button"
                      className={`par_indiceEnlace${visible ? '' : ' par_indiceOculto'}`}
                      onClick={() => irAGrupo(g.id)}
                      disabled={!visible}
                    >
                      <span className="par_indiceNombre">
                        {g.titulo}
                        {!g.puedeEditar && (
                          <span className="par_indiceCandado" title="Solo consulta">
                            <Icono nombre="candado" />
                            <span className="gen_soloLectores">(solo consulta)</span>
                          </span>
                        )}
                      </span>
                      {n > 0 ? (
                        <span className="par_indiceCambios" title={plural(n, 'cambio sin guardar', 'cambios sin guardar')}>
                          {n}
                          <span className="gen_soloLectores"> sin guardar</span>
                        </span>
                      ) : (
                        <span className="par_indiceCuenta">{g.parametros.length}</span>
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          </nav>

          <form className="par_grupos" onSubmit={intentarGuardar} noValidate>
            {filtrados.length === 0 && (
              <section className="lay_tarjeta">
                <p className="lay_tarjetaVacio">Ningún parámetro coincide con la búsqueda.</p>
              </section>
            )}

            {filtrados.map((g) => (
              <section
                key={g.id}
                ref={(el) => {
                  secciones.current[g.id] = el;
                }}
                className="lay_tarjeta par_grupo"
                aria-labelledby={`${id}-g${g.id}`}
              >
                <div className="lay_tarjetaCabecera par_grupoCabecera">
                  <div>
                    <h2 id={`${id}-g${g.id}`}>{g.titulo}</h2>
                    {g.descripcion && <p>{g.descripcion}</p>}
                  </div>
                  {!g.puedeEditar && (
                    <span className="par_etiquetaConsulta">
                      <Icono nombre="candado" />
                      Solo consulta
                    </span>
                  )}
                </div>

                <div className="par_lista">
                  {g.parametros.map((p) => {
                    const editable = g.puedeEditar && p.editable;
                    const borrador = borradores[p.id];
                    const valor = borrador ?? p.valor;
                    const modificado = estaModificado(p, borrador);
                    const errorLocal = modificado ? revisarValor(valor, p.tipoDato, p.reglas).error : null;
                    const error = erroresServidor[p.id] ?? errorLocal;
                    const idCampo = `${id}-p${p.id}`;
                    const idError = `${idCampo}-error`;
                    return (
                      <div key={p.id} className={`par_fila${modificado ? ' par_filaModificada' : ''}${error ? ' par_filaError' : ''}`}>
                        <div className="par_etiqueta">
                          {editable ? (
                            <label htmlFor={idCampo} className="par_nombre">
                              {p.nombre}
                            </label>
                          ) : (
                            <p className="par_nombre">{p.nombre}</p>
                          )}
                          {modificado && <span className="par_etiquetaModificado">Sin guardar</span>}
                          {p.descripcion && <p className="par_descripcion">{p.descripcion}</p>}
                          <p className="par_clave">{p.clave}</p>
                        </div>

                        <div className="par_control">
                          {editable ? (
                            <div className="inp_campo par_campo">
                              <Control
                                p={p}
                                idCampo={idCampo}
                                valor={valor}
                                error={error}
                                idError={idError}
                                alCambiar={(v) => cambiar(p, v)}
                              />
                            </div>
                          ) : (
                            <p className={`par_valorFijo${p.valor === '' && p.tipoDato !== 'booleano' ? ' par_valorVacio' : ''}`}>
                              {textoValor(p.valor, p.tipoDato, p.reglas)}
                              {!p.editable && g.puedeEditar && <span className="par_fijoSistema">Lo fija el sistema</span>}
                            </p>
                          )}
                          {error && (
                            <span id={idError} className="inp_errorCampo">
                              {error}
                            </span>
                          )}
                          <p className="par_meta">
                            {modificado ? (
                              <>
                                Guardado: <strong>{textoValor(p.valor, p.tipoDato, p.reglas)}</strong>
                                <button type="button" className="btn_enlace par_deshacer" onClick={() => deshacer(p)}>
                                  Deshacer
                                </button>
                              </>
                            ) : p.actualizadoEn ? (
                              `Modificado el ${formatoFechaHora(p.actualizadoEn)}${p.actualizadoPor ? ` por ${p.actualizadoPor}` : ''}`
                            ) : (
                              'Valor inicial'
                            )}
                          </p>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            ))}

            {algunoEditable && (
              <div className={`par_barra${hayCambios ? ' par_barraActiva' : ''}`}>
                <p className="par_barraTexto" role="status">
                  {hayCambios
                    ? plural(cambios.length, 'cambio sin guardar', 'cambios sin guardar') +
                      (conErrores.length ? ` · ${plural(conErrores.length, 'con error', 'con error')}` : '')
                    : 'Sin cambios'}
                </p>
                <button type="button" className="btn_secundario" onClick={descartar} disabled={!hayCambios || guardando}>
                  Descartar
                </button>
                <button type="submit" className="btn_primario" disabled={!hayCambios || guardando}>
                  Guardar cambios
                </button>
              </div>
            )}
          </form>
        </div>
      )}

      <DialogoConfirmar
        abierto={revisar}
        titulo={cambios.length === 1 ? 'Guardar 1 cambio' : `Guardar ${cambios.length} cambios`}
        textoConfirmar="Guardar"
        ocupado={guardando}
        alConfirmar={guardar}
        alCancelar={() => setRevisar(false)}
      >
        <p>Los nuevos valores se aplican de inmediato en todo el sistema.</p>
        <ul className="par_resumenCambios">
          {cambios.map(({ p, valor }) => (
            <li key={p.id}>
              <span className="par_resumenNombre">
                {p.nombre} <span className="par_resumenGrupo">· {p.grupo.titulo}</span>
              </span>
              <span className="par_resumenValores">
                <span className="par_resumenAntes">{textoValor(p.valor, p.tipoDato, p.reglas)}</span>
                <span aria-label="cambia a"> → </span>
                <strong>{textoValor(valor, p.tipoDato, p.reglas)}</strong>
              </span>
            </li>
          ))}
        </ul>
        {cambios.some(({ p }) => p.clave.startsWith('seguridad_')) && (
          <p className="par_resumenAviso">
            Los cambios de seguridad aplican a las sesiones desde su próxima renovación.
          </p>
        )}
      </DialogoConfirmar>
    </div>
  );
}
