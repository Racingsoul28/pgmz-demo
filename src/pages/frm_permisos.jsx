import { useEffect, useMemo, useState } from 'react';
import { useAuth } from '../auth/ctx_auth.jsx';
import { listarPermisos } from '../api/api_permisos.js';
import { emitir, escuchar } from '../utl_eventos.js';
import { compararGrupos, describirGrupo, nombreGrupo, textoDependencia } from '../utl_permisos.js';
import PermisoFormulario from './frm_permisosFormulario.jsx';

// Compara sin distinguir mayúsculas ni tildes.
const normalizar = (texto) =>
  (texto ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();

const plural = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;

export default function Permisos() {
  const [datos, setDatos] = useState(null); // { permisos, tipos }
  const [error, setError] = useState('');
  const [busqueda, setBusqueda] = useState('');
  const [grupo, setGrupo] = useState('');
  const [aviso, setAviso] = useState('');
  // Ventana del formulario: null = cerrada; { permiso: null } = agregar; { permiso } = editar.
  const [formulario, setFormulario] = useState(null);
  const { tienePermiso } = useAuth();
  const puedeEditar = tienePermiso('permisos.editar');

  const [version, setVersion] = useState(0); // sube para forzar una recarga

  useEffect(() => {
    let vigente = true;
    listarPermisos()
      .then((d) => vigente && setDatos(d))
      .catch((e) => vigente && setError(e.message));
    return () => {
      vigente = false;
    };
  }, [version]);

  // Un tipo creado o editado cambia las columnas y las marcas de la tabla.
  useEffect(() => escuchar('tipoUsuarioGuardado', () => setVersion((v) => v + 1)), []);

  // Grupos en orden jerárquico: Módulos, cada módulo y después sus aplicativos.
  const grupos = useMemo(() => [...new Set(datos?.permisos.map((p) => p.modulo) ?? [])].sort(compararGrupos), [datos]);
  const porId = useMemo(() => new Map(datos?.permisos.map((p) => [p.id, p]) ?? []), [datos]);

  // Permisos filtrados, agrupados: [{ grupo, permisos: [...] }]
  const filtrados = useMemo(() => {
    if (!datos) return [];
    const termino = normalizar(busqueda.trim());
    const lista = datos.permisos.filter(
      (p) =>
        (!grupo || p.modulo === grupo) &&
        (!termino || [p.nombre, p.codigo, p.descripcion, nombreGrupo(p.modulo)].some((v) => normalizar(v).includes(termino))),
    );
    return grupos
      .map((g) => ({ grupo: g, permisos: lista.filter((p) => p.modulo === g) }))
      .filter((g) => g.permisos.length > 0);
  }, [datos, grupos, busqueda, grupo]);

  // Opciones de grupo para el formulario.
  const opcionesGrupo = useMemo(() => grupos.map((g) => ({ valor: g, nombre: nombreGrupo(g) })), [grupos]);

  function abrirFormulario(permiso = null) {
    setAviso('');
    setFormulario({ permiso });
  }

  function permisoGuardado(permiso) {
    const nuevo = !formulario.permiso;
    setDatos((d) => ({
      ...d,
      permisos: nuevo ? [...d.permisos, permiso] : d.permisos.map((p) => (p.id === permiso.id ? permiso : p)),
    }));
    setFormulario(null);
    setError('');
    emitir('permisoGuardado', permiso); // las pestañas de usuarios abiertas recargan sus permisos
    setAviso(
      nuevo
        ? `Se creó el permiso «${permiso.nombre}» (${permiso.codigo}).`
        : `Se guardaron los cambios del permiso «${permiso.nombre}» (${permiso.codigo}).`,
    );
  }

  const tipos = datos?.tipos ?? [];
  const columnas = 2 + tipos.length + (puedeEditar ? 1 : 0);

  return (
    <div className="prm_pantalla">
      <header className="prm_cabecera">
        <div>
          <h1 className="gen_tituloPagina">Permisos</h1>
          <p className="gen_textoSecundario prm_resumen">
            {datos
              ? `${plural(datos.permisos.length, 'permiso', 'permisos')} en ${plural(grupos.length, 'grupo', 'grupos')}`
              : 'Cargando…'}
          </p>
        </div>
        {datos && (
          <div className="prm_herramientas">
            {datos.permisos.length > 0 && (
              <>
                <label className="inp_campo prm_grupo">
                  <span>Grupo</span>
                  <select value={grupo} onChange={(e) => setGrupo(e.target.value)}>
                    <option value="">Todos</option>
                    {grupos.map((g) => (
                      <option key={g} value={g}>
                        {nombreGrupo(g)}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="inp_campo prm_buscar">
                  <span>Buscar</span>
                  <input
                    type="search"
                    value={busqueda}
                    onChange={(e) => setBusqueda(e.target.value)}
                    placeholder="Nombre o código del permiso"
                    maxLength={60}
                  />
                </label>
              </>
            )}
            {puedeEditar && (
              <button type="button" className="btn_primario" onClick={() => abrirFormulario()}>
                Agregar permiso
              </button>
            )}
          </div>
        )}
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

      {datos && (
        <>
          <p className="gen_textoSecundario prm_ayuda">
            Cada tipo de usuario recibe los permisos marcados. A un usuario también se le pueden dar permisos
            adicionales a los de su tipo.
          </p>

          <section className="lay_tarjeta" aria-label="Lista de permisos">
            {filtrados.length === 0 ? (
              <p className="lay_tarjetaVacio">
                {datos.permisos.length === 0 ? 'No hay permisos registrados.' : 'Ningún permiso coincide con la búsqueda.'}
              </p>
            ) : (
              <div className="prm_tablaContenedor">
                <table className="tbl_datos prm_tabla">
                  <thead>
                    <tr>
                      <th scope="col">Permiso</th>
                      {tipos.map((t) => (
                        <th key={t.id} scope="col" className="prm_columnaTipo" title={t.descripcion ?? undefined}>
                          {t.nombre}
                        </th>
                      ))}
                      <th scope="col" className="prm_columnaNumero">
                        Usuarios con permiso adicional
                      </th>
                      {puedeEditar && (
                        <th scope="col">
                          <span className="gen_soloLectores">Acciones</span>
                        </th>
                      )}
                    </tr>
                  </thead>
                  {filtrados.map(({ grupo: g, permisos }) => (
                    <tbody key={g}>
                      <tr className={`prm_filaGrupo prm_filaGrupoNivel${describirGrupo(g).nivel ?? 0}`}>
                        <th scope="colgroup" colSpan={columnas}>
                          <span className="prm_tituloGrupo">
                            {nombreGrupo(g)}
                            <span className="prm_cuentaGrupo">{plural(permisos.length, 'permiso', 'permisos')}</span>
                          </span>
                          {describirGrupo(g).texto && <span className="prm_subtituloGrupo">{describirGrupo(g).texto}</span>}
                        </th>
                      </tr>
                      {permisos.map((p) => {
                        const dependencia = textoDependencia(p, porId);
                        return (
                        <tr key={p.id} className={p.activo ? undefined : 'prm_inactivo'}>
                          <th scope="row" className="prm_permiso">
                            <p className="prm_nombre">
                              {p.nombre}
                              {!p.activo && <span className="prm_etiquetaInactivo">Inactivo</span>}
                            </p>
                            <p className="prm_codigo">{p.codigo}</p>
                            {p.descripcion && <p className="prm_descripcion">{p.descripcion}</p>}
                            {dependencia && (
                              <p className={`prm_depende${dependencia.sinEfecto ? ' prm_dependeSinEfecto' : ''}`}>
                                {dependencia.texto}
                              </p>
                            )}
                          </th>
                          {tipos.map((t) => (
                            <td key={t.id} className="prm_columnaTipo">
                              {p.tipos.includes(t.id) ? (
                                <>
                                  <svg className="prm_marca" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
                                    <path d="M5 12.5l4.5 4.5L19 7.5" />
                                  </svg>
                                  <span className="gen_soloLectores">Sí</span>
                                </>
                              ) : (
                                <>
                                  <span className="prm_sinMarca" aria-hidden="true">
                                    —
                                  </span>
                                  <span className="gen_soloLectores">No</span>
                                </>
                              )}
                            </td>
                          ))}
                          <td className="prm_columnaNumero">{p.adicionales > 0 ? p.adicionales : '—'}</td>
                          {puedeEditar && (
                            <td className="prm_acciones">
                              <button
                                type="button"
                                className="btn_secundario prm_boton"
                                onClick={() => abrirFormulario(p)}
                                aria-label={`Editar el permiso ${p.nombre}`}
                              >
                                Editar
                              </button>
                            </td>
                          )}
                        </tr>
                        );
                      })}
                    </tbody>
                  ))}
                </table>
              </div>
            )}
          </section>
        </>
      )}

      {datos && puedeEditar && (
        <PermisoFormulario
          abierto={formulario !== null}
          permiso={formulario?.permiso ?? null}
          grupos={opcionesGrupo}
          permisos={datos.permisos}
          tipos={datos.tipos}
          alGuardar={permisoGuardado}
          alCerrar={() => setFormulario(null)}
        />
      )}
    </div>
  );
}
