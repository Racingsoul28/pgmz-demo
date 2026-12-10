import { useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router';
import { useAuth } from '../auth/ctx_auth.jsx';
import { useSistema } from '../ctx_sistema.jsx';
import AlternarTema from '../components/cmp_temaAlternar.jsx';

export default function Login() {
  const { usuario, entrar, aviso } = useAuth();
  const { nombre: nombreSistema } = useSistema();
  const navegar = useNavigate();
  const ubicacion = useLocation();
  const [datos, setDatos] = useState({ usuario: '', contrasena: '' });
  const [error, setError] = useState('');
  const [enviando, setEnviando] = useState(false);

  if (usuario) return <Navigate to="/" replace />;

  const cambiar = (evento) => setDatos({ ...datos, [evento.target.name]: evento.target.value });

  async function enviar(evento) {
    evento.preventDefault();
    setError('');
    setEnviando(true);
    try {
      await entrar(datos.usuario.trim(), datos.contrasena);
      // Si tiene pendiente el cambio de contraseña, RutaProtegida lo lleva a esa pantalla.
      navegar(ubicacion.state?.desde ?? '/', { replace: true });
    } catch (err) {
      setError(err.message);
      setDatos({ ...datos, contrasena: '' });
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
          <h1>Iniciar sesión</h1>

          {aviso && !error && (
            <p className="gen_aviso" role="status">
              {aviso}
            </p>
          )}

          <label className="inp_campo">
            <span>Usuario</span>
            <input
              name="usuario"
              autoComplete="username"
              autoFocus
              required
              maxLength={40}
              value={datos.usuario}
              onChange={cambiar}
            />
          </label>

          <label className="inp_campo">
            <span>Contraseña</span>
            <input
              name="contrasena"
              type="password"
              autoComplete="current-password"
              required
              maxLength={72}
              value={datos.contrasena}
              onChange={cambiar}
            />
          </label>

          {error && (
            <p className="inp_error" role="alert">
              {error}
            </p>
          )}

          <button
            className="btn_primario"
            type="submit"
            disabled={enviando || !datos.usuario.trim() || !datos.contrasena}
          >
            {enviando ? 'Entrando…' : 'Entrar'}
          </button>
        </form>
      </main>
    </div>
  );
}
