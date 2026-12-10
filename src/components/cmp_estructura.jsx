import { useEffect, useState } from 'react';
import { Link, NavLink, useLocation } from 'react-router';
import { useAuth } from '../auth/ctx_auth.jsx';
import { RUTA_CAMBIAR_CONTRASENA } from '../auth/cmp_rutaProtegida.jsx';
import { apiGet } from '../api/api_cliente.js';
import { useSistema } from '../ctx_sistema.jsx';
import { buscarAplicativo, modulos } from '../cfg_modulos.js';
import EnlaceAcceso from './cmp_enlaceAcceso.jsx';
import Pestanas, { borrarPestanas } from './cmp_pestanas.jsx';

// Clase de los enlaces del menú; NavLink indica si es la página actual.
const claseEnlace = ({ isActive }) => `lay_lateralEnlace ${isActive ? 'lay_lateralEnlaceActivo' : ''}`;

function EstadoServidor() {
  const [enLinea, setEnLinea] = useState(null);

  useEffect(() => {
    apiGet('/health')
      .then((r) => setEnLinea(r.status === 'ok'))
      .catch(() => setEnLinea(false));
  }, []);

  if (enLinea === null) return null;
  return (
    <p className={`eti_estado ${enLinea ? 'eti_estadoOk' : 'eti_estadoError'}`}>
      {enLinea ? 'Servidor conectado' : 'Sin conexión con el servidor'}
    </p>
  );
}

export default function Layout() {
  const { usuario, salir, permisosVerificados } = useAuth();
  const { nombre: nombreSistema } = useSistema();
  const [menuAbierto, setMenuAbierto] = useState(false);
  const ubicacion = useLocation();

  useEffect(() => setMenuAbierto(false), [ubicacion.pathname]);

  // Si la pestaña activa es un aplicativo, su módulo queda marcado en el menú.
  const aplicativo = buscarAplicativo(ubicacion.pathname.split('/')[1]);

  return (
    <div className={`lay_app ${menuAbierto ? 'lay_appMenuAbierto' : ''}`}>
      <header className="lay_barraMovil">
        <span className="gen_marca lay_barraMovilNombre">{nombreSistema}</span>
        <button
          className="btn_secundario"
          aria-expanded={menuAbierto}
          aria-controls="menu-lateral"
          onClick={() => setMenuAbierto(!menuAbierto)}
        >
          {menuAbierto ? 'Cerrar' : 'Menú'}
        </button>
      </header>

      <aside className="lay_lateral" id="menu-lateral">
        <p className="gen_marca lay_lateralNombre">{nombreSistema}</p>

        <nav aria-label="Módulos">
          <NavLink to="/" end className={claseEnlace}>
            Inicio
          </NavLink>
          {/* Los módulos sin acceso se ven bloqueados (cmp_enlaceAcceso). */}
          {modulos.map((m) => (
            <EnlaceAcceso
              key={m.ruta}
              ruta={m.ruta}
              componente={NavLink}
              className={({ isActive }) => claseEnlace({ isActive: isActive || aplicativo?.modulo.ruta === m.ruta })}
            >
              {m.nombre}
            </EnlaceAcceso>
          ))}
        </nav>

        <div className="lay_lateralPie">
          <EstadoServidor />
          <p className="lay_lateralUsuario">
            {usuario.nombre}
            <span>{usuario.tipo.nombre}</span>
            <span>{usuario.sucursal.nombre}</span>
          </p>
          <Link to={RUTA_CAMBIAR_CONTRASENA}>Cambiar contraseña</Link>
          <button
            className="btn_enlace"
            onClick={() => {
              borrarPestanas(usuario.id);
              salir();
            }}
          >
            Cerrar sesión
          </button>
        </div>
      </aside>

      <div className="lay_contenido">
        {/* Las pestañas esperan a que el servidor confirme los permisos (al recargar la página). */}
        {permisosVerificados ? <Pestanas /> : <p className="gen_textoSecundario">Verificando permisos…</p>}
      </div>
    </div>
  );
}
