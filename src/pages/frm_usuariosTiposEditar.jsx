import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useAuth } from '../auth/ctx_auth.jsx';
import { usePestana } from '../components/cmp_pestanas.jsx';
import DialogoConfirmar from '../components/cmp_dialogoConfirmar.jsx';
import { listarPermisos } from '../api/api_permisos.js';
import { editarTipoUsuario, listarTiposUsuario, obtenerTipoUsuario } from '../api/api_usuariosTipos.js';
import { emitir, escuchar } from '../utl_eventos.js';
import { formatoFechaHora } from '../utl_formato.js';
import { agruparPermisos, cadenaPadres, nombreGrupo } from '../utl_permisos.js';
import { MAX_DESCRIPCION_TIPO, MAX_NOMBRE_TIPO, validarCampoTipo, validarTipo } from '../utl_usuariosTipos.js';

// Pantalla para editar un tipo de usuario. Se abre en su propia pestaña (usuarios/tipos/editar/:id).
//   - Datos: nombre, descripción y si está activo.
//   - Permisos: los que heredan todos los usuarios de este tipo (solo permisos activos).
//   - Sin el permiso usuarios.permisos se muestra solo para consulta.
//   - No se desactiva un tipo con usuarios activos. En el tipo propio no se puede quitar
//     «Asignar tipos y permisos» (usuarios.permisos) ni los accesos de los que depende.
//     El servidor también lo revisa.
//   - Jerarquía: al marcar una acción se marcan también su aplicativo y su módulo. Un permiso
//     marcado cuyo acceso de arriba no está marcado se señala "Sin efecto".
//   - Si otra persona (u otra pestaña) cambia el tipo mientras se edita, el servidor rechaza el
//     guardado (409 "modificado") y se ofrece cargar los datos actuales.

const CAMPOS_DATOS = ['nombre', 'descripcion'];
const PERMISO_ADMINISTRAR = 'usuarios.permisos';

const plural = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;

