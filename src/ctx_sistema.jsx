import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { apiGet } from './api/api_cliente.js';
import { config } from './cfg_general.js';

// Nombre del sistema (parámetro sistema_nombre, Configuración → Parámetros → Negocio).
// Se pide sin sesión porque el login también lo muestra. Se guarda en este equipo para
// que al abrir no aparezca primero el nombre de fábrica y luego cambie.
const CLAVE = 'pgmz.nombreSistema';

const leerGuardado = () => {
  try {
    return localStorage.getItem(CLAVE);
  } catch {
    return null;
  }
};

const ContextoSistema = createContext({ nombre: config.nombreSistema, recargar: () => {} });

export function SistemaProvider({ children }) {
  const [nombre, setNombre] = useState(() => leerGuardado() || config.nombreSistema);

  const recargar = useCallback(async () => {
    try {
      const datos = await apiGet('/sistema', { conSesion: false });
      if (!datos?.nombre) return;
      setNombre(datos.nombre);
      localStorage.setItem(CLAVE, datos.nombre);
    } catch {
      // Sin servidor se queda el último nombre conocido.
    }
  }, []);

  useEffect(() => {
    recargar();
  }, [recargar]);

  useEffect(() => {
    document.title = nombre;
  }, [nombre]);

  return <ContextoSistema.Provider value={{ nombre, recargar }}>{children}</ContextoSistema.Provider>;
}

export const useSistema = () => useContext(ContextoSistema);
