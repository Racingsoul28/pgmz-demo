import { Navigate, Outlet, useLocation } from 'react-router';
import { useAuth } from './ctx_auth.jsx';

export const RUTA_CAMBIAR_CONTRASENA = '/cambiar-contrasena';

// Sin sesión: al login. Con el cambio de contraseña pendiente: solo puede estar en esa pantalla.
export default function RutaProtegida() {
  const { usuario } = useAuth();
  const ubicacion = useLocation();

  if (!usuario) return <Navigate to="/login" replace state={{ desde: ubicacion.pathname }} />;
  if (usuario.debeCambiarContrasena && ubicacion.pathname !== RUTA_CAMBIAR_CONTRASENA) {
    return <Navigate to={RUTA_CAMBIAR_CONTRASENA} replace />;
  }
  return <Outlet />;
}
