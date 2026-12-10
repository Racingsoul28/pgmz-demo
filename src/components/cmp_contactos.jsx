import { useEffect, useId, useRef, useState } from 'react';
import DialogoConfirmar from './cmp_dialogoConfirmar.jsx';
import { errorCorreo, errorLargo, errorTelefono, limpio } from '../utl_validacion.js';

// Tarjeta «Contactos» de un proveedor o un cliente: personas con quien se trata (vendedor,
// encargado de cobros…). Cada cambio se guarda al momento; a lo sumo uno es el principal.
//   contactos → lista actual [{ id, nombre, cargo, telefono, correo, esPrincipal, observacion }]
//   api       → { agregar(datos), editar(idContacto, datos), quitar(idContacto) }: cada una
//               devuelve la lista actualizada (api_proveedores.contactosProveedor, etc.)
//   editable  → con el permiso de edición del dueño
//   descripcion → texto bajo el título
//   alGuardar(contactos, texto del aviso)
export default function Contactos({ contactos, api, editable, descripcion, alGuardar }) {
  const id = useId();
  const [formulario, setFormulario] = useState(null); // contacto que se edita ({} = nuevo)
  const [porQuitar, setPorQuitar] = useState(null);
  const [ocupado, setOcupado] = useState(false);
  const [mensaje, setMensaje] = useState('');

  async function ejecutar(accion, texto) {
    setOcupado(true);
    setMensaje('');
    try {
      alGuardar(await accion(), texto);
      return true;
    } catch (err) {
      setMensaje(err.message);
      return false;
    } finally {
      setOcupado(false);
    }
  }

  const marcarPrincipal = (c) =>
    ejecutar(() => api.editar(c.id, { ...c, esPrincipal: true }), `${c.nombre} es ahora el contacto principal.`);

  async function quitar() {
    const c = porQuitar;
    await ejecutar(() => api.quitar(c.id), `Se quitó el contacto ${c.nombre}.`);
    setPorQuitar(null);
  }

  return (
    <section className="lay_tarjeta" aria-labelledby={`${id}-titulo`}>
      <div className="lay_tarjetaCabecera cnt_cabecera">
        <div>
          <h2 id={`${id}-titulo`}>Contactos</h2>
          {descripcion && <p>{descripcion}</p>}
        </div>
        {editable && (
          <button type="button" className="btn_secundario cnt_boton" onClick={() => setFormulario({})} disabled={ocupado}>
            Agregar contacto
          </button>
        )}
      </div>
      {mensaje && (
        <p className="inp_error cnt_mensaje" role="alert">
          {mensaje}
        </p>
      )}

      {contactos.length === 0 ? (
        <p className="lay_tarjetaVacio">Sin contactos registrados.</p>
      ) : (
        <ul className="cnt_lista">
          {contactos.map((c) => (
            <li key={c.id}>
              <div className="cnt_datos">
                <span className="cnt_nombre">
                  {c.nombre}
                  {c.cargo && <span className="cnt_cargo"> · {c.cargo}</span>}
                  {c.esPrincipal && <span className="cnt_etiqueta">Principal</span>}
                </span>
                {(c.telefono || c.correo) && (
                  <span className="cnt_detalle">
                    {c.telefono && <a href={`tel:${c.telefono.replace(/[^0-9+]/g, '')}`}>{c.telefono}</a>}
                    {c.telefono && c.correo && ' · '}
                    {c.correo && <a href={`mailto:${c.correo}`}>{c.correo}</a>}
                  </span>
                )}
                {c.observacion && <span className="cnt_detalle cnt_nota">{c.observacion}</span>}
              </div>
              {editable && (
                <span className="cnt_acciones">
                  {!c.esPrincipal && (
                    <button type="button" className="btn_enlace" onClick={() => marcarPrincipal(c)} disabled={ocupado} aria-label={`Hacer principal a ${c.nombre}`}>
                      Hacer principal
                    </button>
                  )}
                  <button type="button" className="btn_enlace" onClick={() => setFormulario(c)} disabled={ocupado} aria-label={`Editar a ${c.nombre}`}>
                    Editar
                  </button>
                  <button type="button" className="btn_enlace cnt_quitar" onClick={() => setPorQuitar(c)} disabled={ocupado} aria-label={`Quitar a ${c.nombre}`}>
                    Quitar
                  </button>
                </span>
              )}
            </li>
          ))}
        </ul>
      )}

      {formulario && (
        <ContactoFormulario
          contacto={formulario}
          primero={contactos.length === 0}
          guardar={(datos) =>
            formulario.id
              ? api.editar(formulario.id, datos).then((l) => [l, `Se guardaron los datos de ${datos.nombre}.`])
              : api.agregar(datos).then((l) => [l, `Se agregó el contacto ${datos.nombre}.`])
          }
          alGuardar={([lista, texto]) => {
            setFormulario(null);
            setMensaje('');
            alGuardar(lista, texto);
          }}
          alCerrar={() => setFormulario(null)}
        />
      )}

      <DialogoConfirmar
        abierto={porQuitar !== null}
        titulo={`¿Quitar a ${porQuitar?.nombre ?? ''}?`}
        textoConfirmar="Quitar contacto"
        peligroso
        ocupado={ocupado}
        alConfirmar={quitar}
        alCancelar={() => setPorQuitar(null)}
      >
        <p>Se borran sus datos de contacto. El cambio queda en la bitácora.</p>
      </DialogoConfirmar>
    </section>
  );
}

