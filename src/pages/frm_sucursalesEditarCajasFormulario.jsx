import { useEffect, useId, useRef, useState } from 'react';
import { crearCaja, editarCaja } from '../api/api_cajas.js';
import { PATRON_PUNTO, siguientePunto, validarCaja } from '../utl_cajas.js';

// Ventana para agregar o editar una caja (punto de emisión) de una sucursal.
//   sucursal  → { id, nombre, codigoEstablecimiento }
//   caja      → la que se edita; null para agregar
//   cajas     → las de la sucursal (repetidos y punto sugerido)
//   alGuardar(respuesta del servidor: { cajas, tiposDocumento, caja }, texto del aviso)
export default function SucursalCajaFormulario({ abierto, sucursal, caja, cajas, alGuardar, alCerrar }) {
  const ref = useRef(null);
  const id = useId();
  const [datos, setDatos] = useState({ nombre: '', puntoEmision: '', activo: true });
  const [errores, setErrores] = useState({});
  const [mensaje, setMensaje] = useState('');
  const [guardando, setGuardando] = useState(false);

  useEffect(() => {
    const dialogo = ref.current;
    if (abierto && !dialogo.open) {
      setDatos(
        caja
          ? { nombre: caja.nombre, puntoEmision: caja.puntoEmision, activo: caja.activo }
          : { nombre: `Caja ${cajas.length + 1}`, puntoEmision: siguientePunto(cajas), activo: true },
      );
      setErrores({});
      setMensaje('');
      dialogo.showModal();
    }
    if (!abierto && dialogo.open) dialogo.close();
  }, [abierto, caja, cajas]);

  const editando = Boolean(caja);
  const puntoFijo = editando && caja.documentos > 0;
  const bloqueoDesactivar = editando && caja.activo && caja.turnoAbierto ? `Tiene un turno abierto (${caja.turnoAbierto.usuario}): ciérralo antes de desactivarla.` : '';

  function cambiar(campo, valor) {
    setDatos((d) => ({ ...d, [campo]: valor }));
    setErrores(({ [campo]: _q, ...resto }) => resto);
  }

  async function guardar(e) {
    e.preventDefault();
    const locales = validarCaja(datos, cajas, caja?.id ?? null);
    if (Object.keys(locales).length) {
      setErrores(locales);
      setMensaje('Revisa los campos marcados.');
      return;
    }
    const enviar = { nombre: datos.nombre.trim(), puntoEmision: datos.puntoEmision.trim() };
    if (editando && enviar.nombre === caja.nombre && enviar.puntoEmision === caja.puntoEmision && datos.activo === caja.activo) return alCerrar();
    setGuardando(true);
    setMensaje('');
    try {
      const r = editando ? await editarCaja(caja.id, { ...enviar, activo: datos.activo }) : await crearCaja({ idSucursal: sucursal.id, ...enviar });
      alGuardar(r, editando ? `Se guardaron los cambios de «${r.caja.nombre}».` : `Se agregó «${r.caja.nombre}» con su numeración de tickets internos.`);
    } catch (err) {
      setErrores(err.detalles?.campos ?? {});
      setMensaje(err.message);
    } finally {
      setGuardando(false);
    }
  }

  const marca = (campo) => (errores[campo] ? { 'aria-invalid': 'true', 'aria-describedby': `${id}-${campo}-error` } : {});
  const error = (campo) =>
    errores[campo] ? (
      <span id={`${id}-${campo}-error`} className="inp_errorCampo">
        {errores[campo]}
      </span>
    ) : null;
  const punto = PATRON_PUNTO.test(datos.puntoEmision) ? datos.puntoEmision : '___';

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
          {editando ? `Editar ${caja.nombre}` : `Agregar caja a ${sucursal.nombre}`}
        </h2>
        <div className="dlg_cuerpo suc_formulario">
          {mensaje && (
            <p className="inp_error" role="alert">
              {mensaje}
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
              maxLength={40}
              autoComplete="off"
              autoFocus
              disabled={guardando}
              {...marca('nombre')}
            />
            {error('nombre')}
          </label>
          <label className="inp_campo suc_campoCorto">
            <span>
              Punto de emisión <span className="inp_requerido">*</span>
            </span>
            <input
              name="puntoEmision"
              value={datos.puntoEmision}
              onChange={(e) => cambiar('puntoEmision', e.target.value.replace(/\D/g, '').slice(0, 3))}
              inputMode="numeric"
              maxLength={3}
              autoComplete="off"
              disabled={guardando || puntoFijo}
              className="suc_mono"
              {...marca('puntoEmision')}
            />
            {error('puntoEmision')}
            <span className="inp_ayuda">
              {puntoFijo
                ? 'Ya emitió documentos con este punto de emisión: no se puede cambiar.'
                : `El código que el SAR le asigna a esta caja. Sus facturas se numerarán ${sucursal.codigoEstablecimiento}-${punto}-01-00000001.`}
            </span>
          </label>
          {editando && (
            <>
              <label className="suc_casilla">
                <input
                  type="checkbox"
                  name="activo"
                  checked={datos.activo}
                  disabled={guardando || (caja.activo && datos.activo && Boolean(bloqueoDesactivar))}
                  onChange={(e) => cambiar('activo', e.target.checked)}
                  {...marca('activo')}
                />
                <span>
                  Caja activa
                  <span className="inp_ayuda suc_casillaAyuda">{bloqueoDesactivar || 'En una caja inactiva no se pueden abrir turnos ni vender.'}</span>
                </span>
              </label>
              {error('activo')}
            </>
          )}
          <p className="inp_ayuda">
            <span className="inp_requerido">*</span> Campo obligatorio
          </p>
        </div>
        <div className="dlg_acciones">
          <button type="button" className="btn_secundario" onClick={alCerrar} disabled={guardando}>
            Cancelar
          </button>
          <button type="submit" className="btn_primario" disabled={guardando}>
            {guardando ? 'Guardando…' : editando ? 'Guardar cambios' : 'Agregar caja'}
          </button>
        </div>
      </form>
    </dialog>
  );
}
