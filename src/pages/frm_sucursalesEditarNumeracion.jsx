import { useEffect, useId, useRef, useState } from 'react';
import { crearNumeracion } from '../api/api_cajas.js';
import { hoyIso } from '../utl_formato.js';
import { numeroDocumento, validarNumeracion } from '../utl_cajas.js';

// Ventana para registrar un rango de numeración en una caja: el rango autorizado por el SAR
// (CAI, rango y fecha límite) para facturas y notas de crédito, o un rango de tickets internos.
// Si la caja ya tiene un rango activo del mismo tipo, se pide confirmar que lo reemplaza.
//   sucursal → { codigoEstablecimiento };  caja → la caja;  tipos → tipos de documento
//   alGuardar(respuesta del servidor, texto del aviso)
export default function SucursalNumeracion({ abierto, sucursal, caja, tipos, alGuardar, alCerrar }) {
  const ref = useRef(null);
  const id = useId();
  const vacio = { idDocumentoTipo: '', cai: '', rangoInicial: '1', rangoFinal: '', fechaAutorizacion: '', fechaLimite: '' };
  const [datos, setDatos] = useState(vacio);
  const [errores, setErrores] = useState({});
  const [mensaje, setMensaje] = useState('');
  const [reemplazo, setReemplazo] = useState(''); // texto del servidor cuando ya hay una activa
  const [guardando, setGuardando] = useState(false);

  useEffect(() => {
    const dialogo = ref.current;
    if (abierto && !dialogo.open) {
      const fiscal = tipos.find((t) => t.esFiscal);
      setDatos({ ...vacio, idDocumentoTipo: fiscal ? String(fiscal.id) : '' });
      setErrores({});
      setMensaje('');
      setReemplazo('');
      dialogo.showModal();
    }
    if (!abierto && dialogo.open) dialogo.close();
  }, [abierto, tipos]); // vacio es constante: no hace falta como dependencia

  const tipo = tipos.find((t) => String(t.id) === datos.idDocumentoTipo);
  const activa = caja && tipo ? caja.numeraciones.find((n) => n.activo && n.idDocumentoTipo === tipo.id) : null;

  function cambiar(campo, valor) {
    setDatos((d) => ({ ...d, [campo]: valor }));
    setErrores(({ [campo]: _q, ...resto }) => resto);
    setReemplazo('');
  }

  async function guardar(e) {
    e.preventDefault();
    const locales = validarNumeracion(datos, tipo, hoyIso());
    if (Object.keys(locales).length) {
      setErrores(locales);
      setMensaje('Revisa los campos marcados.');
      return;
    }
    setGuardando(true);
    setMensaje('');
    try {
      const r = await crearNumeracion(caja.id, {
        idDocumentoTipo: tipo.id,
        cai: tipo.esFiscal ? datos.cai : '',
        rangoInicial: Number(datos.rangoInicial),
        rangoFinal: Number(datos.rangoFinal),
        fechaAutorizacion: datos.fechaAutorizacion,
        fechaLimite: datos.fechaLimite,
        reemplazar: Boolean(reemplazo),
      });
      alGuardar(r, `Se registró la numeración de «${tipo.nombre}» en ${caja.nombre}.`);
    } catch (err) {
      if (err.codigo === 'hay_activa') {
        setReemplazo(err.message);
      } else {
        setErrores(err.detalles?.campos ?? {});
        setMensaje(err.message);
      }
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
  const campo = (nombre, extra) => ({
    name: nombre,
    value: datos[nombre],
    onChange: (e) => cambiar(nombre, e.target.value),
    disabled: guardando,
    autoComplete: 'off',
    ...marca(nombre),
    ...extra,
  });
  const ejemploIni = Number(datos.rangoInicial) || 1;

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
          Registrar numeración · {caja?.nombre}
        </h2>
        <div className="dlg_cuerpo suc_formulario">
          {mensaje && (
            <p className="inp_error" role="alert">
              {mensaje}
            </p>
          )}
          <label className="inp_campo">
            <span>
              Documento <span className="inp_requerido">*</span>
            </span>
            <select {...campo('idDocumentoTipo')}>
              <option value="">Elige el tipo de documento</option>
              {tipos.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.nombre}
                  {t.esFiscal ? '' : ' (no fiscal)'}
                </option>
              ))}
            </select>
            {error('idDocumentoTipo')}
            {activa && (
              <span className="inp_ayuda">
                Ya tiene un rango activo ({activa.rangoInicial}–{activa.rangoFinal}): al registrar este, el anterior queda inactivo.
              </span>
            )}
          </label>

          {tipo?.esFiscal && (
            <label className="inp_campo">
              <span>
                CAI <span className="inp_requerido">*</span>
              </span>
              <input
                {...campo('cai', { maxLength: 40, placeholder: '35BD6A-0195F4-B34BAA-8B7D3A-EF2C4F-E5', className: 'suc_mono' })}
                onChange={(e) => cambiar('cai', e.target.value.toUpperCase())}
              />
              {error('cai')}
              <span className="inp_ayuda">Código de Autorización de Impresión, como sale en la resolución del SAR.</span>
            </label>
          )}

          <div className="suc_fila">
            <label className="inp_campo">
              <span>
                Desde el número <span className="inp_requerido">*</span>
              </span>
              <input {...campo('rangoInicial', { inputMode: 'numeric', maxLength: 8 })} onChange={(e) => cambiar('rangoInicial', e.target.value.replace(/\D/g, ''))} />
              {error('rangoInicial')}
            </label>
            <label className="inp_campo">
              <span>
                Hasta el número <span className="inp_requerido">*</span>
              </span>
              <input {...campo('rangoFinal', { inputMode: 'numeric', maxLength: 8 })} onChange={(e) => cambiar('rangoFinal', e.target.value.replace(/\D/g, ''))} />
              {error('rangoFinal')}
            </label>
          </div>
          {tipo && (
            <p className="inp_ayuda">
              Primer documento: <span className="suc_mono">{numeroDocumento(sucursal.codigoEstablecimiento, caja.puntoEmision, tipo, ejemploIni)}</span>
            </p>
          )}

          <div className="suc_fila">
            <label className="inp_campo">
              <span>
                Fecha de autorización <span className="suc_opcional">(opcional)</span>
              </span>
              <input type="date" {...campo('fechaAutorizacion')} />
              {error('fechaAutorizacion')}
            </label>
            <label className="inp_campo">
              <span>
                Fecha límite de emisión {tipo?.esFiscal ? <span className="inp_requerido">*</span> : <span className="suc_opcional">(opcional)</span>}
              </span>
              <input type="date" {...campo('fechaLimite')} min={hoyIso()} />
              {error('fechaLimite')}
            </label>
          </div>

          {reemplazo && (
            <div className="gen_aviso suc_mensaje" role="alert">
              <span>{reemplazo}</span>
            </div>
          )}
          <p className="inp_ayuda">
            <span className="inp_requerido">*</span> Campo obligatorio
          </p>
        </div>
        <div className="dlg_acciones">
          <button type="button" className="btn_secundario" onClick={alCerrar} disabled={guardando}>
            Cancelar
          </button>
          <button type="submit" className={reemplazo ? 'btn_peligro' : 'btn_primario'} disabled={guardando || !caja}>
            {guardando ? 'Guardando…' : reemplazo ? 'Reemplazar el rango activo' : 'Registrar numeración'}
          </button>
        </div>
      </form>
    </dialog>
  );
}
