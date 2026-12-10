import { useEffect, useId, useRef, useState } from 'react';
import { crearSucursal } from '../api/api_sucursales.js';
import {
  CAMPOS_SUCURSAL,
  SUCURSAL_VACIA,
  aEnviar,
  siguienteCodigo,
  siguienteEstablecimiento,
  validarCampoSucursal,
  validarSucursal,
} from '../utl_sucursales.js';
import SucursalCampos from './frm_sucursalesCampos.jsx';

// Ventana modal (no abre pestaña) para agregar una sucursal.
//   abierto       → muestra u oculta la ventana
//   sucursales    → las ya cargadas: para sugerir código y establecimiento y avisar de repetidos
//   departamentos → opciones del campo Departamento
//   alGuardar     → recibe la sucursal creada;  alCerrar → se cierra sin guardar
export default function SucursalAgregar({ abierto, sucursales, departamentos, alGuardar, alCerrar }) {
  const ref = useRef(null);
  const id = useId();
  const [datos, setDatos] = useState(SUCURSAL_VACIA);
  const [errores, setErrores] = useState({});
  const [mensaje, setMensaje] = useState('');
  const [guardando, setGuardando] = useState(false);

  // Al abrir: formulario vacío con el código y el establecimiento siguientes sugeridos.
  useEffect(() => {
    const dialogo = ref.current;
    if (abierto && !dialogo.open) {
      setDatos({ ...SUCURSAL_VACIA, codigo: siguienteCodigo(sucursales), codigoEstablecimiento: siguienteEstablecimiento(sucursales) });
      setErrores({});
      setMensaje('');
      dialogo.showModal();
    }
    if (!abierto && dialogo.open) dialogo.close();
  }, [abierto, sucursales]);

  function cambiar(campo, valor) {
    setDatos((d) => ({ ...d, [campo]: valor }));
    setErrores(({ [campo]: _quitado, ...resto }) => resto);
  }

  function revisar(campo) {
    const problema = datos[campo] ? validarCampoSucursal(campo, datos, { sucursales }) : '';
    if (problema) setErrores((e) => ({ ...e, [campo]: problema }));
  }

  function mostrarErrores(campos, texto) {
    setErrores(campos);
    setMensaje(texto);
    const primero = CAMPOS_SUCURSAL.find((c) => campos[c]);
    if (primero) requestAnimationFrame(() => ref.current.querySelector(`[name="${primero}"]`)?.focus());
  }

  async function guardar(e) {
    e.preventDefault();
    const locales = validarSucursal(datos, { sucursales });
    if (Object.keys(locales).length) {
      mostrarErrores(locales, 'Revisa los campos marcados.');
      return;
    }
    setGuardando(true);
    setMensaje('');
    try {
      const { activo: _activo, ...nueva } = aEnviar(datos);
      alGuardar(await crearSucursal(nueva));
    } catch (err) {
      mostrarErrores(err.detalles?.campos ?? (err.campo ? { [err.campo]: err.message } : {}), err.message);
    } finally {
      setGuardando(false);
    }
  }

  const principal = sucursales.find((s) => s.esPrincipal);

  return (
    <dialog
      ref={ref}
      className="dlg_dialogo dlg_formulario suc_dialogo"
      aria-labelledby={`${id}-titulo`}
      onCancel={(e) => {
        e.preventDefault();
        if (!guardando) alCerrar();
      }}
    >
      <form onSubmit={guardar} noValidate>
        <h2 id={`${id}-titulo`} className="dlg_titulo">
          Agregar sucursal
        </h2>
        <div className="dlg_cuerpo suc_formulario">
          {mensaje && (
            <p className="inp_error" role="alert">
              {mensaje}
            </p>
          )}
          <SucursalCampos
            idBase={id}
            datos={datos}
            errores={errores}
            departamentos={departamentos}
            alCambiar={cambiar}
            alSalir={revisar}
          />
          <label className="suc_casilla">
            <input type="checkbox" checked={datos.esPrincipal} onChange={(e) => cambiar('esPrincipal', e.target.checked)} />
            <span>
              Sucursal principal
              <span className="inp_ayuda suc_casillaAyuda">
                {principal
                  ? `Reemplaza a «${principal.nombre}» como principal.`
                  : 'La principal es la sucursal sugerida al crear usuarios.'}
              </span>
            </span>
          </label>
          <p className="inp_ayuda">
            <span className="inp_requerido">*</span> Campo obligatorio
          </p>
        </div>
        <div className="dlg_acciones">
          <button type="button" className="btn_secundario" onClick={alCerrar} disabled={guardando}>
            Cancelar
          </button>
          <button type="submit" className="btn_primario" disabled={guardando}>
            {guardando ? 'Guardando…' : 'Agregar sucursal'}
          </button>
        </div>
      </form>
    </dialog>
  );
}
