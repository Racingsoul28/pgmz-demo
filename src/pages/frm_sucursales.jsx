import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import { useAuth } from '../auth/ctx_auth.jsx';
import { listarSucursales } from '../api/api_sucursales.js';
import { emitir, escuchar } from '../utl_eventos.js';
import { textoUbicacion } from '../utl_sucursales.js';
import SucursalAgregar from './frm_sucursalesAgregar.jsx';

// Compara sin distinguir mayúsculas ni tildes.
const normalizar = (texto) =>
  (texto ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();

const plural = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;

// La principal primero, después las activas y por nombre (igual que el servidor).
const ordenar = (lista) =>
  [...lista].sort((a, b) => b.esPrincipal - a.esPrincipal || b.activo - a.activo || a.nombre.localeCompare(b.nombre, 'es'));

export default function Sucursales() {
  const { usuario, tienePermiso } = useAuth();
  const navegar = useNavigate();
  const puedeEditar = tienePermiso('sucursales.editar');
  const [sucursales, setSucursales] = useState(null);
  const [departamentos, setDepartamentos] = useState([]);
  const [error, setError] = useState('');
  const [aviso, setAviso] = useState('');
  const [busqueda, setBusqueda] = useState('');
  const [verInactivas, setVerInactivas] = useState(true);
  const [agregando, setAgregando] = useState(false);

  const [version, setVersion] = useState(0); // sube para forzar una recarga
  useEffect(() => {
    let vigente = true;
    listarSucursales()
      .then((d) => {
        if (!vigente) return;
        setSucursales(d.sucursales);
        setDepartamentos(d.departamentos);
      })
      .catch((e) => vigente && setError(e.message));
    return () => {
      vigente = false;
    };
  }, [version]);

  // Guardada en su pestaña de edición o en el alta. Si es la principal, otra pudo perder la marca:
  // se recarga la lista para mostrarlo.
  useEffect(
    () =>
      escuchar('sucursalGuardada', (s) => {
        setSucursales((lista) => lista && ordenar([...lista.filter((x) => x.id !== s.id), s]));
        if (s.esPrincipal) setVersion((v) => v + 1);
      }),
    [],
  );
  // Al cambiar a un usuario de sucursal o desactivarlo cambian los totales.
  useEffect(() => escuchar('usuarioGuardado', () => setVersion((v) => v + 1)), []);

  const inactivas = sucursales?.filter((s) => !s.activo).length ?? 0;
  const filtradas = useMemo(() => {
    if (!sucursales) return [];
    const termino = normalizar(busqueda.trim());
    return sucursales.filter(
      (s) =>
        (verInactivas || s.activo) &&
        (!termino ||
          [s.nombre, s.codigo, s.codigoEstablecimiento, s.municipio, s.departamento, s.telefono, s.correo].some((v) =>
            normalizar(v).includes(termino),
          )),
    );
  }, [sucursales, busqueda, verInactivas]);

  function sucursalCreada(s) {
    emitir('sucursalGuardada', s);
    setAgregando(false);
    setBusqueda('');
    setError('');
    setAviso(`Se creó la sucursal «${s.nombre}» (${s.codigo}).`);
  }

  // Cada sucursal se abre en su propia pestaña (para consultarla o editarla).
  const abrir = (s) => navegar(`/sucursales/editar/${s.id}`);

  return (
    <div className="suc_pantalla">
      <header className="suc_cabecera">
        <div>
          <h1 className="gen_tituloPagina">Sucursales</h1>
          <p className="gen_textoSecundario suc_resumen">
            {sucursales
              ? `${plural(sucursales.length - inactivas, 'sucursal activa', 'sucursales activas')}` +
                (inactivas ? ` · ${plural(inactivas, 'inactiva', 'inactivas')}` : '')
              : 'Cargando…'}
          </p>
        </div>
        <div className="suc_herramientas">
          {sucursales?.length > 1 && (
            <label className="inp_campo suc_buscar">
              <span>Buscar</span>
              <input
                type="search"
                value={busqueda}
                onChange={(e) => setBusqueda(e.target.value)}
                placeholder="Nombre, código, municipio o departamento"
                maxLength={60}
              />
            </label>
          )}
          {inactivas > 0 && (
            <label className="suc_casilla suc_verInactivas">
              <input type="checkbox" checked={verInactivas} onChange={(e) => setVerInactivas(e.target.checked)} />
              <span>Mostrar inactivas</span>
            </label>
          )}
          {puedeEditar && sucursales && (
            <button
              type="button"
              className="btn_primario"
              onClick={() => {
                setAviso('');
                setAgregando(true);
              }}
            >
              Agregar sucursal
            </button>
          )}
        </div>
      </header>

      {error && (
        <p className="inp_error" role="alert">
          {error}
        </p>
      )}
      {aviso && (
        <p className="gen_aviso" role="status">
          {aviso}
        </p>
      )}

      {sucursales &&
        (filtradas.length === 0 ? (
          <section className="lay_tarjeta">
            <p className="lay_tarjetaVacio">
              {sucursales.length === 0 ? 'No hay sucursales registradas.' : 'Ninguna sucursal coincide con la búsqueda.'}
            </p>
          </section>
        ) : (
          <ul className="suc_lista" aria-label="Lista de sucursales">
            {filtradas.map((s) => {
              const ubicacion = textoUbicacion(s);
              const esActual = s.id === usuario.sucursal.id;
              return (
                <li key={s.id} className={`lay_tarjeta suc_tarjeta${s.activo ? '' : ' suc_tarjetaInactiva'}${s.esPrincipal ? ' suc_tarjetaPrincipal' : ''}`}>
                  <div className="suc_tarjetaCabecera">
                    <div>
                      <h2 className="suc_tarjetaNombre">{s.nombre}</h2>
                      <p className="suc_codigo">{s.codigo}</p>
                    </div>
                    <div className="suc_etiquetas">
                      {s.esPrincipal && <span className="suc_etiqueta suc_etiquetaPrincipal">Principal</span>}
                      {!s.activo && <span className="suc_etiqueta">Inactiva</span>}
                      {esActual && <span className="suc_etiqueta suc_etiquetaActual">Tu sucursal</span>}
                    </div>
                  </div>

                  <dl className="suc_datos">
                    <div>
                      <dt>Establecimiento SAR</dt>
                      <dd className="suc_mono">{s.codigoEstablecimiento}</dd>
                    </div>
                    <div>
                      <dt>Ubicación</dt>
                      <dd className={ubicacion ? undefined : 'suc_sinDato'}>{ubicacion || 'Sin indicar'}</dd>
                    </div>
                    <div>
                      <dt>Contacto</dt>
                      <dd className={s.telefono || s.correo ? undefined : 'suc_sinDato'}>
                        {[s.telefono, s.correo].filter(Boolean).join(' · ') || 'Sin indicar'}
                      </dd>
                    </div>
                  </dl>

                  <div className="suc_tarjetaPie">
                    <p className="suc_totales">
                      {plural(s.usuarios, 'usuario activo', 'usuarios activos')} · {plural(s.cajas, 'caja', 'cajas')}
                    </p>
                    <button
                      type="button"
                      className="btn_secundario suc_boton"
                      onClick={() => abrir(s)}
                      aria-label={`${puedeEditar ? 'Editar' : 'Ver'} la sucursal ${s.nombre}`}
                    >
                      {puedeEditar ? 'Editar' : 'Ver detalle'}
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        ))}

      {sucursales && puedeEditar && (
        <SucursalAgregar
          abierto={agregando}
          sucursales={sucursales}
          departamentos={departamentos}
          alGuardar={sucursalCreada}
          alCerrar={() => setAgregando(false)}
        />
      )}
    </div>
  );
}
