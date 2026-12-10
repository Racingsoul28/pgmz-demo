import { Route, Routes } from 'react-router';
import RutaProtegida, { RUTA_CAMBIAR_CONTRASENA } from './auth/cmp_rutaProtegida.jsx';
import Layout from './components/cmp_estructura.jsx';
import Login from './pages/frm_login.jsx';
import CambiarContrasena from './pages/frm_loginCambiarContrasena.jsx';

// Dentro de Layout las pantallas se abren en pestañas (components/cmp_pestanas.jsx);
// qué muestra cada ruta está en app_pantallas.jsx.
export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route element={<RutaProtegida />}>
        <Route path={RUTA_CAMBIAR_CONTRASENA} element={<CambiarContrasena />} />
        <Route path="*" element={<Layout />} />
      </Route>
    </Routes>
  );
}
