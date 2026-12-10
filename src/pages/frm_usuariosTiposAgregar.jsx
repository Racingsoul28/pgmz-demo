import { useEffect, useId, useRef, useState } from 'react';
import { crearTipoUsuario } from '../api/api_usuariosTipos.js';
import { MAX_DESCRIPCION_TIPO, MAX_NOMBRE_TIPO, validarCampoTipo, validarTipo } from '../utl_usuariosTipos.js';

// Ventana modal (no abre pestaña) para agregar un tipo de usuario.
//   abierto   → muestra u oculta la ventana
//   tipos     → tipos ya cargados: para avisar de nombres repetidos y para copiar permisos de uno
//   alGuardar → recibe el tipo creado
//   alCerrar  → se cierra sin guardar (Cancelar, Escape)
//
// El tipo se crea activo. Sus permisos pueden copiarse de otro tipo y ajustarse luego al editarlo.
// El servidor vuelve a validar todo, nombre repetido incluido.

const CAMPOS = ['nombre', 'descripcion'];
const VACIO = { nombre: '', descripcion: '', copiarDe: '' };

const plural = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;

export default function UsuariosTiposAgregar({ abierto, tipos, alGuardar, alCerrar }) {
  const ref = useRef(null);
  const id = useId();
  const [datos, setDatos] = useState(VACIO);
  const [errores, setErrores] = useState({});
  const [mensaje, setMensaje] = useState('');
  const [guardando, setGuardando] = useState(false);

  useEffect(() => {
    const dialogo = ref.current;
    if (abierto && !dialogo.open) {
      setDatos(VACIO);
      setErrores({});
      setMensaje('');
      dialogo.showModal();
    }
    if (!abierto && dialogo.open) dialogo.close();
  }, [abierto]);

  const opciones = { tipos };
  const origenes = tipos.filter((t) => t.activo);
  const origen = origenes.find((t) => String(t.id) === datos.copiarDe);

  function cambiar(campo, valor) {
    setDatos((d) => ({ ...d, [campo]: valor }));
    setErrores(({ [campo]: _quitado, ...resto }) => resto);
  }

  function revisar(campo) {
    if (!datos[campo]) return;
    const problema = validarCampoTipo(campo, datos, opciones);
    if (problema) setErrores((e) => ({ ...e, [campo]: problema }));
  }

  function mostrarErrores(campos, texto) {
    setErrores(campos);
    setMensaje(texto);
    const primero = [...CAMPOS, 'permisos'].find((c) => campos[c]);
    const nombreCampo = primero === 'permisos' ? 'copiarDe' : primero;
    if (nombreCampo) requestAnimationFrame(() => ref.current.querySelector(`[name="${nombreCampo}"]`)?.focus());
  }

  async function guardar(e) {
    e.preventDefault();
    const locales = validarTipo(CAMPOS, datos, opciones);
    if (Object.keys(locales).length) {
      mostrarErrores(locales, 'Revisa los campos marcados.');
      return;
    }
    setGuardando(true);
    setMensaje('');
    try {
      const creado = await crearTipoUsuario({
        nombre: datos.nombre.trim().replace(/\s+/g, ' '),
        descripcion: datos.descripcion.trim(),
        permisos: origen?.permisos ?? [],
      });
      alGuardar(creado);
    } catch (err) {
      const campos = err.detalles?.campos ?? (err.campo ? { [err.campo]: err.message } : {});
      mostrarErrores(campos, err.message);
    } finally {
      setGuardando(false);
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
    disabled: guardando,
    ...marca(campo),
  });

  const obligatorio = <span className="inp_requerido">*</span>;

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
          Agregar tipo de usuario
        </h2>

        <div className="dlg_cuerpo usr_formulario">
          {mensaje && (
            <p className="inp_error" role="alert">
              {mensaje}
            </p>
          )}

          <label className="inp_campo">
            <span>Nombre {obligatorio}</span>
            <input
              {...propsCampo('nombre')}
              onChange={(e) => cambiar('nombre', e.target.value)}
              placeholder="Encargado de turno"
              maxLength={MAX_NOMBRE_TIPO}
              autoComplete="off"
            />
            {mensajeCampo('nombre') ?? <span className="inp_ayuda">No se repite entre los tipos de usuario.</span>}
          </label>

          <label className="inp_campo">
            <span>
              Descripción <span className="usr_opcional">(opcional)</span>
            </span>
            <textarea
              {...propsCampo('descripcion')}
              onChange={(e) => cambiar('descripcion', e.target.value)}
              rows={3}
              maxLength={MAX_DESCRIPCION_TIPO}
              placeholder="Qué hace en la tienda quien tiene este tipo"
            />
            {mensajeCampo('descripcion') ?? (
              <span className="inp_ayuda">Se muestra al elegir el tipo de un usuario.</span>
            )}
          </label>

          <label className="inp_campo">
            <span>Permisos iniciales</span>
            <select {...propsCampo('copiarDe')} {...marca('permisos')} onChange={(e) => cambiar('copiarDe', e.target.value)}>
              <option value="">Sin permisos (los asignas después)</option>
              {origenes.map((t) => (
                <option key={t.id} value={t.id}>
                  Copiar de {t.nombre} ({plural(t.permisos.length, 'permiso', 'permisos')})
                </option>
              ))}
            </select>
            {errores.permisos ? (
              <span id={`${id}-permisos-error`} className="inp_errorCampo">
                {errores.permisos}
              </span>
            ) : (
              <span className="inp_ayuda">
                {origen
                  ? `Empezará con los mismos ${plural(origen.permisos.length, 'permiso', 'permisos')} que «${origen.nombre}».`
                  : 'Empezará sin permisos.'}{' '}
                Podrás ajustarlos al editar el tipo.
              </span>
            )}
          </label>

          <p className="inp_ayuda">{obligatorio} Campo obligatorio</p>
        </div>

        <div className="dlg_acciones">
          <button type="button" className="btn_secundario" onClick={alCerrar} disabled={guardando}>
            Cancelar
          </button>
          <button type="submit" className="btn_primario" disabled={guardando}>
            {guardando ? 'Guardando…' : 'Crear tipo'}
          </button>
        </div>
      </form>
    </dialog>
  );
}
