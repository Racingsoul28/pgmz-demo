import { useEffect, useId, useRef, useState } from 'react';
import { crearUsuario, listarCatalogosUsuario } from '../api/api_usuarios.js';
import { MAX_CONTRASENA, MIN_CONTRASENA, aUsuario, validarCampoUsuario, validarUsuario } from '../utl_usuarios.js';

// Ventana modal (no abre pestaña) para agregar un usuario.
//   abierto   → muestra u oculta la ventana
//   usuarios  → usuarios ya cargados en la lista, para avisar de repetidos antes de enviar
//   alGuardar → recibe el usuario creado
//   alCerrar  → se cierra sin guardar (Cancelar, Escape)
//
// Los campos que no pasan la validación quedan marcados en rojo con su mensaje debajo.
// Se validan aquí (también al salir de cada campo) y el servidor vuelve a validar, duplicados incluidos.

// Orden de los campos en pantalla: el foco va al primero que tenga error.
const CAMPOS = ['nombre', 'usuario', 'correo', 'idTipo', 'idSucursal', 'contrasena', 'confirmar'];

const VACIO = { nombre: '', usuario: '', correo: '', idTipo: '', idSucursal: '', contrasena: '', confirmar: '' };

export default function UsuarioAgregar({ abierto, usuarios, alGuardar, alCerrar }) {
  const ref = useRef(null);
  const id = useId();
  const [catalogos, setCatalogos] = useState(null); // { tipos, sucursales }
  const [errorCatalogos, setErrorCatalogos] = useState('');
  const [datos, setDatos] = useState(VACIO);
  const [errores, setErrores] = useState({}); // { campo: mensaje }
  const [mensaje, setMensaje] = useState(''); // error general, arriba del formulario
  const [guardando, setGuardando] = useState(false);
  const [verContrasena, setVerContrasena] = useState(false);

  // Sucursal sugerida: la principal (o la única).
  const sucursalInicial = (cat) =>
    String((cat?.sucursales.find((s) => s.esPrincipal) ?? (cat?.sucursales.length === 1 ? cat.sucursales[0] : null))?.id ?? '');

  // Al abrir: formulario vacío y sin errores. Los catálogos se cargan la primera vez.
  useEffect(() => {
    const dialogo = ref.current;
    if (abierto && !dialogo.open) {
      setDatos({ ...VACIO, idSucursal: sucursalInicial(catalogos) });
      setErrores({});
      setMensaje('');
      setVerContrasena(false);
      dialogo.showModal();
    }
    if (!abierto && dialogo.open) dialogo.close();
  }, [abierto, catalogos]);

  useEffect(() => {
    if (!abierto || catalogos) return undefined;
    let vigente = true;
    setErrorCatalogos('');
    listarCatalogosUsuario()
      .then((cat) => {
        if (!vigente) return;
        setCatalogos(cat);
        setDatos((d) => (d.idSucursal ? d : { ...d, idSucursal: sucursalInicial(cat) }));
      })
      .catch((e) => vigente && setErrorCatalogos(e.message));
    return () => {
      vigente = false;
    };
  }, [abierto, catalogos]);

  // Al corregir un campo se le quita la marca de error.
  function cambiar(campo, valor) {
    setDatos((d) => ({ ...d, [campo]: valor }));
    setErrores(({ [campo]: _quitado, ...resto }) => resto);
  }

  // Al salir de un campo con algo escrito se valida (así se avisa de un usuario repetido enseguida).
  function revisar(campo) {
    if (!datos[campo]) return;
    const problema = validarCampoUsuario(campo, datos, { usuarios });
    if (problema) setErrores((e) => ({ ...e, [campo]: problema }));
  }

  function mostrarErrores(campos, texto) {
    setErrores(campos);
    setMensaje(texto);
    const primero = CAMPOS.find((c) => campos[c]);
    if (primero) requestAnimationFrame(() => ref.current.querySelector(`[name="${primero}"]`)?.focus());
  }

  async function guardar(e) {
    e.preventDefault();
    const locales = validarUsuario(CAMPOS, datos, { usuarios });
    if (Object.keys(locales).length) {
      mostrarErrores(locales, 'Revisa los campos marcados.');
      return;
    }
    setGuardando(true);
    setMensaje('');
    try {
      const creado = await crearUsuario({
        usuario: datos.usuario.trim(),
        nombre: datos.nombre.trim(),
        correo: datos.correo.trim(),
        contrasena: datos.contrasena,
        idTipo: Number(datos.idTipo),
        idSucursal: Number(datos.idSucursal),
      });
      alGuardar(creado);
    } catch (err) {
      const campos = err.detalles?.campos ?? (err.campo ? { [err.campo]: err.message } : {});
      mostrarErrores(campos, err.message);
    } finally {
      setGuardando(false);
    }
  }

  // Propiedades de un campo: marca de error y vínculo con su mensaje.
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
    ...marca(campo),
  });

  const obligatorio = <span className="inp_requerido">*</span>;
  const tipoElegido = catalogos?.tipos.find((t) => String(t.id) === datos.idTipo);
  const sinCatalogos = !catalogos;

  return (
    <dialog
      ref={ref}
      className="dlg_dialogo dlg_formulario"
      aria-labelledby={`${id}-titulo`}
      onCancel={(e) => {
        e.preventDefault();
        if (!guardando) alCerrar();
      }}
    >
      <form onSubmit={guardar} noValidate>
        <h2 id={`${id}-titulo`} className="dlg_titulo">
          Agregar usuario
        </h2>

        <div className="dlg_cuerpo usr_formulario">
          {(mensaje || errorCatalogos) && (
            <p className="inp_error" role="alert">
              {mensaje || `No se pudieron cargar los tipos de usuario y las sucursales: ${errorCatalogos}`}
            </p>
          )}

          <label className="inp_campo">
            <span>Nombre completo {obligatorio}</span>
            <input
              {...propsCampo('nombre')}
              onChange={(e) => cambiar('nombre', e.target.value)}
              placeholder="María López"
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
                placeholder="mlopez"
                maxLength={40}
                autoComplete="off"
                spellCheck={false}
              />
              {mensajeCampo('usuario') ?? <span className="inp_ayuda">Con este nombre inicia sesión. No se repite.</span>}
            </label>
            <label className="inp_campo">
              <span>
                Correo <span className="usr_opcional">(opcional)</span>
              </span>
              <input
                {...propsCampo('correo')}
                type="email"
                onChange={(e) => cambiar('correo', e.target.value)}
                placeholder="maria@correo.com"
                maxLength={120}
                autoComplete="off"
              />
              {mensajeCampo('correo')}
            </label>
          </div>

          <div className="usr_formularioFila">
            <label className="inp_campo">
              <span>Tipo de usuario {obligatorio}</span>
              <select {...propsCampo('idTipo')} onChange={(e) => cambiar('idTipo', e.target.value)} disabled={sinCatalogos}>
                <option value="">{sinCatalogos ? 'Cargando…' : 'Selecciona…'}</option>
                {catalogos?.tipos.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.nombre}
                  </option>
                ))}
              </select>
              {mensajeCampo('idTipo') ??
                (tipoElegido?.descripcion && <span className="inp_ayuda">{tipoElegido.descripcion}</span>)}
            </label>
            <label className="inp_campo">
              <span>Sucursal {obligatorio}</span>
              <select
                {...propsCampo('idSucursal')}
                onChange={(e) => cambiar('idSucursal', e.target.value)}
                disabled={sinCatalogos}
              >
                <option value="">{sinCatalogos ? 'Cargando…' : 'Selecciona…'}</option>
                {catalogos?.sucursales.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.nombre}
                    {s.esPrincipal ? ' (principal)' : ''}
                  </option>
                ))}
              </select>
              {mensajeCampo('idSucursal')}
            </label>
          </div>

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
            <input type="checkbox" checked={verContrasena} onChange={(e) => setVerContrasena(e.target.checked)} />
            Mostrar contraseña
          </label>

          <p className="inp_ayuda">
            Al menos {MIN_CONTRASENA} caracteres, con letras y números, sin incluir el usuario. Se le pedirá cambiarla
            en su primer ingreso.
          </p>
          <p className="inp_ayuda">{obligatorio} Campo obligatorio</p>
        </div>

        <div className="dlg_acciones">
          <button type="button" className="btn_secundario" onClick={alCerrar} disabled={guardando}>
            Cancelar
          </button>
          <button type="submit" className="btn_primario" disabled={guardando || sinCatalogos}>
            {guardando ? 'Guardando…' : 'Crear usuario'}
          </button>
        </div>
      </form>
    </dialog>
  );
}
