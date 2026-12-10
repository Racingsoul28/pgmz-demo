import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router';
import { useAuth } from '../auth/ctx_auth.jsx';
import { pantallaDeRuta } from '../app_pantallas.jsx';
import DialogoConfirmar from './cmp_dialogoConfirmar.jsx';
import SinAcceso from '../pages/frm_sinAcceso.jsx';

// Cada módulo o aplicativo que se abre queda en una pestaña. Las pestañas abiertas siguen
// montadas (solo se ocultan), así que cambiar de pestaña no borra lo que se estaba haciendo.
// La URL indica la pestaña activa; la lista de pestañas se guarda en sessionStorage.
// La ruta puede tener varios segmentos (usuarios/editar/5): cada una es una pestaña distinta,
// así se pueden tener abiertos varios registros a la vez para compararlos.

const INICIO = ''; // ruta de Inicio: pestaña fija, no se cierra
const clave = (idUsuario) => `pgmz.pestanas.${idUsuario}`;
const rutaDe = (pathname) => pathname.replace(/^\/+|\/+$/g, '');

// Lo que una pantalla puede pedirle a su pestaña (usePestana()):
//   ponerTitulo(texto)           → cambia el texto de la pestaña (p. ej. el nombre del usuario)
//   ponerCambiosPendientes(bool) → marca la pestaña y pide confirmar antes de cerrarla
//   cerrar()                     → cierra la pestaña (con la misma confirmación)
const PestanaContexto = createContext(null);
export const usePestana = () => useContext(PestanaContexto);

function Panel({ ruta, activa, acciones, children }) {
  const valor = useMemo(
    () => ({
      ruta,
      ponerTitulo: (titulo) => acciones.ponerTitulo(ruta, titulo),
      ponerCambiosPendientes: (hay) => acciones.ponerPendiente(ruta, hay),
      cerrar: () => acciones.cerrar(ruta),
    }),
    [ruta, acciones],
  );
  return (
    <div className="pst_panel" hidden={!activa}>
      <PestanaContexto.Provider value={valor}>{children}</PestanaContexto.Provider>
    </div>
  );
}

function leerPestanas(idUsuario) {
  try {
    const lista = JSON.parse(sessionStorage.getItem(clave(idUsuario)));
    return Array.isArray(lista) ? lista.filter((r) => r !== INICIO && pantallaDeRuta(r)) : [];
  } catch {
    return [];
  }
}

// Al cerrar sesión se olvidan las pestañas abiertas.
export function borrarPestanas(idUsuario) {
  sessionStorage.removeItem(clave(idUsuario));
}

