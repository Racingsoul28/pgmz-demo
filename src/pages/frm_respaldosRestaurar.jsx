import { useEffect, useId, useState } from 'react';
import { restaurarRespaldo } from '../api/api_respaldos.js';
import { formatoFechaHora } from '../utl_formato.js';
import { formatoTamano, hace } from '../utl_respaldos.js';

const PALABRA = 'RESTAURAR';
const VACIO = { motivo: '', contrasena: '', confirmacion: '' };

// Confirma la restauración de un respaldo: motivo, contraseña del usuario y la palabra
// RESTAURAR. Al aceptarse, el servidor entra en mantenimiento y alPedir recibe la orden.
//   respaldo → el respaldo elegido (null = cerrado)
export default function RespaldoRestaurar({ respaldo, alPedir, alCerrar }) {
  const id = useId();
  const [campos, setCampos] = useState(VACIO);
  const [errores, setErrores] = useState({});
  const [error, setError] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [abierto, setAbierto] = useState(null);
  const [dialogo, setDialogo] = useState(null);

  if (respaldo !== abierto) {
    setAbierto(respaldo);
    setCampos(VACIO);
    setErrores({});
    setError('');
  }
  useEffect(() => {
    if (!dialogo) return;
    if (respaldo && !dialogo.open) dialogo.showModal();
    if (!respaldo && dialogo.open) dialogo.close();
  }, [respaldo, dialogo]);

  const cambiar = (campo) => (e) => {
    setCampos((c) => ({ ...c, [campo]: e.target.value }));
    setErrores((x) => ({ ...x, [campo]: undefined }));
  };

  async function enviar(e) {
    e.preventDefault();
    const nuevos = {};
    if (campos.motivo.trim().length < 5) nuevos.motivo = 'Explica el motivo de la restauración.';
    if (!campos.contrasena) nuevos.contrasena = 'Escribe tu contraseña.';
    if (campos.confirmacion.trim() !== PALABRA) nuevos.confirmacion = `Escribe ${PALABRA} en mayúsculas.`;
    setErrores(nuevos);
    if (Object.keys(nuevos).length) return;

    setEnviando(true);
    setError('');
    try {
      const { orden } = await restaurarRespaldo(respaldo.archivo, {
        motivo: campos.motivo.trim(),
        contrasena: campos.contrasena,
        confirmacion: campos.confirmacion.trim(),
      });
      alPedir(orden);
    } catch (err) {
      if (err.campo) setErrores({ [err.campo]: err.message });
      else setError(err.message);
      setCampos((c) => ({ ...c, contrasena: '' }));
    } finally {
      setEnviando(false);
    }
  }

  const campo = (nombre, etiqueta, control, ayuda) => (
    <label className="inp_campo">
      <span>{etiqueta}</span>
      {control}
      {ayuda && !errores[nombre] && <small className="gen_textoSecundario">{ayuda}</small>}
      {errores[nombre] && (
        <small className="inp_error" id={`${id}-${nombre}-error`}>
          {errores[nombre]}
        </small>
      )}
    </label>
  );
  const atributos = (nombre) => ({
    value: campos[nombre],
    onChange: cambiar(nombre),
    disabled: enviando,
    'aria-invalid': errores[nombre] ? 'true' : undefined,
    'aria-describedby': errores[nombre] ? `${id}-${nombre}-error` : undefined,
  });

  return (
    <dialog
      ref={setDialogo}
      className="dlg_dialogo dlg_formulario"
      aria-labelledby={`${id}-titulo`}
      onCancel={(e) => {
        e.preventDefault();
        if (!enviando) alCerrar();
      }}
    >
      <form onSubmit={enviar} noValidate>
        <h2 id={`${id}-titulo`} className="dlg_titulo">
          Restaurar respaldo
        </h2>
        {respaldo && (
          <div className="dlg_cuerpo ope_formulario">
            <p>
              Todo el sistema regresará al <strong>{formatoFechaHora(respaldo.fecha)}</strong> ({hace(respaldo.fecha)}). Lo que se registró
              después (ventas, compras, cambios de inventario…) dejará de verse.
            </p>
            <ul className="res_restaurarLista">
              <li>
                Respaldo: <span className="pro_mono">{respaldo.archivo}</span> ({formatoTamano(respaldo.tamano)})
              </li>
              <li>Antes se respalda la base actual, y queda guardada como «base anterior» por si hay que volver.</li>
              <li>Durante unos minutos nadie podrá usar el sistema. Al terminar, todos deben iniciar sesión de nuevo.</li>
            </ul>
            {error && (
              <p className="inp_error" role="alert">
                {error}
              </p>
            )}
            {campo(
              'motivo',
              'Motivo',
              <textarea {...atributos('motivo')} rows={2} maxLength={500} autoFocus />,
              'Queda en la bitácora junto con tu usuario.',
            )}
            {campo('contrasena', 'Tu contraseña', <input {...atributos('contrasena')} type="password" autoComplete="current-password" maxLength={72} />)}
            {campo(
              'confirmacion',
              `Escribe ${PALABRA} para confirmar`,
              <input {...atributos('confirmacion')} type="text" autoComplete="off" spellCheck={false} maxLength={20} />,
            )}
          </div>
        )}
        <div className="dlg_acciones">
          <button type="button" className="btn_secundario" onClick={alCerrar} disabled={enviando}>
            Cancelar
          </button>
          <button type="submit" className="btn_peligro" disabled={enviando}>
            {enviando ? 'Enviando…' : 'Restaurar'}
          </button>
        </div>
      </form>
    </dialog>
  );
}