const CAMPOS = ['nombre', 'cargo', 'telefono', 'correo', 'observacion'];

function validarCampo(campo, d) {
  switch (campo) {
    case 'nombre':
      return !limpio(d.nombre) ? 'Indica el nombre del contacto.' : errorLargo(d.nombre, 120, 'El nombre');
    case 'cargo':
      return errorLargo(d.cargo, 60, 'El cargo');
    case 'telefono':
      return errorTelefono(d.telefono);
    case 'correo':
      return errorCorreo(d.correo);
    case 'observacion':
      return errorLargo(d.observacion, 500, 'La nota');
    default:
      return '';
  }
}

// Ventana para agregar o editar un contacto.
//   contacto → {} para uno nuevo;  primero → si es el primero (queda como principal)
//   guardar(datos) → promesa con lo que se pasa a alGuardar
function ContactoFormulario({ contacto, primero, guardar, alGuardar, alCerrar }) {
  const ref = useRef(null);
  const id = useId();
  const nuevo = !contacto.id;
  const [datos, setDatos] = useState(() => ({
    nombre: contacto.nombre ?? '',
    cargo: contacto.cargo ?? '',
    telefono: contacto.telefono ?? '',
    correo: contacto.correo ?? '',
    observacion: contacto.observacion ?? '',
    esPrincipal: contacto.esPrincipal ?? primero,
  }));
  const [errores, setErrores] = useState({});
  const [mensaje, setMensaje] = useState('');
  const [guardando, setGuardando] = useState(false);

  useEffect(() => {
    ref.current.showModal();
  }, []);

  function cambiar(campo, valor) {
    setDatos((d) => ({ ...d, [campo]: valor }));
    setErrores(({ [campo]: _q, ...resto }) => resto);
  }
  function revisar(campo) {
    const problema = datos[campo] && validarCampo(campo, datos);
    if (problema) setErrores((e) => ({ ...e, [campo]: problema }));
  }
  function mostrarErrores(errs, texto) {
    setErrores(errs);
    setMensaje(texto);
    const primerCampo = CAMPOS.find((c) => errs[c]);
    if (primerCampo) requestAnimationFrame(() => ref.current?.querySelector(`[name="${primerCampo}"]`)?.focus());
  }

  async function enviar(e) {
    e.preventDefault();
    const errs = {};
    for (const c of CAMPOS) {
      const problema = validarCampo(c, datos);
      if (problema) errs[c] = problema;
    }
    if (Object.keys(errs).length) return mostrarErrores(errs, 'Revisa los campos marcados.');
    setGuardando(true);
    setMensaje('');
    try {
      const r = await guardar({
        nombre: limpio(datos.nombre),
        cargo: limpio(datos.cargo),
        telefono: limpio(datos.telefono),
        correo: limpio(datos.correo).toLowerCase(),
        observacion: datos.observacion.trim(),
        esPrincipal: datos.esPrincipal,
      });
      alGuardar(r);
    } catch (err) {
      mostrarErrores(err.detalles?.campos ?? (err.campo ? { [err.campo]: err.message } : {}), err.message);
      setGuardando(false);
    }
  }

  const props = (campo) => ({
    name: campo,
    value: datos[campo],
    disabled: guardando,
    onChange: (e) => cambiar(campo, e.target.value),
    onBlur: () => revisar(campo),
    autoComplete: 'off',
    ...(errores[campo] ? { 'aria-invalid': 'true', 'aria-describedby': `${id}-${campo}-error` } : {}),
  });
  const error = (campo) =>
    errores[campo] && (
      <span id={`${id}-${campo}-error`} className="inp_errorCampo">
        {errores[campo]}
      </span>
    );
  const opcional = <span className="cnt_opcional">(opcional)</span>;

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
      <form onSubmit={enviar} noValidate>
        <h2 id={`${id}-titulo`} className="dlg_titulo">
          {nuevo ? 'Agregar contacto' : `Editar a ${contacto.nombre}`}
        </h2>
        <div className="dlg_cuerpo cnt_formulario">
          {mensaje && (
            <p className="inp_error" role="alert">
              {mensaje}
            </p>
          )}
          <div className="cnt_fila">
            <label className="inp_campo">
              <span>
                Nombre <span className="inp_requerido">*</span>
              </span>
              <input {...props('nombre')} maxLength={120} autoFocus placeholder="Ana Martínez" />
              {error('nombre')}
            </label>
            <label className="inp_campo">
              <span>Cargo {opcional}</span>
              <input {...props('cargo')} maxLength={60} placeholder="Vendedora, Cobros…" />
              {error('cargo')}
            </label>
          </div>
          <div className="cnt_fila">
            <label className="inp_campo">
              <span>Teléfono {opcional}</span>
              <input {...props('telefono')} type="tel" maxLength={30} placeholder="9999-9999" />
              {error('telefono')}
            </label>
            <label className="inp_campo">
              <span>Correo {opcional}</span>
              <input {...props('correo')} type="email" maxLength={120} placeholder="ana@correo.com" />
              {error('correo')}
            </label>
          </div>
          <label className="inp_campo">
            <span>Nota {opcional}</span>
            <textarea {...props('observacion')} rows={2} maxLength={500} placeholder="Horario, días que pasa, etc." />
            {error('observacion')}
          </label>
          <label className="cnt_casilla">
            <input type="checkbox" checked={datos.esPrincipal} onChange={(e) => cambiar('esPrincipal', e.target.checked)} disabled={guardando || contacto.esPrincipal} />
            <span>
              Contacto principal
              <span className="inp_ayuda cnt_casillaAyuda">
                {contacto.esPrincipal ? 'Para quitarle la marca, haz principal a otro contacto.' : 'Es el que se muestra en las listas. Si ya hay otro principal, deja de serlo.'}
              </span>
            </span>
          </label>
        </div>
        <div className="dlg_acciones">
          <button type="button" className="btn_secundario" onClick={alCerrar} disabled={guardando}>
            Cancelar
          </button>
          <button type="submit" className="btn_primario" disabled={guardando}>
            {guardando ? 'Guardando…' : nuevo ? 'Agregar contacto' : 'Guardar cambios'}
          </button>
        </div>
      </form>
    </dialog>
  );
}
