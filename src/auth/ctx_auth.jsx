import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import * as auth from '../api/api_auth.js';
import { borrarSesion, escucharSesion, leerSesion } from '../api/api_cliente.js';
import AvisoMantenimiento from '../components/cmp_mantenimiento.jsx';
import DialogoSinPermiso from '../components/cmp_sinPermiso.jsx';
import { mensajeSinAcceso, revisarAcceso } from '../utl_acceso.js';
import { escuchar } from '../utl_eventos.js';

const AuthContext = createContext(null);

const REVISAR_CADA_MS = 15_000; // cada cuánto se revisa si la sesión ya venció
const RENOVAR_CADA_MS = 60_000; // con actividad del usuario, renovar como máximo una vez por minuto
const PERMISOS_CADA_MS = 10_000; // al volver a la ventana, pedir permisos como máximo cada 10 s
const EVENTOS_ACTIVIDAD = ['pointerdown', 'keydown'];
const MENSAJE_VENCIDA = 'La sesión venció por inactividad. Inicia sesión de nuevo.';
const MENSAJE_RESTAURADO = 'Se restauró un respaldo de la base de datos. Inicia sesión de nuevo.';

// Sesión guardada solo si tiene el formato actual y no ha vencido.
function sesionInicial() {
  const s = leerSesion();
  if (s?.token && typeof s.venceEn === 'number' && s.usuario?.sucursal?.nombre) {
    if (s.venceEn > Date.now()) return { sesion: s, aviso: '' };
    borrarSesion();
    return { sesion: null, aviso: MENSAJE_VENCIDA };
  }
  borrarSesion();
  return { sesion: null, aviso: '' };
}

