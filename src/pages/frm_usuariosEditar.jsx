import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useAuth } from '../auth/ctx_auth.jsx';
import { usePestana } from '../components/cmp_pestanas.jsx';
import DialogoConfirmar from '../components/cmp_dialogoConfirmar.jsx';
import { editarUsuario, listarCatalogosUsuario, listarUsuarios, obtenerUsuario } from '../api/api_usuarios.js';
import { emitir, escuchar } from '../utl_eventos.js';
import { formatoFechaHora } from '../utl_formato.js';
import {
  MAX_CONTRASENA,
  MIN_CONTRASENA,
  aUsuario,
  estadoUsuario,
  validarCampoUsuario,
  validarUsuario,
} from '../utl_usuarios.js';
import UsuarioEditarPermisos from './frm_usuariosEditarPermisos.jsx';

// Pantalla para editar un usuario. Se abre en su propia pestaña (usuarios/editar/:id), así que se
// pueden tener varios usuarios abiertos a la vez para compararlos.
//   - Sin el permiso usuarios.editar se muestra solo para consulta.
//   - Sobre uno mismo no se puede cambiar el tipo, desactivarse ni restablecer la contraseña.
//   - Si otra persona (u otra pestaña) cambia el usuario mientras se edita, el servidor rechaza el
//     guardado (409 "modificado") y se ofrece cargar los datos actuales.

const CAMPOS_DATOS = ['nombre', 'usuario', 'correo', 'idTipo', 'idSucursal'];
const CAMPOS_CONTRASENA = ['contrasena', 'confirmar'];

// Datos del formulario (textos) a partir del usuario que devuelve el servidor.
const datosDe = (u) => ({
  nombre: u.nombre,
  usuario: u.usuario,
  correo: u.correo ?? '',
  idTipo: String(u.tipo.id),
  idSucursal: String(u.sucursal.id),
  activo: u.activo,
  contrasena: '',
  confirmar: '',
});

// Lo que el servidor compara para saber si alguien cambió el usuario mientras se editaba.
const originalDe = (u) => ({
  usuario: u.usuario,
  nombre: u.nombre,
  correo: u.correo,
  idTipo: u.tipo.id,
  idSucursal: u.sucursal.id,
  activo: u.activo,
});

