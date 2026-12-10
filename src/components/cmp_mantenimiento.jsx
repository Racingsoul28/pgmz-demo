import { useEffect, useId, useRef, useState } from 'react';
import { consultarMantenimiento } from '../api/api_respaldos.js';
import { formatoFechaHora } from '../utl_formato.js';

const CONSULTAR_CADA_MS = 2500;

// Aviso a pantalla completa mientras se restaura un respaldo (el servidor responde 503
// «mantenimiento» a todo). Consulta GET /api/mantenimiento hasta que termina.
//   estado      → null (oculto) o { idOrden? }: con idOrden (quien pidió la restauración)
//                 muestra cómo terminó; sin él se cierra solo al terminar.
//   alTerminar  → recibe 'ok' | 'error' | 'fin'
export default function AvisoMantenimiento({ estado, alTerminar }) {
  const ref = useRef(null);
  const id = useId();
  const [info, setInfo] = useState(null); // respuesta de /api/mantenimiento
  const [final, setFinal] = useState(null); // { estado, mensaje } de la orden propia
  const abierto = Boolean(estado);
  const idOrden = estado?.idOrden;

  useEffect(() => {
    const dialogo = ref.current;
    if (abierto && !dialogo.open) dialogo.showModal();
    if (!abierto && dialogo.open) dialogo.close();
    if (!abierto) {
      setInfo(null);
      setFinal(null);
    }
  }, [abierto]);

  useEffect(() => {
    if (!abierto || final) return undefined;
    let vigente = true;
    let temporizador;
    const consultar = async () => {
      try {
        const r = await consultarMantenimiento(idOrden);
        if (!vigente) return;
        setInfo(r);
        const terminoPropia = idOrden && r.resultado && (r.resultado.estado === 'ok' || r.resultado.estado === 'error');
        if (terminoPropia && !r.activo) {
          setFinal(r.resultado);
          return;
        }
        if (!idOrden && !r.activo) {
          alTerminar('fin');
          return;
        }
      } catch {
        // el servidor puede no responder unos segundos mientras se reconecta a la base
      }
      if (vigente) temporizador = setTimeout(consultar, CONSULTAR_CADA_MS);
    };
    consultar();
    return () => {
      vigente = false;
      clearTimeout(temporizador);
    };
  }, [abierto, idOrden, final, alTerminar]);

  const orden = info?.orden;
  return (
    <dialog
      ref={ref}
      className="dlg_dialogo res_mantenimiento"
      aria-labelledby={`${id}-titulo`}
      aria-describedby={`${id}-cuerpo`}
      onCancel={(e) => e.preventDefault()}
    >
      {!final ? (
        <>
          <h2 id={`${id}-titulo`} className="dlg_titulo">
            Sistema en mantenimiento
          </h2>
          <div id={`${id}-cuerpo`} className="dlg_cuerpo" role="status">
            <p className="res_mantenimientoEstado">
              <span className="res_girando" aria-hidden="true" />
              Se está restaurando un respaldo de la base de datos.
            </p>
            {orden && (
              <p className="gen_textoSecundario">
                {orden.archivo}
                {orden.usuario && ` · pedido por ${orden.usuario}`}
                {orden.solicitada && ` · ${formatoFechaHora(orden.solicitada)}`}
              </p>
            )}
            <p>El sistema volverá a funcionar en unos minutos. No cierres esta ventana; después habrá que iniciar sesión de nuevo.</p>
          </div>
        </>
      ) : (
        <>
          <h2 id={`${id}-titulo`} className="dlg_titulo">
            {final.estado === 'ok' ? 'Restauración terminada' : 'No se pudo restaurar'}
          </h2>
          <div id={`${id}-cuerpo`} className="dlg_cuerpo">
            <p className={final.estado === 'ok' ? 'gen_aviso' : 'inp_error'} role="alert">
              {final.mensaje}
            </p>
            <p>
              {final.estado === 'ok'
                ? 'Todas las sesiones se cerraron: tú y los demás usuarios deben iniciar sesión de nuevo.'
                : 'La base de datos quedó como estaba. Revisa el registro en Administración › Respaldos.'}
            </p>
          </div>
          <div className="dlg_acciones">
            <button type="button" className="btn_primario" onClick={() => alTerminar(final.estado)} autoFocus>
              {final.estado === 'ok' ? 'Iniciar sesión' : 'Cerrar'}
            </button>
          </div>
        </>
      )}
    </dialog>
  );
}
