import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { useAuth } from '../auth/ctx_auth.jsx';
import { useSistema } from '../ctx_sistema.jsx';
import AlternarTema from '../components/cmp_temaAlternar.jsx';

// Mismas reglas que valida el backend (ctl_auth.js); aquí solo para avisar antes de enviar.
const MIN = 8;
function revisarNueva(nueva, confirmacion, usuario) {
  if (nueva.length < MIN) return `La contraseña nueva debe tener al menos ${MIN} caracteres.`;
  if (!/\p{L}/u.test(nueva) || !/\d/.test(nueva)) return 'La contraseña nueva debe tener letras y números.';
  if (nueva.toLowerCase().includes(usuario.toLowerCase())) return 'La contraseña nueva no puede contener el nombre de usuario.';
  if (nueva !== confirmacion) return { campo: 'confirmacion', mensaje: 'La confirmación no coincide con la contraseña nueva.' };
  return null;
}

const CAMPOS_API = { contrasenaActual: 'actual', contrasenaNueva: 'nueva' };

export default function CambiarContrasena() {
  const { usuario, cambiarContrasena, salir } = useAuth();
  const { nombre: nombreSistema } = useSistema();
  const navegar = useNavigate();
  const [datos, setDatos] = useState({ actual: '', nueva: '', confirmacion: '' });
  const [error, setError] = useState(null); // { campo, mensaje }
  const [enviando, setEnviando] = useState(false);
  const obligatorio = usuario.debeCambiarContrasena;

  const cambiar = (evento) => setDatos({ ...datos, [evento.target.name]: evento.target.value });
  const invalido = (campo) => (error?.campo === campo ? 'true' : undefined);

  async function enviar(evento) {
    evento.preventDefault();
    const problema = revisarNueva(datos.nueva, datos.confirmacion, usuario.usuario);
    if (problema) {
      setError(typeof problema === 'string' ? { campo: 'nueva', mensaje: problema } : problema);
      return;
    }
    setError(null);
    setEnviando(true);
    try {
      await cambiarContrasena(datos.actual, datos.nueva);
      navegar('/', { replace: true });
    } catch (err) {
      // Si el usuario se bloqueó, ctx_auth ya cerró la sesión y RutaProtegida lo lleva al login.
      setError({ campo: CAMPOS_API[err.campo] ?? null, mensaje: err.message });
      setDatos({ ...datos, actual: err.campo === 'contrasenaActual' ? '' : datos.actual });
      setEnviando(false);
    }
  }

  return (
    <div className="lgn_pantalla">
      <section className="lgn_marca" aria-label={nombreSistema}>
        <p className="gen_marca lgn_nombre">{nombreSistema}</p>
        <p className="eti_anaquel lgn_etiqueta">Control de inventario</p>
      </section>

      <main className="lgn_panel">
        <AlternarTema className="lgn_tema" />
        <form className="lgn_form" onSubmit={enviar} noValidate>
          <h1>{obligatorio ? 'Cambia tu contraseña' : 'Cambiar contraseña'}</h1>
          <p className="lgn_texto">
            {obligatorio
              ? `Hola, ${usuario.nombre}. Antes de continuar debes elegir una contraseña nueva.`
              : `Usuario: ${usuario.usuario}. Al cambiarla se cerrarán tus sesiones abiertas en otros equipos.`}
          </p>

          {/* Campo oculto para que el navegador asocie la contraseña al usuario correcto */}
          <input type="text" name="username" autoComplete="username" value={usuario.usuario} readOnly hidden />

          <label className="inp_campo">
            <span>Contraseña actual</span>
            <input
              name="actual"
              type="password"
              autoComplete="current-password"
              autoFocus
              required
              maxLength={72}
              aria-invalid={invalido('actual')}
              value={datos.actual}
              onChange={cambiar}
            />
          </label>

          <label className="inp_campo">
            <span>Contraseña nueva</span>
            <input
              name="nueva"
              type="password"
              autoComplete="new-password"
              required
              maxLength={72}
              aria-invalid={invalido('nueva')}
              aria-describedby="reglas-contrasena"
              value={datos.nueva}
              onChange={cambiar}
            />
            <small id="reglas-contrasena" className="inp_ayuda">
              Mínimo {MIN} caracteres, con letras y números, sin incluir tu nombre de usuario.
            </small>
          </label>

          <label className="inp_campo">
            <span>Confirmar contraseña nueva</span>
            <input
              name="confirmacion"
              type="password"
              autoComplete="new-password"
              required
              maxLength={72}
              aria-invalid={invalido('confirmacion')}
              value={datos.confirmacion}
              onChange={cambiar}
            />
          </label>

          {error && (
            <p className="inp_error" role="alert">
              {error.mensaje}
            </p>
          )}

          <button
            className="btn_primario"
            type="submit"
            disabled={enviando || !datos.actual || !datos.nueva || !datos.confirmacion}
          >
            {enviando ? 'Guardando…' : 'Guardar contraseña'}
          </button>

          <div className="lgn_acciones">
            {obligatorio ? (
              <button type="button" className="btn_enlace" onClick={salir}>
                Cerrar sesión
              </button>
            ) : (
              <Link to="/">Cancelar</Link>
            )}
          </div>
        </form>
      </main>
    </div>
  );
}