export default function UsuarioEditar({ idUsuario }) {
  const { usuario: actual, tienePermiso } = useAuth();
  const pestana = usePestana();
  const id = useId();
  const formRef = useRef(null);
  const puedeEditar = tienePermiso('usuarios.editar');
  const esPropio = actual.id === idUsuario;

  const [usuario, setUsuario] = useState(null); // como está guardado
  const [errorCarga, setErrorCarga] = useState('');
  const [catalogos, setCatalogos] = useState(null);
  const [lista, setLista] = useState([]); // todos los usuarios, para avisar de repetidos
  const [datos, setDatos] = useState(null);
  const [restablecer, setRestablecer] = useState(false);
  const [desbloquear, setDesbloquear] = useState(false);
  const [verContrasena, setVerContrasena] = useState(false);
  const [errores, setErrores] = useState({});
  const [mensaje, setMensaje] = useState(''); // error general
  const [aviso, setAviso] = useState('');
  const [conflicto, setConflicto] = useState(null); // datos actuales cuando otro modificó el usuario
  const [cambioExterno, setCambioExterno] = useState(false); // se guardó en otra pestaña mientras había cambios
  const [guardando, setGuardando] = useState(false);
  const [confirmarDesactivar, setConfirmarDesactivar] = useState(false);

  function cargarDatos(u) {
    setUsuario(u);
    setDatos(datosDe(u));
    setRestablecer(false);
    setDesbloquear(false);
    setVerContrasena(false);
    setErrores({});
    setConflicto(null);
    setCambioExterno(false);
  }

  // Carga inicial: el usuario, la lista (repetidos) y, si puede editar, tipos y sucursales.
  useEffect(() => {
    let vigente = true;
    Promise.all([obtenerUsuario(idUsuario), listarUsuarios(), puedeEditar ? listarCatalogosUsuario() : null])
      .then(([u, todos, cat]) => {
        if (!vigente) return;
        cargarDatos(u);
        setLista(todos);
        setCatalogos(cat);
      })
      .catch((e) => vigente && setErrorCarga(e.message));
    return () => {
      vigente = false;
    };
  }, [idUsuario, puedeEditar]);

  // Un tipo creado, renombrado o desactivado cambia las opciones de «Tipo de usuario».
  useEffect(() => {
    if (!puedeEditar) return undefined;
    return escuchar('tipoUsuarioGuardado', () =>
      listarCatalogosUsuario()
        .then(setCatalogos)
        .catch(() => {}), // se conservan las opciones actuales; el servidor valida al guardar
    );
  }, [puedeEditar]);

  const hayCambios = useMemo(() => {
    if (!usuario || !datos) return false;
    const base = datosDe(usuario);
    return (
      CAMPOS_DATOS.some((c) => datos[c].trim() !== base[c]) ||
      datos.activo !== base.activo ||
      (restablecer && Boolean(datos.contrasena || datos.confirmar)) ||
      desbloquear
    );
  }, [usuario, datos, restablecer, desbloquear]);

  // Texto de la pestaña y marca de cambios sin guardar.
  useEffect(() => {
    if (usuario) pestana?.ponerTitulo(usuario.nombre);
  }, [usuario, pestana]);
  useEffect(() => {
    pestana?.ponerCambiosPendientes(hayCambios);
  }, [hayCambios, pestana]);

  // Usuarios guardados en otras pantallas (lista, otras pestañas).
  const hayCambiosRef = useRef(hayCambios);
  hayCambiosRef.current = hayCambios;
  useEffect(
    () =>
      escuchar('usuarioGuardado', (u) => {
        setLista((l) => (l.some((x) => x.id === u.id) ? l.map((x) => (x.id === u.id ? u : x)) : [...l, u]));
        if (u.id !== idUsuario) return;
        // Sin cambios propios se actualiza directo; con cambios se avisa y se conservan.
        if (hayCambiosRef.current) setCambioExterno(true);
        else cargarDatos(u);
      }),
    [idUsuario],
  );

  if (errorCarga) {
    return (
      <div className="usr_pantalla">
        <h1 className="gen_tituloPagina">Usuario #{idUsuario}</h1>
        <p className="inp_error" role="alert">
          {errorCarga}
        </p>
      </div>
    );
  }
  if (!usuario || !datos) return <p className="gen_textoSecundario">Cargando…</p>;

  const soloLectura = !puedeEditar;
  const opciones = { usuarios: lista, idPropio: idUsuario };
  const camposAValidar = restablecer ? [...CAMPOS_DATOS, ...CAMPOS_CONTRASENA] : CAMPOS_DATOS;

  function cambiar(campo, valor) {
    setDatos((d) => ({ ...d, [campo]: valor }));
    setErrores(({ [campo]: _quitado, ...resto }) => resto);
    setAviso('');
  }

  function revisar(campo) {
    if (!datos[campo]) return;
    const problema = validarCampoUsuario(campo, datos, opciones);
    if (problema) setErrores((e) => ({ ...e, [campo]: problema }));
  }

  function mostrarErrores(campos, texto) {
    setErrores(campos);
    setMensaje(texto);
    setAviso('');
    const orden = [...CAMPOS_DATOS, 'activo', ...CAMPOS_CONTRASENA];
    const primero = orden.find((c) => campos[c]);
    if (primero) requestAnimationFrame(() => formRef.current?.querySelector(`[name="${primero}"]`)?.focus());
  }

  function descartar() {
    cargarDatos(usuario);
    setMensaje('');
    setAviso('');
  }

  function alternarRestablecer(si) {
    setRestablecer(si);
    setDatos((d) => ({ ...d, contrasena: '', confirmar: '' }));
    setErrores(({ contrasena: _c, confirmar: _f, ...resto }) => resto);
  }

  function guardar(e) {
    e.preventDefault();
    const locales = validarUsuario(camposAValidar, datos, opciones);
    if (Object.keys(locales).length) {
      mostrarErrores(locales, 'Revisa los campos marcados.');
      return;
    }
    // Desactivar cierra sus sesiones: se confirma antes.
    if (usuario.activo && !datos.activo) setConfirmarDesactivar(true);
    else enviar();
  }

  async function enviar() {
    setConfirmarDesactivar(false);
    setGuardando(true);
    setMensaje('');
    setAviso('');
    try {
      const guardado = await editarUsuario(idUsuario, {
        usuario: datos.usuario.trim(),
        nombre: datos.nombre.trim(),
        correo: datos.correo.trim(),
        idTipo: Number(datos.idTipo),
        idSucursal: Number(datos.idSucursal),
        activo: datos.activo,
        ...(restablecer && { contrasena: datos.contrasena }),
        desbloquear,
        original: originalDe(usuario),
      });
      const textos = ['Se guardaron los cambios.'];
      if (restablecer) textos.push('La contraseña temporal quedó asignada; deberá cambiarla en su próximo ingreso.');
      if (usuario.activo && !guardado.activo) textos.push('El usuario quedó inactivo y se cerraron sus sesiones.');
      cargarDatos(guardado);
      setAviso(textos.join(' '));
      emitir('usuarioGuardado', guardado);
    } catch (err) {
      if (err.codigo === 'modificado') {
        setConflicto(err.detalles.usuario);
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
    const u = conflicto;
    cargarDatos(u);
    setMensaje('');
    setAviso('Se cargaron los datos actuales. Vuelve a hacer tus cambios.');
    emitir('usuarioGuardado', u);
  }

  async function recargar() {
    try {
      cargarDatos(await obtenerUsuario(idUsuario));
      setMensaje('');
    } catch (err) {
      setMensaje(err.message);
    }
  }

  // Propiedades comunes de un campo: valor, validación al salir y marca de error.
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

  // Opciones de los select: los activos y, si el actual ya no lo está, también el actual.
  const tipos = catalogos?.tipos ?? [];
  const sucursales = catalogos?.sucursales ?? [];
  const opcionesTipo = tipos.some((t) => t.id === usuario.tipo.id)
    ? tipos
    : [...tipos, { ...usuario.tipo, nombre: `${usuario.tipo.nombre}${catalogos ? ' (inactivo)' : ''}` }];
  const opcionesSucursal = sucursales.some((s) => s.id === usuario.sucursal.id)
    ? sucursales
    : [...sucursales, { ...usuario.sucursal, nombre: `${usuario.sucursal.nombre}${catalogos ? ' (inactiva)' : ''}` }];
  const tipoElegido = tipos.find((t) => String(t.id) === datos.idTipo);

  const estado = estadoUsuario(usuario);
  const obligatorio = !soloLectura && <span className="inp_requerido">*</span>;

  return (
    <div className="usr_pantalla">
      <header className="usr_cabecera">
        <div>
          <h1 className="gen_tituloPagina">
            {usuario.nombre}
            {esPropio && <span className="usr_tu"> (tú)</span>}
          </h1>
          <p className="gen_textoSecundario usr_resumen">
            {usuario.usuario} · <span className={`eti_estado usr_estado ${estado.clase}`}>{estado.texto}</span>
          </p>
        </div>
      </header>

      {soloLectura && (
        <p className="gen_aviso" role="status">
          Solo puedes consultar este usuario: no tienes el permiso para editar usuarios.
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
          <span>Este usuario se guardó desde otra pantalla mientras lo editabas.</span>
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
            <h2 id={`${id}-datos`}>Datos del usuario</h2>
          </div>

          <label className="inp_campo">
            <span>Nombre completo {obligatorio}</span>
            <input
              {...propsCampo('nombre')}
              onChange={(e) => cambiar('nombre', e.target.value)}
              maxLength={120}
              autoComplete="off"
            />
            {mensajeCampo('nombre')}
          </label>

          <div className="usr_formularioFila">
            <label className="inp_campo">
              <span>Usuario {obligatorio}</span>
              <input
                {...propsCampo('usuario')}
                onChange={(e) => cambiar('usuario', aUsuario(e.target.value))}
                maxLength={40}
                autoComplete="off"
                spellCheck={false}
              />
              {mensajeCampo('usuario') ??
                (!soloLectura && datos.usuario !== usuario.usuario && (
                  <span className="inp_ayuda">Desde que se guarde, deberá iniciar sesión con «{datos.usuario}».</span>
                ))}
            </label>
            <label className="inp_campo">
              <span>
                Correo {!soloLectura && <span className="usr_opcional">(opcional)</span>}
              </span>
              <input
                {...propsCampo('correo')}
                type="email"
                onChange={(e) => cambiar('correo', e.target.value)}
                maxLength={120}
                autoComplete="off"
              />
              {mensajeCampo('correo')}
            </label>
          </div>

          <div className="usr_formularioFila">
            <label className="inp_campo">
              <span>Tipo de usuario {obligatorio}</span>
              <select
                {...propsCampo('idTipo')}
                disabled={soloLectura || guardando || esPropio}
                onChange={(e) => cambiar('idTipo', e.target.value)}
              >
                {opcionesTipo.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.nombre}
                  </option>
                ))}
              </select>
              {mensajeCampo('idTipo') ??
                (esPropio && !soloLectura ? (
                  <span className="inp_ayuda">No puedes cambiar tu propio tipo de usuario.</span>
                ) : (
                  tipoElegido?.descripcion && <span className="inp_ayuda">{tipoElegido.descripcion}</span>
                ))}
            </label>
            <label className="inp_campo">
              <span>Sucursal {obligatorio}</span>
              <select {...propsCampo('idSucursal')} onChange={(e) => cambiar('idSucursal', e.target.value)}>
                {opcionesSucursal.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.nombre}
                    {s.esPrincipal ? ' (principal)' : ''}
                  </option>
                ))}
              </select>
              {mensajeCampo('idSucursal')}
            </label>
          </div>
        </section>

        <section className="lay_tarjeta usr_formulario" aria-labelledby={`${id}-acceso`}>
          <div className="lay_tarjetaCabecera">
            <h2 id={`${id}-acceso`}>Acceso</h2>
          </div>

          <dl className="usr_datosAcceso">
            <div>
              <dt>Último acceso</dt>
              <dd>{usuario.ultimoAcceso ? formatoFechaHora(usuario.ultimoAcceso) : 'Nunca'}</dd>
            </div>
            <div>
              <dt>Creado</dt>
              <dd>{usuario.creadoEn ? formatoFechaHora(usuario.creadoEn) : '—'}</dd>
            </div>
            <div>
              <dt>Contraseña</dt>
              <dd>{usuario.debeCambiarContrasena ? 'Temporal: debe cambiarla al ingresar' : 'Definida por el usuario'}</dd>
            </div>
          </dl>

          <label className="usr_casilla">
            <input
              type="checkbox"
              name="activo"
              checked={datos.activo}
              disabled={soloLectura || guardando || esPropio}
              onChange={(e) => cambiar('activo', e.target.checked)}
              {...marca('activo')}
            />
            <span>
              Usuario activo
              <span className="inp_ayuda usr_casillaAyuda">
                {esPropio && !soloLectura
                  ? 'No puedes desactivar tu propio usuario.'
                  : 'Si se desactiva no podrá iniciar sesión y se cierran sus sesiones abiertas.'}
              </span>
            </span>
          </label>
          {mensajeCampo('activo')}

          {usuario.bloqueado && !soloLectura && !restablecer && (
            <label className="usr_casilla">
              <input
                type="checkbox"
                checked={desbloquear}
                disabled={guardando}
                onChange={(e) => setDesbloquear(e.target.checked)}
              />
              <span>
                Desbloquear
                <span className="inp_ayuda usr_casillaAyuda">
                  Está bloqueado por demasiados intentos fallidos. Podrá volver a intentar con su contraseña actual.
                </span>
              </span>
            </label>
          )}

          {!soloLectura && !esPropio && (
            <>
              <label className="usr_casilla">
                <input
                  type="checkbox"
                  checked={restablecer}
                  disabled={guardando}
                  onChange={(e) => alternarRestablecer(e.target.checked)}
                />
                <span>
                  Asignar una contraseña temporal nueva
                  <span className="inp_ayuda usr_casillaAyuda">
                    Para cuando la olvidó. Se cierran sus sesiones, se desbloquea y deberá cambiarla al ingresar.
                  </span>
                </span>
              </label>

              {restablecer && (
                <>
                  <div className="usr_formularioFila">
                    <label className="inp_campo">
                      <span>Contraseña temporal {obligatorio}</span>
                      <input
                        {...propsCampo('contrasena')}
                        type={verContrasena ? 'text' : 'password'}
                        onChange={(e) => cambiar('contrasena', e.target.value)}
                        maxLength={MAX_CONTRASENA}
                        autoComplete="new-password"
                      />
                      {mensajeCampo('contrasena')}
                    </label>
                    <label className="inp_campo">
                      <span>Confirmar contraseña {obligatorio}</span>
                      <input
                        {...propsCampo('confirmar')}
                        type={verContrasena ? 'text' : 'password'}
                        onChange={(e) => cambiar('confirmar', e.target.value)}
                        maxLength={MAX_CONTRASENA}
                        autoComplete="new-password"
                      />
                      {mensajeCampo('confirmar')}
                    </label>
                  </div>
                  <label className="usr_verContrasena">
                    <input
                      type="checkbox"
                      checked={verContrasena}
                      onChange={(e) => setVerContrasena(e.target.checked)}
                    />
                    Mostrar contraseña
                  </label>
                  <p className="inp_ayuda">
                    Al menos {MIN_CONTRASENA} caracteres, con letras y números, sin incluir el usuario.
                  </p>
                </>
              )}
            </>
          )}
          {esPropio && !soloLectura && (
            <p className="inp_ayuda">Tu propia contraseña se cambia desde «Cambiar contraseña».</p>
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
            <button type="submit" className="btn_primario" disabled={!hayCambios || guardando || !catalogos}>
              {guardando ? 'Guardando…' : 'Guardar cambios'}
            </button>
          </div>
        )}
      </form>

      <UsuarioEditarPermisos usuario={usuario} idTipoNuevo={datos.idTipo} />

      <DialogoConfirmar
        abierto={confirmarDesactivar}
        titulo={`¿Desactivar a ${usuario.nombre}?`}
        textoConfirmar="Guardar y desactivar"
        peligroso
        ocupado={guardando}
        alConfirmar={enviar}
        alCancelar={() => setConfirmarDesactivar(false)}
      >
        <p>No podrá iniciar sesión y se cerrarán sus sesiones abiertas.</p>
        <p>Su historial y sus permisos se conservan; puedes activarlo de nuevo cuando quieras.</p>
      </DialogoConfirmar>
    </div>
  );
}