// Compara sin distinguir mayúsculas ni tildes.
const normalizar = (texto) =>
  (texto ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();

const datosDe = (t) => ({
  nombre: t.nombre,
  descripcion: t.descripcion ?? '',
  activo: t.activo,
  permisos: [...t.permisos].sort((a, b) => a - b),
});

// Lo que el servidor compara para saber si alguien cambió el tipo mientras se editaba.
const originalDe = (t) => ({ nombre: t.nombre, descripcion: t.descripcion, activo: t.activo, permisos: t.permisos });
const mismosDatos = (a, b) => JSON.stringify(datosDe(a)) === JSON.stringify(datosDe(b));

export default function UsuariosTiposEditar({ idTipo }) {
  const { usuario: actual, tienePermiso } = useAuth();
  const pestana = usePestana();
  const id = useId();
  const formRef = useRef(null);
  const puedeEditar = tienePermiso(PERMISO_ADMINISTRAR);
  const esPropio = actual.tipo?.id === idTipo;

  const [tipo, setTipo] = useState(null); // como está guardado
  const [errorCarga, setErrorCarga] = useState('');
  const [tipos, setTipos] = useState([]); // todos, para avisar de nombres repetidos
  const [catalogo, setCatalogo] = useState(null); // permisos activos del sistema
  const [datos, setDatos] = useState(null);
  const [busqueda, setBusqueda] = useState('');
  const [errores, setErrores] = useState({});
  const [mensaje, setMensaje] = useState('');
  const [aviso, setAviso] = useState('');
  const [conflicto, setConflicto] = useState(null);
  const [cambioExterno, setCambioExterno] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [confirmarDesactivar, setConfirmarDesactivar] = useState(false);
  const [autoMarcados, setAutoMarcados] = useState(''); // aviso de accesos marcados solos

  function cargarDatos(t) {
    setTipo(t);
    setDatos(datosDe(t));
    setErrores({});
    setConflicto(null);
    setCambioExterno(false);
  }

  useEffect(() => {
    let vigente = true;
    Promise.all([obtenerTipoUsuario(idTipo), listarTiposUsuario(), listarPermisos()])
      .then(([t, todos, { permisos }]) => {
        if (!vigente) return;
        cargarDatos(t);
        setTipos(todos);
        setCatalogo(permisos.filter((p) => p.activo));
      })
      .catch((e) => vigente && setErrorCarga(e.message));
    return () => {
      vigente = false;
    };
  }, [idTipo]);

  const hayCambios = useMemo(() => {
    if (!tipo || !datos) return false;
    const base = datosDe(tipo);
    return (
      CAMPOS_DATOS.some((c) => datos[c].trim() !== base[c]) ||
      datos.activo !== base.activo ||
      JSON.stringify(datos.permisos) !== JSON.stringify(base.permisos)
    );
  }, [tipo, datos]);

  useEffect(() => {
    if (tipo) pestana?.ponerTitulo(tipo.nombre);
  }, [tipo, pestana]);
  useEffect(() => {
    pestana?.ponerCambiosPendientes(hayCambios);
  }, [hayCambios, pestana]);

  // Cambios hechos desde otras pantallas: otra pestaña de este tipo, la pantalla de Permisos
  // (cambia qué tipos tienen cada permiso) o la de usuarios (cambia cuántos usuarios tiene).
  const estadoRef = useRef({ hayCambios, tipo });
  estadoRef.current = { hayCambios, tipo };
  useEffect(() => {
    let vigente = true;
    async function refrescar() {
      try {
        const [t, todos, { permisos }] = await Promise.all([obtenerTipoUsuario(idTipo), listarTiposUsuario(), listarPermisos()]);
        if (!vigente) return;
        setTipos(todos);
        setCatalogo(permisos.filter((p) => p.activo));
        const { hayCambios: pendientes, tipo: guardado } = estadoRef.current;
        if (guardado && mismosDatos(t, guardado)) setTipo(t); // solo cambiaron los totales
        else if (pendientes) setCambioExterno(true);
        else cargarDatos(t);
      } catch {
        // Sin conexión: se intentará en el próximo aviso; al guardar el servidor revisa igual.
      }
    }
    const dejar = [
      escuchar('tipoUsuarioGuardado', (t) => t.id === idTipo && refrescar()),
      escuchar('permisoGuardado', refrescar),
      escuchar('usuarioGuardado', refrescar),
    ];
    return () => {
      vigente = false;
      dejar.forEach((fn) => fn());
    };
  }, [idTipo]);

  const porId = useMemo(() => new Map((catalogo ?? []).map((p) => [p.id, p])), [catalogo]);

  const grupos = useMemo(() => {
    if (!catalogo) return [];
    const termino = normalizar(busqueda.trim());
    const lista = termino
      ? catalogo.filter((p) =>
          [p.nombre, p.codigo, p.descripcion, nombreGrupo(p.modulo)].some((v) => normalizar(v).includes(termino)),
        )
      : catalogo;
    return agruparPermisos(lista);
  }, [catalogo, busqueda]);

  if (errorCarga) {
    return (
      <div className="usr_pantalla">
        <h1 className="gen_tituloPagina">Tipo de usuario #{idTipo}</h1>
        <p className="inp_error" role="alert">
          {errorCarga}
        </p>
      </div>
    );
  }
  if (!tipo || !datos || !catalogo) return <p className="gen_textoSecundario">Cargando…</p>;

  const soloLectura = !puedeEditar;
  const opciones = { tipos, idPropio: idTipo };
  const base = datosDe(tipo);
  const elegidos = new Set(datos.permisos);
  const agregados = datos.permisos.filter((p) => !base.permisos.includes(p)).length;
  const quitados = base.permisos.filter((p) => !elegidos.has(p)).length;
  // En el tipo propio no se puede quitar «Asignar tipos y permisos» ni los accesos de los que
  // depende (aplicativo Usuarios y módulo Administración): te quedarías sin poder administrarlos.
  const administrar = catalogo.find((p) => p.codigo === PERMISO_ADMINISTRAR);
  const intocables = new Set(
    administrar ? [administrar.id, ...cadenaPadres(administrar, porId).filter((p) => !p.falta).map((p) => p.id)] : [],
  );
  const bloqueado = (p) => esPropio && intocables.has(p.id) && base.permisos.includes(p.id);
  // Accesos de arriba que le faltan a un permiso marcado (si hay, no tiene efecto).
  const faltantes = (p) => cadenaPadres(p, porId).filter((padre) => padre.falta || !elegidos.has(padre.id));
  const sinEfecto = datos.permisos.filter((idP) => porId.has(idP) && faltantes(porId.get(idP)).length > 0).length;
  // No se desactiva con usuarios activos (si ya está inactivo, sí se puede activar).
  const noDesactivable = tipo.activo && tipo.usuariosActivos > 0;

  function cambiar(campo, valor) {
    setDatos((d) => ({ ...d, [campo]: valor }));
    setErrores(({ [campo]: _quitado, ...resto }) => resto);
    setAviso('');
    setAutoMarcados('');
  }

  function revisar(campo) {
    if (!datos[campo]) return;
    const problema = validarCampoTipo(campo, datos, opciones);
    if (problema) setErrores((e) => ({ ...e, [campo]: problema }));
  }

  // Marca o desmarca permisos. "ids" puede ser uno o todos los de un grupo.
  // Al marcar, también se marcan los accesos de arriba (aplicativo y módulo): sin ellos no tendría efecto.
  function alternarPermisos(ids, marcar) {
    const lista = new Set(datos.permisos);
    const agregadosSolos = [];
    for (const idPermiso of ids) {
      if (!marcar) {
        lista.delete(idPermiso);
        continue;
      }
      lista.add(idPermiso);
      const permiso = porId.get(idPermiso);
      if (!permiso) continue;
      for (const padre of cadenaPadres(permiso, porId)) {
        if (padre.falta || lista.has(padre.id)) continue;
        lista.add(padre.id);
        if (!ids.includes(padre.id)) agregadosSolos.push(padre.nombre);
      }
    }
    cambiar(
      'permisos',
      [...lista].sort((a, b) => a - b),
    );
    if (agregadosSolos.length) {
      setAutoMarcados(
        `También se marcó ${agregadosSolos.map((n) => `«${n}»`).join(' y ')}: sin ${agregadosSolos.length === 1 ? 'ese acceso' : 'esos accesos'} no tendría efecto.`,
      );
    }
  }

  function mostrarErrores(campos, texto) {
    setErrores(campos);
    setMensaje(texto);
    setAviso('');
    const primero = [...CAMPOS_DATOS, 'activo'].find((c) => campos[c]);
    if (primero) requestAnimationFrame(() => formRef.current?.querySelector(`[name="${primero}"]`)?.focus());
    else if (campos.permisos) {
      requestAnimationFrame(() => formRef.current?.querySelector(`#${CSS.escape(`${id}-permisos`)}`)?.scrollIntoView({ block: 'start' }));
    }
  }

  function descartar() {
    cargarDatos(tipo);
    setMensaje('');
    setAviso('');
  }

  function guardar(e) {
    e.preventDefault();
    const locales = validarTipo(CAMPOS_DATOS, datos, opciones);
    if (Object.keys(locales).length) {
      mostrarErrores(locales, 'Revisa los campos marcados.');
      return;
    }
    if (tipo.activo && !datos.activo) setConfirmarDesactivar(true);
    else enviar();
  }

  async function enviar() {
    setConfirmarDesactivar(false);
    setGuardando(true);
    setMensaje('');
    setAviso('');
    try {
      const guardado = await editarTipoUsuario(idTipo, {
        nombre: datos.nombre.trim().replace(/\s+/g, ' '),
        descripcion: datos.descripcion.trim(),
        activo: datos.activo,
        permisos: datos.permisos,
        original: originalDe(tipo),
      });
      const textos = ['Se guardaron los cambios.'];
      if (agregados || quitados) {
        textos.push(
          `Los ${plural(guardado.usuarios, 'usuario', 'usuarios')} de este tipo ya tienen los permisos nuevos, aunque tengan una sesión abierta.`,
        );
      }
      if (tipo.activo && !guardado.activo) textos.push('El tipo quedó inactivo: ya no se puede asignar a usuarios.');
      cargarDatos(guardado);
      setAviso(textos.join(' '));
      emitir('tipoUsuarioGuardado', guardado);
    } catch (err) {
      if (err.codigo === 'modificado') {
        setConflicto(err.detalles.tipo);
        setErrores({});
        setMensaje(err.message);
      } else {
        const campos = err.detalles?.campos ?? (err.campo ? { [err.campo]: err.message } : {});
        mostrarErrores(campos, err.message);
      }
    } finally {
      setGuardando(false);
    }
  }

  function cargarActuales() {
    const t = conflicto;
    cargarDatos(t);
    setMensaje('');
    setAviso('Se cargaron los datos actuales. Vuelve a hacer tus cambios.');
    emitir('tipoUsuarioGuardado', t);
  }

  async function recargar() {
    try {
      cargarDatos(await obtenerTipoUsuario(idTipo));
      setMensaje('');
    } catch (err) {
      setMensaje(err.message);
    }
  }

  const marca = (campo) =>
    errores[campo] ? { 'aria-invalid': 'true', 'aria-describedby': `${id}-${campo}-error` } : {};
  const mensajeCampo = (campo) =>
    errores[campo] ? (
      <span id={`${id}-${campo}-error`} className="inp_errorCampo">
        {errores[campo]}
      </span>
    ) : null;
  const propsCampo = (campo) => ({
    name: campo,
    value: datos[campo],
    onBlur: () => revisar(campo),
    disabled: soloLectura || guardando,
    ...marca(campo),
  });

  const obligatorio = !soloLectura && <span className="inp_requerido">*</span>;
  const inactivos = tipo.usuarios - tipo.usuariosActivos;

  return (
    <div className="usr_pantalla">
      <header className="usr_cabecera">
        <div>
          <h1 className="gen_tituloPagina">
            {tipo.nombre}
            {esPropio && <span className="usr_tu"> (tu tipo)</span>}
          </h1>
          <p className="gen_textoSecundario usr_resumen">
            Tipo de usuario ·{' '}
            <span className={`eti_estado usr_estado ${tipo.activo ? 'usr_estadoActivo' : 'usr_estadoInactivo'}`}>
              {tipo.activo ? 'Activo' : 'Inactivo'}
            </span>
          </p>
        </div>
      </header>

      {soloLectura && (
        <p className="gen_aviso" role="status">
          Solo puedes consultar este tipo: no tienes el permiso para asignar tipos y permisos.
        </p>
      )}
      {mensaje && (
        <div className="inp_error usr_mensaje" role="alert">
          <span>{mensaje}</span>
          {conflicto && (
            <button type="button" className="btn_secundario" onClick={cargarActuales}>
              Cargar datos actuales
            </button>
          )}
        </div>
      )}
      {cambioExterno && !conflicto && (
        <div className="gen_aviso usr_mensaje" role="status">
          <span>Este tipo se modificó desde otra pantalla mientras lo editabas.</span>
          <button type="button" className="btn_secundario" onClick={recargar}>
            Descartar mis cambios y recargar
          </button>
        </div>
      )}
      {aviso && (
        <p className="gen_aviso" role="status">
          {aviso}
        </p>
      )}

      <form ref={formRef} onSubmit={guardar} noValidate className="usr_edicion">
        <section className="lay_tarjeta usr_formulario" aria-labelledby={`${id}-datos`}>
          <div className="lay_tarjetaCabecera">
            <h2 id={`${id}-datos`}>Datos del tipo</h2>
          </div>

          <label className="inp_campo">
            <span>Nombre {obligatorio}</span>
            <input
              {...propsCampo('nombre')}
              onChange={(e) => cambiar('nombre', e.target.value)}
              maxLength={MAX_NOMBRE_TIPO}
              autoComplete="off"
            />
            {mensajeCampo('nombre') ??
              (!soloLectura && datos.nombre.trim() !== tipo.nombre && tipo.usuarios > 0 && (
                <span className="inp_ayuda">
                  Se verá con el nombre nuevo en sus {plural(tipo.usuarios, 'usuario', 'usuarios')}.
                </span>
              ))}
          </label>

          <label className="inp_campo">
            <span>
              Descripción {!soloLectura && <span className="usr_opcional">(opcional)</span>}
            </span>
            <textarea
              {...propsCampo('descripcion')}
              onChange={(e) => cambiar('descripcion', e.target.value)}
              rows={3}
              maxLength={MAX_DESCRIPCION_TIPO}
            />
            {mensajeCampo('descripcion')}
          </label>

          <label className="usr_casilla">
            <input
              type="checkbox"
              name="activo"
              checked={datos.activo}
              disabled={soloLectura || guardando || noDesactivable}
              onChange={(e) => cambiar('activo', e.target.checked)}
              {...marca('activo')}
            />
            <span>
              Tipo activo
              <span className="inp_ayuda usr_casillaAyuda">
                {noDesactivable
                  ? `No se puede desactivar: tiene ${plural(tipo.usuariosActivos, 'usuario activo', 'usuarios activos')}. Cámbialos a otro tipo o desactívalos antes.`
                  : 'Si se desactiva, ya no se puede asignar a usuarios.'}
              </span>
            </span>
          </label>
          {mensajeCampo('activo')}
        </section>

        <section className="lay_tarjeta usr_formulario" aria-labelledby={`${id}-resumen`}>
          <div className="lay_tarjetaCabecera">
            <h2 id={`${id}-resumen`}>Resumen</h2>
          </div>
          <dl className="usr_datosAcceso">
            <div>
              <dt>Usuarios activos</dt>
              <dd>{tipo.usuariosActivos}</dd>
            </div>
            {inactivos > 0 && (
              <div>
                <dt>Usuarios inactivos</dt>
                <dd>{inactivos}</dd>
              </div>
            )}
            <div>
              <dt>Permisos</dt>
              <dd>
                {base.permisos.length} de {catalogo.length}
              </dd>
            </div>
            <div>
              <dt>Creado</dt>
              <dd>{tipo.creadoEn ? formatoFechaHora(tipo.creadoEn) : '—'}</dd>
            </div>
            {tipo.actualizadoEn && (
              <div>
                <dt>Última modificación</dt>
                <dd>{formatoFechaHora(tipo.actualizadoEn)}</dd>
              </div>
            )}
          </dl>
        </section>

        <section
          id={`${id}-permisos`}
          className="lay_tarjeta usr_formulario usr_tipoPermisos"
          aria-labelledby={`${id}-permisosTitulo`}
        >
          <div className="lay_tarjetaCabecera usr_permisosCabecera">
            <div>
              <h2 id={`${id}-permisosTitulo`}>Permisos del tipo</h2>
              <p>
                Los heredan todos sus usuarios · {datos.permisos.length} de {catalogo.length} marcados
                {(agregados > 0 || quitados > 0) &&
                  ` · sin guardar: ${[agregados && `+${agregados}`, quitados && `−${quitados}`].filter(Boolean).join(' ')}`}
                {sinEfecto > 0 && ` · ${plural(sinEfecto, 'sin efecto', 'sin efecto')}`}
              </p>
            </div>
            <label className="inp_campo usr_tipoBuscar">
              <span>Buscar permiso</span>
              <input
                type="search"
                value={busqueda}
                onChange={(e) => setBusqueda(e.target.value)}
                placeholder="Nombre, código o grupo"
                maxLength={60}
              />
            </label>
          </div>

          {errores.permisos && (
            <p id={`${id}-permisos-error`} className="inp_error" role="alert">
              {errores.permisos}
            </p>
          )}
          {esPropio && !soloLectura && (
            <p className="inp_ayuda">
              Es tu tipo de usuario: no puedes quitarle «Asignar tipos y permisos» ni el acceso a Usuarios y a
              Administración, te quedarías sin poder administrarlos.
            </p>
          )}
          {!soloLectura && (
            <p className="inp_ayuda">
              Un permiso solo tiene efecto si también está marcado el acceso a su aplicativo y a su módulo.
            </p>
          )}
          {autoMarcados && (
            <p className="gen_aviso" role="status">
              {autoMarcados}
            </p>
          )}

          {grupos.length === 0 ? (
            <p className="gen_textoSecundario">Ningún permiso coincide con la búsqueda.</p>
          ) : (
            <div className="usr_tipoGrupos">
              {grupos.map(({ grupo, permisos }) => {
                const editables = permisos.filter((p) => !bloqueado(p)).map((p) => p.id);
                const marcados = permisos.filter((p) => elegidos.has(p.id)).length;
                const todos = marcados === permisos.length;
                return (
                  <fieldset key={grupo} className="usr_tipoGrupo" disabled={soloLectura || guardando}>
                    <legend className="usr_tipoGrupoTitulo">
                      <span>
                        {nombreGrupo(grupo)}{' '}
                        <span className="usr_tipoGrupoCuenta">
                          {marcados}/{permisos.length}
                        </span>
                      </span>
                      {!soloLectura && (
                        <button
                          type="button"
                          className="btn_enlace usr_tipoGrupoBoton"
                          onClick={() => alternarPermisos(editables, !todos)}
                          disabled={editables.length === 0}
                        >
                          {todos ? 'Quitar todos' : 'Marcar todos'}
                        </button>
                      )}
                    </legend>
                    {permisos.map((p) => {
                      const marcado = elegidos.has(p.id);
                      const antes = base.permisos.includes(p.id);
                      const cambio = marcado !== antes ? (marcado ? 'Se agrega' : 'Se quita') : '';
                      const faltan = marcado ? faltantes(p) : [];
                      return (
                        <label key={p.id} className={`usr_tipoPermiso${cambio ? ' usr_tipoPermisoCambio' : ''}`}>
                          <input
                            type="checkbox"
                            checked={marcado}
                            disabled={bloqueado(p)}
                            onChange={(e) => alternarPermisos([p.id], e.target.checked)}
                          />
                          <span className="usr_permisoTexto">
                            <span className="usr_permisoNombre">{p.nombre}</span>
                            {cambio && <span className="usr_permisoMarca usr_tipoCambio">{cambio}</span>}
                            {faltan.length > 0 && (
                              <span className="usr_permisoMarca usr_sinEfecto">
                                Sin efecto: falta{' '}
                                {faltan.map((f) => (f.falta ? 'un permiso inactivo' : `«${f.nombre}»`)).join(' y ')}
                              </span>
                            )}
                            <span className="usr_permisoCodigo">{p.codigo}</span>
                            {p.descripcion && <span className="usr_permisoDetalle">{p.descripcion}</span>}
                          </span>
                        </label>
                      );
                    })}
                  </fieldset>
                );
              })}
            </div>
          )}
        </section>

        {!soloLectura && (
          <div className="usr_edicionAcciones">
            <p className="inp_ayuda">
              <span className="inp_requerido">*</span> Campo obligatorio
            </p>
            <button type="button" className="btn_secundario" onClick={descartar} disabled={!hayCambios || guardando}>
              Descartar cambios
            </button>
            <button type="submit" className="btn_primario" disabled={!hayCambios || guardando}>
              {guardando ? 'Guardando…' : 'Guardar cambios'}
            </button>
          </div>
        )}
      </form>

      <DialogoConfirmar
        abierto={confirmarDesactivar}
        titulo={`¿Desactivar el tipo «${tipo.nombre}»?`}
        textoConfirmar="Guardar y desactivar"
        peligroso
        ocupado={guardando}
        alConfirmar={enviar}
        alCancelar={() => setConfirmarDesactivar(false)}
      >
        <p>Ya no se podrá asignar a usuarios nuevos ni al editar un usuario.</p>
        <p>Sus permisos se conservan; puedes activarlo de nuevo cuando quieras.</p>
      </DialogoConfirmar>
    </div>
  );
}
