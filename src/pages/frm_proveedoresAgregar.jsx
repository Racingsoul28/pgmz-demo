import { useEffect, useId, useRef, useState } from 'react';
import { crearProveedor } from '../api/api_proveedores.js';
import { CAMPOS_PROVEEDOR, PROVEEDOR_VACIO, aEnviar, validarCampoProveedor, validarProveedor } from '../utl_proveedores.js';
import ProveedorCampos from './frm_proveedoresCampos.jsx';

// Ventana modal para agregar un proveedor. El código (PRV0001…) lo asigna el sistema.
// Al agregarlo se abre su pestaña para seguir con contactos y productos.
//   otros → proveedores ya registrados (aviso de nombre o RTN repetidos)
//   alGuardar(proveedor);  alCerrar
export default function ProveedorAgregar({ abierto, otros, alGuardar, alCerrar }) {
  const ref = useRef(null);
  const id = useId();
  const [datos, setDatos] = useState(PROVEEDOR_VACIO);
  const [errores, setErrores] = useState({});
  const [mensaje, setMensaje] = useState('');
  const [guardando, setGuardando] = useState(false);

  useEffect(() => {
    const dialogo = ref.current;
    if (abierto && !dialogo.open) {
      setDatos(PROVEEDOR_VACIO);
      setErrores({});
      setMensaje('');
      dialogo.showModal();
    }
    if (!abierto && dialogo.open) dialogo.close();
  }, [abierto]);

  function cambiar(campo, valor) {
    setDatos((d) => ({ ...d, [campo]: valor }));
    setErrores(({ [campo]: _q, ...resto }) => resto);
  }

  function revisar(campo) {
    if (!datos[campo]) return;
    const problema = validarCampoProveedor(campo, datos, otros);
    if (problema) setErrores((e) => ({ ...e, [campo]: problema }));
  }

  function mostrarErrores(errs, texto) {
    setErrores(errs);
    setMensaje(texto);
    const primero = CAMPOS_PROVEEDOR.find((c) => errs[c]);
    if (primero) requestAnimationFrame(() => ref.current.querySelector(`[name="${primero}"]`)?.focus());
  }

  async function guardar(e) {
    e.preventDefault();
    const locales = validarProveedor(datos, otros);
    if (Object.keys(locales).length) return mostrarErrores(locales, 'Revisa los campos marcados.');
    setGuardando(true);
    setMensaje('');
    try {
      const { activo: _a, ...generales } = aEnviar(datos);
      alGuardar(await crearProveedor(generales));
    } catch (err) {
      mostrarErrores(err.detalles?.campos ?? (err.campo ? { [err.campo]: err.message } : {}), err.message);
    } finally {
      setGuardando(false);
    }
  }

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
      <form onSubmit={guardar} noValidate>
        <h2 id={`${id}-titulo`} className="dlg_titulo">
          Agregar proveedor
        </h2>
        <div className="dlg_cuerpo pro_formulario">
          {mensaje && (
            <p className="inp_error" role="alert">
              {mensaje}
            </p>
          )}
          <ProveedorCampos idBase={id} datos={datos} errores={errores} alCambiar={cambiar} alSalir={revisar} soloLectura={guardando} compacto />
          <p className="inp_ayuda">
            <span className="inp_requerido">*</span> Campo obligatorio · El código (PRV0001…) lo asigna el sistema. Al agregarlo se abre su
            pestaña para registrar contactos, días de visita y los productos que surte.
          </p>
        </div>
        <div className="dlg_acciones">
          <button type="button" className="btn_secundario" onClick={alCerrar} disabled={guardando}>
            Cancelar
          </button>
          <button type="submit" className="btn_primario" disabled={guardando}>
            {guardando ? 'Guardando…' : 'Agregar proveedor'}
          </button>
        </div>
      </form>
    </dialog>
  );
}
