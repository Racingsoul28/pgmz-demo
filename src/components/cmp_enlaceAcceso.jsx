import { Link, useNavigate } from 'react-router';
import { useAuth } from '../auth/ctx_auth.jsx';
import Icono from './cmp_iconos.jsx';

// Enlace a un módulo o aplicativo que respeta los permisos.
//   - Con acceso: un enlace normal (Link, o NavLink si se pasa como "componente").
//   - Sin acceso: un botón deshabilitado, atenuado y con candado. Si aun así recibe un clic
//     (p. ej. alguien le quitó "disabled" desde las herramientas del desarrollador), vuelve a
//     revisar el permiso y muestra la ventana "No tienes permiso" en lugar de abrirlo.
//
//   ruta       → ruta sin barra inicial ('administracion', 'usuarios')
//   className  → clases del enlace; puede ser una función ({ isActive }) como en NavLink
//   candado    → mostrar el icono de candado cuando está bloqueado (por defecto sí)
export default function EnlaceAcceso({ ruta, componente: Componente = Link, className, children, candado = true, ...resto }) {
  const { revisarAcceso, avisarSinPermiso } = useAuth();
  const navegar = useNavigate();
  const acceso = revisarAcceso(ruta);

  if (acceso.permitido) {
    return (
      <Componente to={`/${ruta}`} className={className} {...resto}>
        {children}
      </Componente>
    );
  }

  const clase = typeof className === 'function' ? className({ isActive: false }) : className;
  return (
    <button
      type="button"
      className={`${clase ?? ''} acc_bloqueado`}
      // "disabled" se pone en el elemento y no como propiedad de React: con la propiedad, React
      // ignora los clics aunque se quite el atributo, y entonces no se mostraría la ventana.
      ref={(boton) => boton?.setAttribute('disabled', '')}
      aria-disabled="true"
      title={`Sin acceso: te falta ${acceso.faltan.map((f) => f.nombre.toLowerCase()).join(' y ')}`}
      onClick={() => {
        // Se vuelve a revisar al momento del clic: si ya tiene acceso, se abre.
        if (revisarAcceso(ruta).permitido) navegar(`/${ruta}`);
        else avisarSinPermiso(undefined, ruta);
      }}
    >
      {children}
      {candado && (
        <span className="acc_candado">
          <Icono nombre="candado" />
          <span className="gen_soloLectores"> (sin acceso)</span>
        </span>
      )}
    </button>
  );
}
