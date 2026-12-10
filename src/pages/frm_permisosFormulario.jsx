import { useEffect, useId, useRef, useState } from 'react';
import { crearPermiso, editarPermiso } from '../api/api_permisos.js';
import { ubicarPermiso } from '../utl_permisos.js';

// Ventana modal (no abre pestaña) para crear o editar un permiso.
//   permiso  → null para crear; el permiso a editar en otro caso
//   grupos   → [{ valor, nombre }] grupos que ya existen, para sugerirlos
//   permisos → todos los permisos, para mostrar dónde queda el nuevo en la jerarquía
//   tipos    → tipos de usuario activos [{ id, nombre }]
//   alGuardar → recibe el permiso creado o actualizado
//   alCerrar  → se cierra sin guardar (Cancelar, Escape)
//
// Los campos que no pasan la validación quedan marcados en rojo con su mensaje debajo.
// Se validan aquí antes de enviar y el servidor vuelve a validar (duplicados incluidos).

const PATRON_PARTE = /^[a-z][a-z0-9_]*$/;

function datosIniciales(permiso, tipos) {
  if (permiso) {
    return {
      modulo: permiso.modulo,
      accion: permiso.codigo.slice(permiso.modulo.length + 1),
      nombre: permiso.nombre,
      descripcion: permiso.descripcion ?? '',
      // Solo los tipos activos (los que se muestran como casillas).
      tipos: permiso.tipos.filter((id) => tipos.some((t) => t.id === id)),
    };
  }
  return {
    modulo: '',
    accion: '',
    nombre: '',
    descripcion: '',
    // El administrador normalmente tiene todos los permisos: viene marcado.
    tipos: tipos.filter((t) => t.nombre === 'Administrador').map((t) => t.id),
  };
}

// Grupo y acción: minúsculas sin tildes; los espacios pasan a guion bajo.
const aClave = (texto) =>
  texto
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\s+/g, '_')
    .replace(/[^a-z0-9_]/g, '');

// Mismas reglas que el servidor. Devuelve { campo: mensaje } con los que fallan.
function validar(d, creando, permisos) {
  const e = {};
  if (creando) {
    if (!d.modulo) e.modulo = 'Indica el grupo.';
    else if (!PATRON_PARTE.test(d.modulo)) e.modulo = 'Debe empezar con una letra.';
    if (!d.accion) e.accion = 'Indica la acción.';
    else if (!PATRON_PARTE.test(d.accion)) e.accion = 'Debe empezar con una letra.';
    else if (`${d.modulo}.${d.accion}`.length > 60) e.accion = 'El código completo no puede pasar de 60 caracteres.';
    // Jerarquía de módulos, aplicativos y acciones.
    if (!e.modulo && !e.accion) {
      const problema = ubicarPermiso(d.modulo, d.accion, permisos)?.error;
      if (problema) e[problema.campo] = problema.mensaje;
    }
  }
  if (!d.nombre.trim()) e.nombre = 'Indica el nombre del permiso.';
  if (d.descripcion.trim().length > 500) e.descripcion = 'La descripción no puede pasar de 500 caracteres.';
  return e;
}