export function AuthProvider({ children }) {
  const [inicial] = useState(sesionInicial);
  const [sesion, setSesion] = useState(inicial.sesion);
  const [aviso, setAviso] = useState(inicial.aviso); // mensaje para la pantalla de login
  const [sinPermiso, setSinPermiso] = useState(null); // { mensaje } de la ventana "No tienes permiso"
  const [mantenimiento, setMantenimiento] = useState(null); // { idOrden? } mientras se restaura un respaldo
  const ultimaRenovacion = useRef(Date.now());
  const ultimosPermisos = useRef(0);
  const conSesion = Boolean(sesion?.token);
  const idUsuario = sesion?.usuario?.id;

  const perder = useCallback((mensaje) => {
    borrarSesion();
    setSesion(null);
    setAviso(mensaje ?? '');
    setSinPermiso(null);
  }, []);

  // Trae del servidor los permisos actuales. Los guardados en el navegador no se toman como
  // ciertos: pudieron cambiar (otro administrador) o haberse modificado a mano.
  //   forzar → sin esperar el intervalo mínimo (tras un cambio de permisos o un 403)
  const refrescarPermisos = useCallback((forzar = false) => {
    if (!leerSesion()?.token) return;
    if (!forzar && Date.now() - ultimosPermisos.current < PERMISOS_CADA_MS) return;
    ultimosPermisos.current = Date.now();
    auth.consultarSesion().then(setSesion).catch(() => {
      // 401 ya lo atendió "perdida"; sin conexión se mantienen los permisos que había
    });
  }, []);

  const avisarSinPermiso = useCallback((mensaje) => setSinPermiso({ mensaje }), []);

  // api_cliente avisa cuando el servidor renueva la sesión, la rechaza (401/423) o niega
  // una acción por falta de permiso (403).
  useEffect(() => {
    escucharSesion({
      renovada: (venceEn) => {
        ultimaRenovacion.current = Date.now();
        setSesion((s) => s && { ...s, venceEn });
      },
      perdida: perder,
      mantenimiento: () => setMantenimiento((m) => m ?? {}),
      sinPermiso: (mensaje) => {
        avisarSinPermiso(mensaje);
        refrescarPermisos(true);
      },
    });
  }, [perder, avisarSinPermiso, refrescarPermisos]);

  // Permisos al día: al volver a esta ventana y cuando se guardan permisos, tipos o el propio usuario.
  useEffect(() => {
    if (!conSesion) return undefined;
    const alVolver = () => document.visibilityState === 'visible' && refrescarPermisos();
    window.addEventListener('focus', alVolver);
    document.addEventListener('visibilitychange', alVolver);
    const ahora = () => refrescarPermisos(true);
    const dejar = [
      escuchar('permisoGuardado', ahora),
      escuchar('tipoUsuarioGuardado', ahora),
      escuchar('usuarioGuardado', (u) => u?.id === idUsuario && ahora()),
    ];
    return () => {
      window.removeEventListener('focus', alVolver);
      document.removeEventListener('visibilitychange', alVolver);
      dejar.forEach((fn) => fn());
    };
  }, [conSesion, idUsuario, refrescarPermisos]);

  // Al abrir o recargar la página: valida la sesión guardada y trae el perfil actualizado.
  // Hasta que el servidor responde, las pantallas no se muestran (permisosVerificados): así no
  // se usan permisos del navegador que pudieron modificarse a mano.
  const [verificados, setVerificados] = useState(!inicial.sesion);
  useEffect(() => {
    if (!inicial.sesion) return;
    auth
      .consultarSesion()
      .then(setSesion)
      .catch(() => {
        // 401 ya lo atendió "perdida"; sin conexión se mantiene la sesión guardada
        // (el servidor igual revisará cada petición)
      })
      .finally(() => setVerificados(true));
  }, [inicial]);

  // Inactividad: cierra la sesión al vencer y la renueva mientras el usuario trabaja.
  useEffect(() => {
    if (!conSesion) return undefined;

    let renovando = false;
    const alActuar = () => {
      if (renovando || Date.now() - ultimaRenovacion.current < RENOVAR_CADA_MS) return;
      renovando = true;
      auth.consultarSesion().then(setSesion).catch(() => {}).finally(() => { renovando = false; });
    };
    const revisar = () => {
      const venceEn = leerSesion()?.venceEn;
      if (venceEn && venceEn <= Date.now()) perder(MENSAJE_VENCIDA);
    };

    EVENTOS_ACTIVIDAD.forEach((e) => window.addEventListener(e, alActuar, { passive: true }));
    const intervalo = setInterval(revisar, REVISAR_CADA_MS);
    return () => {
      EVENTOS_ACTIVIDAD.forEach((e) => window.removeEventListener(e, alActuar));
      clearInterval(intervalo);
    };
  }, [conSesion, perder]);

  // Fin del mantenimiento. Si la restauración se completó, las sesiones de la base restaurada
  // están cerradas: quien la pidió va directo al login; los demás lo sabrán con la siguiente
  // petición (401 sesion_revocada), que se fuerza revisando la sesión.
  const terminarMantenimiento = useCallback(
    (resultado) => {
      setMantenimiento(null);
      if (resultado === 'ok') perder(MENSAJE_RESTAURADO);
      else refrescarPermisos(true);
    },
    [perder, refrescarPermisos],
  );

  const tienePermiso = (codigo) => Boolean(sesion?.usuario?.permisos?.includes(codigo));

  const valor = {
    usuario: sesion?.usuario ?? null,
    aviso,
    async entrar(usuario, contrasena) {
      setAviso('');
      setSesion(await auth.iniciarSesion(usuario, contrasena));
    },
    async salir() {
      await auth.cerrarSesion();
      setSesion(null);
      setAviso('');
    },
    async cambiarContrasena(actual, nueva) {
      setSesion(await auth.cambiarContrasena(actual, nueva));
    },
    tienePermiso,
    permisosVerificados: verificados,
    // ¿Puede abrir esta ruta (módulo, aplicativo o registro)? { permitido, nombre, faltan }
    revisarAcceso: (ruta) => revisarAcceso(ruta, tienePermiso),
    // Abre la ventana "No tienes permiso"; sin mensaje, la arma con lo que falta para la ruta.
    avisarSinPermiso: (mensaje, ruta) =>
      avisarSinPermiso(mensaje ?? mensajeSinAcceso(revisarAcceso(ruta ?? '', tienePermiso))),
    // Tras pedir una restauración (Respaldos): muestra el aviso de mantenimiento y su resultado.
    seguirRestauracion: (idOrden) => setMantenimiento({ idOrden }),
  };

  return (
    <AuthContext.Provider value={valor}>
      {children}
      <DialogoSinPermiso aviso={conSesion && !mantenimiento ? sinPermiso : null} alCerrar={() => setSinPermiso(null)} />
      <AvisoMantenimiento estado={mantenimiento} alTerminar={terminarMantenimiento} />
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
