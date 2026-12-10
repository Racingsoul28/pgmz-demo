import { useEffect, useId, useRef, useState } from 'react';
import { crearCliente } from '../api/api_clientes.js';
import { CAMPOS_CLIENTE, CLIENTE_VACIO, aEnviar, normal, validarCampoCliente, validarCliente } from '../utl_clientes.js';
import { textoIdentidad, textoRtn } from '../utl_validacion.js';
import ClienteCampos from './frm_clientesCampos.jsx';

// Ventana modal para agregar un cliente. El código (CLI00001…) lo asigna el sistema.
//   otros → clientes ya registrados (RTN o identidad repetidos y aviso de nombres iguales)
//   alGuardar(cliente, { abrir }) → abrir = true con «Agregar y abrir» (para registrar contactos)
//   alCerrar
export default function ClienteAgregar({ abierto, otros, alGuardar, alCerrar }) {
  const ref = useRef(null);
  const id = useId();
  const [datos, setDatos] = useState(CLIENTE_VACIO);
  const [errores, setErrores] = useState({});
  const [mensaje, setMensaje] = useState('');
  const [guardando, setGuardando] = useState(false);

  useEffect(() => {
    const dialogo = ref.current;
    if (abierto && !dialogo.open) {
      setDatos(CLIENTE_VACIO);
      setErrores({});
      setMensaje('');
      dialogo.showModal();
    }
    if (!abierto && dialogo.open) dialogo.close();
  }, [abierto]);

  function cambiar(campo, valor) {
    setDatos((d) => ({ ...d, [campo]: valor }));
    setErrores(({ [campo]: _q, ...resto }) => resto);
    if (campo === 'esExonerado') setErrores(({ rtn: _r, ...resto }) => resto);
  }

  function revisar(campo) {
    if (!datos[campo]) return;
    const problema = validarCampoCliente(campo, datos, otros);
    if (problema) setErrores((e) => ({ ...e, [campo]: problema }));
  }

  function mostrarErrores(errs, texto) {
    setErrores(errs);
    setMensaje(texto);
    const primero = CAMPOS_CLIENTE.find((c) => errs[c]);
    if (primero) requestAnimationFrame(() => ref.current.querySelector(`[name="${primero}"]`)?.focus());
  }

  async function guardar(abrir) {
    const locales = validarCliente(datos, otros);
    if (Object.keys(locales).length) return mostrarErrores(locales, 'Revisa los campos marcados.');
    setGuardando(true);
    setMensaje('');
    try {
      const { activo: _a, ...generales } = aEnviar(datos);
      alGuardar(await crearCliente(generales), { abrir });
    } catch (err) {
      mostrarErrores(err.detalles?.campos ?? (err.campo ? { [err.campo]: err.message } : {}), err.message);
    } finally {
      setGuardando(false);
    }
  }

  // El nombre se puede repetir, pero se avisa por si ya está registrado.
  const nombre = normal(datos.nombre);
  const iguales = nombre.length >= 3 ? otros.filter((c) => normal(c.nombre) === nombre) : [];

  return (
    <dialog
      ref={ref}
      className="dlg_dialogo dlg_formulario pro_dialogo"
      aria-labelledby={`${id}-titulo`}
      onCancel={(e) => {
        e.preventDefault();
        if (!guardando) alCerrar();
      }}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          guardar(false);
        }}
        noValidate
      >
        <h2 id={`${id}-titulo`} className="dlg_titulo">
          Agregar cliente
        </h2>
        <div className="dlg_cuerpo pro_formulario">
          {mensaje && (
            <p className="inp_error" role="alert">
              {mensaje}
            </p>
          )}
          <ClienteCampos idBase={id} datos={datos} errores={errores} alCambiar={cambiar} alSalir={revisar} soloLectura={guardando} />
          {iguales.length > 0 && (
            <div className="pro_parecidos" role="status">
              <p>Ya hay clientes con ese nombre (revisa que no sea el mismo):</p>
              <ul>
                {iguales.slice(0, 5).map((c) => (
                  <li key={c.id}>
                    <span className="pro_mono">{c.codigo}</span> {c.nombre}
                    {c.identidad && ` · Identidad ${textoIdentidad(c.identidad)}`}
                    {!c.identidad && c.rtn && ` · RTN ${textoRtn(c.rtn)}`}
                    {!c.identidad && !c.rtn && c.telefono && ` · Tel. ${c.telefono}`}
                    {!c.activo && ' (inactivo)'}
                  </li>
                ))}
              </ul>
            </div>
          )}
          <p className="inp_ayuda">
            <span className="inp_requerido">*</span> Campo obligatorio · El código (CLI00001…) lo asigna el sistema.
          </p>
        </div>
        <div className="dlg_acciones">
          <button type="button" className="btn_secundario" onClick={alCerrar} disabled={guardando}>
            Cancelar
          </button>
          <button type="button" className="btn_secundario" onClick={() => guardar(true)} disabled={guardando}>
            Agregar y abrir
          </button>
          <button type="submit" className="btn_primario" disabled={guardando}>
            {guardando ? 'Guardando…' : 'Agregar cliente'}
          </button>
        </div>
      </form>
    </dialog>
  );
}