export default function PermisoFormulario({ abierto, permiso, grupos, permisos = [], tipos, alGuardar, alCerrar }) {
  const ref = useRef(null);
  const id = useId();
  const creando = !permiso;
  const [datos, setDatos] = useState(() => datosIniciales(permiso, tipos));
  const [errores, setErrores] = useState({}); // { campo: mensaje }
  const [mensaje, setMensaje] = useState(''); // error general, arriba del formulario
  const [guardando, setGuardando] = useState(false);

  // Al abrir: datos del permiso (o vacíos) y sin errores.
  useEffect(() => {
    const dialogo = ref.current;
    if (abierto && !dialogo.open) {
      setDatos(datosIniciales(permiso, tipos));
      setErrores({});
      setMensaje('');
      dialogo.showModal();
    }
    if (!abierto && dialogo.open) dialogo.close();
  }, [abierto, permiso, tipos]);

  // Al corregir un campo se le quita la marca de error.
  function cambiar(campo, valor) {
    setDatos((d) => ({ ...d, [campo]: valor }));
    setErrores(({ [campo]: _quitado, ...resto }) => resto);
  }
  const alternarTipo = (idTipo) =>
    cambiar('tipos', datos.tipos.includes(idTipo) ? datos.tipos.filter((t) => t !== idTipo) : [...datos.tipos, idTipo]);

  function mostrarErrores(campos, texto) {
    setErrores(campos);
    setMensaje(texto);
    // Lleva el foco al primer campo con error.
    const primero = Object.keys(campos)[0];
    if (primero) requestAnimationFrame(() => ref.current.querySelector(`[name="${primero}"]`)?.focus());
  }

  async function guardar(e) {
    e.preventDefault();
    const locales = validar(datos, creando, permisos);
    if (Object.keys(locales).length) {
      mostrarErrores(locales, 'Revisa los campos marcados.');
      return;
    }
    setGuardando(true);
    setMensaje('');
    try {
      const cuerpo = { nombre: datos.nombre.trim(), descripcion: datos.descripcion.trim(), tipos: datos.tipos };
      const guardado = creando
        ? await crearPermiso({ ...cuerpo, modulo: datos.modulo, accion: datos.accion })
        : await editarPermiso(permiso.id, cuerpo);
      alGuardar(guardado);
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

  const codigo = `${datos.modulo || 'grupo'}.${datos.accion || 'accion'}`;
  // Dónde quedará el permiso nuevo (o por qué no sigue la jerarquía), mientras se escribe.
  const ubicacion = creando ? ubicarPermiso(datos.modulo, datos.accion, permisos) : null;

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
          {creando ? 'Agregar permiso' : 'Editar permiso'}
        </h2>

        <div className="dlg_cuerpo prm_formulario">
          {mensaje && (
            <p className="inp_error" role="alert">
              {mensaje}
            </p>
          )}

          {creando ? (
            <>
              <div className="prm_formularioFila">
                <label className="inp_campo">
                  <span>
                    Grupo <span className="inp_requerido">*</span>
                  </span>
                  <input
                    name="modulo"
                    value={datos.modulo}
                    onChange={(e) => cambiar('modulo', aClave(e.target.value))}
                    list={`${id}-grupos`}
                    placeholder="ventas"
                    maxLength={40}
                    autoComplete="off"
                    {...marca('modulo')}
                  />
                  <datalist id={`${id}-grupos`}>
                    {grupos.map((g) => (
                      <option key={g.valor} value={g.valor}>
                        {g.nombre}
                      </option>
                    ))}
                  </datalist>
                  {mensajeCampo('modulo')}
                </label>
                <label className="inp_campo">
                  <span>
                    Acción <span className="inp_requerido">*</span>
                  </span>
                  <input
                    name="accion"
                    value={datos.accion}
                    onChange={(e) => cambiar('accion', aClave(e.target.value))}
                    placeholder="anular"
                    maxLength={40}
                    autoComplete="off"
                    {...marca('accion')}
                  />
                  {mensajeCampo('accion')}
                </label>
              </div>
              <p className="inp_ayuda prm_codigoVista">
                Código: <code>{codigo}</code>. Es el que usa el sistema para revisar el permiso; no se podrá cambiar.
              </p>
              <div className="prm_ubicacion" aria-live="polite">
                {!ubicacion ? (
                  <p className="inp_ayuda">
                    Grupo <code>modulos</code> con acción <code>acceso_&lt;módulo&gt;</code> para un módulo; el grupo de un
                    módulo con <code>acceso_&lt;aplicativo&gt;</code> para un aplicativo; el grupo de un aplicativo para
                    sus acciones.
                  </p>
                ) : ubicacion.error ? (
                  <p className="inp_ayuda prm_ubicacionError">{ubicacion.error.mensaje}</p>
                ) : (
                  <p className="inp_ayuda">
                    <strong>Nivel {ubicacion.nivel}:</strong> {ubicacion.texto}
                    {ubicacion.padre && (
                      <>
                        {' '}
                        Depende de «{ubicacion.padre.nombre}» (<code>{ubicacion.padre.codigo}</code>): sin ese permiso no
                        tiene efecto.
                      </>
                    )}
                  </p>
                )}
              </div>
            </>
          ) : (
            <p className="inp_ayuda prm_codigoFijo">
              Código <code>{permiso.codigo}</code>. No se puede cambiar porque el sistema lo usa para revisar el
              permiso.
            </p>
          )}

          <label className="inp_campo">
            <span>
              Nombre <span className="inp_requerido">*</span>
            </span>
            <input
              name="nombre"
              value={datos.nombre}
              onChange={(e) => cambiar('nombre', e.target.value)}
              placeholder="Anular ventas"
              maxLength={120}
              {...marca('nombre')}
            />
            {mensajeCampo('nombre')}
          </label>

          <label className="inp_campo">
            <span>
              Descripción <span className="prm_opcional">(opcional)</span>
            </span>
            <textarea
              name="descripcion"
              value={datos.descripcion}
              onChange={(e) => cambiar('descripcion', e.target.value)}
              rows={3}
              maxLength={500}
              {...marca('descripcion')}
            />
            {mensajeCampo('descripcion')}
          </label>

          <fieldset className={`prm_tipos ${errores.tipos ? 'prm_tiposError' : ''}`} {...marca('tipos')}>
            <legend>Tipos de usuario que lo reciben</legend>
            {tipos.map((t) => (
              <label key={t.id} className="prm_tipo">
                <input
                  type="checkbox"
                  name="tipos"
                  checked={datos.tipos.includes(t.id)}
                  onChange={() => alternarTipo(t.id)}
                />
                {t.nombre}
              </label>
            ))}
            {mensajeCampo('tipos')}
          </fieldset>

          <p className="inp_ayuda">
            <span className="inp_requerido">*</span> Campo obligatorio
          </p>
        </div>

        <div className="dlg_acciones">
          <button type="button" className="btn_secundario" onClick={alCerrar} disabled={guardando}>
            Cancelar
          </button>
          <button type="submit" className="btn_primario" disabled={guardando}>
            {guardando ? 'Guardando…' : creando ? 'Crear permiso' : 'Guardar cambios'}
          </button>
        </div>
      </form>
    </dialog>
  );
}