export default function Pestanas() {
  const { usuario, revisarAcceso } = useAuth();
  const ubicacion = useLocation();
  const navegar = useNavigate();
  const rutaUrl = rutaDe(ubicacion.pathname);
  const urlValida = Boolean(pantallaDeRuta(rutaUrl));

  // La pestaña activa vive en este estado (no se lee directo de la URL): así, al cerrar la
  // activa, el cambio es inmediato aunque React Router aplique la navegación un instante después.
  // montadas: pestañas que ya se vieron; se montan la primera vez que se abren (al recargar no
  // se cargan todas a la vez) y después solo se ocultan.
  const [estado, setEstado] = useState(() => {
    const activa = urlValida ? rutaUrl : INICIO;
    const guardadas = leerPestanas(usuario.id);
    const pestanas = activa === INICIO || guardadas.includes(activa) ? guardadas : [...guardadas, activa];
    return { pestanas, activa, montadas: new Set([activa]) };
  });
  const { pestanas, activa, montadas } = estado;
  const abiertas = [INICIO, ...pestanas];

  // Cuando cambia la URL (menú, recuadro de un módulo, clic en una pestaña): esa pestaña pasa a
  // ser la activa y, si no estaba abierta, se agrega al final.
  useEffect(() => {
    if (!urlValida) return;
    setEstado((e) =>
      e.activa === rutaUrl
        ? e
        : {
            pestanas: rutaUrl === INICIO || e.pestanas.includes(rutaUrl) ? e.pestanas : [...e.pestanas, rutaUrl],
            activa: rutaUrl,
            montadas: e.montadas.has(rutaUrl) ? e.montadas : new Set(e.montadas).add(rutaUrl),
          },
    );
  }, [rutaUrl, urlValida]);

  useEffect(() => {
    sessionStorage.setItem(clave(usuario.id), JSON.stringify(pestanas));
  }, [pestanas, usuario.id]);

  // Cada pestaña recuerda hasta dónde se había desplazado la página.
  const desplazamientos = useRef({});
  const activaRef = useRef(activa);
  const listaRef = useRef(null);
  useEffect(() => {
    const guardar = () => {
      desplazamientos.current[activaRef.current] = window.scrollY;
    };
    window.addEventListener('scroll', guardar, { passive: true });
    return () => window.removeEventListener('scroll', guardar);
  }, []);
  useLayoutEffect(() => {
    if (activaRef.current !== activa) {
      activaRef.current = activa;
      window.scrollTo(0, desplazamientos.current[activa] ?? 0);
    }
    // Con muchas pestañas la barra se desplaza: que la activa quede a la vista.
    const lista = listaRef.current;
    const pestana = lista?.querySelector('.pst_pestanaActiva');
    if (pestana) {
      const { left, right } = pestana.getBoundingClientRect();
      const caja = lista.getBoundingClientRect();
      if (left < caja.left) lista.scrollLeft -= caja.left - left + 16;
      else if (right > caja.right) lista.scrollLeft += right - caja.right + 16;
    }
  }, [activa]);

  // Títulos que pusieron las pantallas y pestañas con cambios sin guardar.
  const [titulos, setTitulos] = useState({});
  const [pendientes, setPendientes] = useState(() => new Set());
  const [porCerrar, setPorCerrar] = useState(null); // ruta que espera confirmación para cerrarse

  // Con cambios sin guardar, el navegador pregunta antes de recargar o cerrar la página.
  useEffect(() => {
    if (pendientes.size === 0) return undefined;
    const avisar = (e) => e.preventDefault();
    window.addEventListener('beforeunload', avisar);
    return () => window.removeEventListener('beforeunload', avisar);
  }, [pendientes]);

  function cerrar(ruta) {
    if (pendientes.has(ruta)) setPorCerrar(ruta);
    else cerrarYa(ruta);
  }

  // Las pantallas reciben un objeto estable; cada llamada usa el estado más reciente.
  const ultimo = useRef(null);
  ultimo.current = { cerrar };
  const acciones = useMemo(
    () => ({
      cerrar: (ruta) => ultimo.current.cerrar(ruta),
      ponerTitulo: (ruta, titulo) => setTitulos((t) => (t[ruta] === titulo ? t : { ...t, [ruta]: titulo })),
      ponerPendiente: (ruta, hay) =>
        setPendientes((p) => {
          if (p.has(ruta) === hay) return p;
          const n = new Set(p);
          if (hay) n.add(ruta);
          else n.delete(ruta);
          return n;
        }),
    }),
    [],
  );
  const tituloDe = useCallback((ruta) => titulos[ruta] ?? pantallaDeRuta(ruta).titulo, [titulos]);

  // Al cerrar la pestaña activa se pasa a la de la derecha (o a la de la izquierda si era la última).
  function cerrarYa(ruta) {
    const indice = abiertas.indexOf(ruta);
    const restantes = abiertas.filter((r) => r !== ruta);
    const siguiente = ruta === activa ? (restantes[indice] ?? restantes[indice - 1] ?? INICIO) : activa;
    setEstado((e) => {
      const montadas = new Set(e.montadas);
      montadas.delete(ruta);
      montadas.add(siguiente);
      return { pestanas: e.pestanas.filter((r) => r !== ruta), activa: siguiente, montadas };
    });
    setTitulos(({ [ruta]: _quitado, ...resto }) => resto);
    acciones.ponerPendiente(ruta, false);
    delete desplazamientos.current[ruta];
    if (ruta === activa) navegar(`/${siguiente}`);
  }

  // Dirección que no corresponde a ninguna pantalla: a Inicio.
  if (!urlValida) return <Navigate to="/" replace />;

  return (
    <>
      <nav className="pst_barra" aria-label="Pestañas abiertas">
        <ul className="pst_lista" ref={listaRef}>
          {abiertas.map((ruta) => {
            const titulo = tituloDe(ruta);
            const esActiva = ruta === activa;
            const pendiente = pendientes.has(ruta);
            return (
              <li key={ruta} className={`pst_pestana ${esActiva ? 'pst_pestanaActiva' : ''}`}>
                <Link
                  to={`/${ruta}`}
                  className="pst_enlace"
                  aria-current={esActiva ? 'page' : undefined}
                  // Clic con la rueda del mouse: cierra la pestaña, como en el navegador.
                  onMouseDown={(e) => e.button === 1 && e.preventDefault()}
                  onAuxClick={(e) => {
                    if (e.button === 1 && ruta !== INICIO) {
                      e.preventDefault();
                      cerrar(ruta);
                    }
                  }}
                >
                  {titulo}
                  {pendiente && (
                    <span className="pst_pendiente" title="Cambios sin guardar">
                      <span className="gen_soloLectores"> (cambios sin guardar)</span>
                    </span>
                  )}
                </Link>
                {ruta !== INICIO && (
                  <button type="button" className="pst_cerrar" aria-label={`Cerrar ${titulo}`} onClick={() => cerrar(ruta)}>
                    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
                      <path d="M6 6l12 12M18 6L6 18" />
                    </svg>
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      </nav>

      {abiertas.map((ruta) => {
        if (!montadas.has(ruta)) return null;
        const { modulo, elemento } = pantallaDeRuta(ruta);
        const titulo = tituloDe(ruta);
        // Sin acceso (URL escrita a mano, pestaña restaurada o permiso retirado): la pantalla no se
        // monta, así no pide datos al servidor ni queda nada en la página que se pueda reactivar.
        const acceso = revisarAcceso(ruta);
        return (
          <Panel key={ruta} ruta={ruta} activa={ruta === activa} acciones={acciones}>
            {ruta !== INICIO && (
              <div className="pst_herramientas">
                {modulo && revisarAcceso(modulo.ruta).permitido && (
                  <Link to={`/${modulo.ruta}`} className="lay_volver">
                    {modulo.nombre}
                  </Link>
                )}
                <button
                  type="button"
                  className="btn_secundario pst_cerrarPanel"
                  onClick={() => cerrar(ruta)}
                  aria-label={`Cerrar ${titulo}`}
                >
                  Cerrar
                </button>
              </div>
            )}
            {acceso.permitido ? elemento : <SinAcceso acceso={acceso} />}
          </Panel>
        );
      })}

      <DialogoConfirmar
        abierto={porCerrar !== null}
        titulo={`¿Cerrar «${porCerrar !== null ? tituloDe(porCerrar) : ''}» sin guardar?`}
        textoConfirmar="Cerrar sin guardar"
        peligroso
        alConfirmar={() => {
          const ruta = porCerrar;
          setPorCerrar(null);
          cerrarYa(ruta);
        }}
        alCancelar={() => setPorCerrar(null)}
      >
        <p>Hay cambios que todavía no se guardaron y se perderán.</p>
      </DialogoConfirmar>
    </>
  );
}
