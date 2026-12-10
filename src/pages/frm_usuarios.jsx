import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import { useAuth } from '../auth/ctx_auth.jsx';
import { cambiarEstadoUsuario, listarUsuarios } from '../api/api_usuarios.js';
import DialogoConfirmar from '../components/cmp_dialogoConfirmar.jsx';
import UsuarioAgregar from './frm_usuariosAgregar.jsx';
import UsuariosTipos from './frm_usuariosTipos.jsx';
import { formatoFechaHora } from '../utl_formato.js';
import { emitir, escuchar } from '../utl_eventos.js';
import { estadoUsuario } from '../utl_usuarios.js';

// Compara sin distinguir mayúsculas ni tildes.
const normalizar = (texto) =>
  (texto ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();

export default function Usuarios() {
  const { usuario: actual, tienePermiso } = useAuth();
  const [usuarios, setUsuarios] = useState(null);
  const [error, setError] = useState('');
  const [aviso, setAviso] = useState('');
  const [busqueda, setBusqueda] = useState('');
  const [porDesactivar, setPorDesactivar] = useState(null); // usuario en el diálogo de confirmación
  const [guardando, setGuardando] = useState(null); // id del usuario que se está guardando
  const [agregando, setAgregando] = useState(false); // ventana de Agregar usuario abierta
  const puedeEditar = tienePermiso('usuarios.editar');
  const navegar = useNavigate();

  const [version, setVersion] = useState(0); // sube para forzar una recarga

  useEffect(() => {
    let vigente = true;
    listarUsuarios()
      .then((lista) => vigente && setUsuarios(lista))
      .catch((e) => vigente && setError(e.message));
    return () => {
      vigente = false;
    };
  }, [version]);

  // Si se renombra un tipo, la columna Tipo debe mostrar el nombre nuevo.
  useEffect(() => escuchar('tipoUsuarioGuardado', () => setVersion((v) => v + 1)), []);

  // Usuarios guardados en otras pestañas (edición) o en el formulario de alta.
  useEffect(
    () =>
      escuchar('usuarioGuardado', (u) =>
        setUsuarios((lista) => {
          if (!lista) return lista;
          const otros = lista.filter((x) => x.id !== u.id);
          return [...otros, u].sort((a, b) => b.activo - a.activo || a.nombre.localeCompare(b.nombre, 'es'));
        }),
      ),
    [],
  );

  const filtrados = useMemo(() => {
    const termino = normalizar(busqueda.trim());
    if (!usuarios || !termino) return usuarios ?? [];
    return usuarios.filter((u) =>
      [u.nombre, u.usuario, u.correo, u.tipo.nombre, u.sucursal.nombre].some((v) => normalizar(v).includes(termino)),
    );
  }, [usuarios, busqueda]);

  function mostrarAviso(texto) {
    setError('');
    setAviso(texto);
  }

  function agregar() {
    setAviso('');
    setAgregando(true);
  }

  function usuarioCreado(u) {
    emitir('usuarioGuardado', u); // agrega a la lista (ver arriba)
    setAgregando(false);
    setBusqueda('');
    mostrarAviso(`Se creó el usuario «${u.usuario}» para ${u.nombre}. Deberá cambiar la contraseña en su primer ingreso.`);
  }

  // Cada usuario se edita en su propia pestaña; si ya estaba abierta, solo se activa.
  const editar = (u) => navegar(`/usuarios/editar/${u.id}`);

  async function guardarEstado(u, activo) {
    setGuardando(u.id);
    setError('');
    setAviso('');
    try {
      const actualizado = await cambiarEstadoUsuario(u.id, activo);
      emitir('usuarioGuardado', actualizado); // actualiza la lista y las pestañas de edición abiertas
      setAviso(
        activo
          ? `${actualizado.nombre} quedó activo y ya puede iniciar sesión.`
          : `${actualizado.nombre} quedó inactivo. Se cerraron sus sesiones abiertas.`,
      );
    } catch (e) {
      setError(e.message);
    } finally {
      setGuardando(null);
      setPorDesactivar(null);
    }
  }

  return (
    <div className="usr_pantalla">
      <header className="usr_cabecera">
        <div>
          <h1 className="gen_tituloPagina">Usuarios y permisos</h1>
          <p className="gen_textoSecundario usr_resumen">
            {usuarios
              ? usuarios.length === 1
                ? '1 usuario registrado'
                : `${usuarios.length} usuarios registrados`
              : 'Cargando…'}
          </p>
        </div>
        <div className="usr_herramientas">
          {usuarios?.length > 0 && (
            <label className="inp_campo usr_buscar">
              <span>Buscar</span>
              <input
                type="search"
                value={busqueda}
                onChange={(e) => setBusqueda(e.target.value)}
                placeholder="Nombre, usuario, tipo o sucursal"
                maxLength={60}
              />
            </label>
          )}
          {puedeEditar && (
            <button type="button" className="btn_primario" onClick={agregar}>
              Agregar usuario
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

      {usuarios && (
        <section className="lay_tarjeta" aria-label="Lista de usuarios">
          {filtrados.length === 0 ? (
            <p className="lay_tarjetaVacio">
              {usuarios.length === 0 ? 'No hay usuarios registrados.' : 'Ningún usuario coincide con la búsqueda.'}
            </p>
          ) : (
            <div className="usr_tablaContenedor">
              <table className="tbl_datos">
                <thead>
                  <tr>
                    <th scope="col">Nombre</th>
                    <th scope="col" className="tbl_ocultarMovil">
                      Tipo
                    </th>
                    <th scope="col" className="tbl_ocultarMovil">
                      Sucursal
                    </th>
                    <th scope="col">Estado</th>
                    <th scope="col" className="tbl_ocultarMovil">
                      Último acceso
                    </th>
                    {puedeEditar && (
                      <th scope="col">
                        <span className="gen_soloLectores">Acciones</span>
                      </th>
                    )}
                  </tr>
                </thead>
                <tbody>
                  {filtrados.map((u) => {
                    const estado = estadoUsuario(u);
                    const esActual = u.id === actual.id;
                    return (
                      <tr key={u.id}>
                        <td>
                          <p className="usr_nombre">
                            {u.nombre}
                            {esActual && <span className="usr_tu"> (tú)</span>}
                          </p>
                          <p className="usr_detalle">
                            {u.usuario}
                            {u.correo && ` · ${u.correo}`}
                          </p>
                          <p className="usr_detalle usr_soloMovil">{u.tipo.nombre}</p>
                        </td>
                        <td className="tbl_ocultarMovil">{u.tipo.nombre}</td>
                        <td className="tbl_ocultarMovil">{u.sucursal.nombre}</td>
                        <td>
                          <span className={`eti_estado usr_estado ${estado.clase}`}>{estado.texto}</span>
                        </td>
                        <td className="tbl_ocultarMovil">
                          {u.ultimoAcceso ? formatoFechaHora(u.ultimoAcceso) : 'Nunca'}
                        </td>
                        {puedeEditar && (
                          <td className="usr_acciones">
                            <div className="usr_botones">
                              <button
                                type="button"
                                className="btn_secundario usr_boton"
                                onClick={() => editar(u)}
                                aria-label={`Editar a ${u.nombre}`}
                              >
                                Editar
                              </button>
                              {/* Nadie puede desactivarse a sí mismo (el servidor también lo impide). */}
                              {!esActual && (
                                <button
                                  type="button"
                                  className="btn_secundario usr_boton"
                                  disabled={guardando === u.id}
                                  onClick={() => (u.activo ? setPorDesactivar(u) : guardarEstado(u, true))}
                                  aria-label={`${u.activo ? 'Desactivar' : 'Activar'} a ${u.nombre}`}
                                >
                                  {u.activo ? 'Desactivar' : 'Activar'}
                                </button>
                              )}
                            </div>
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      <UsuariosTipos />

      {usuarios && puedeEditar && (
        <UsuarioAgregar
          abierto={agregando}
          usuarios={usuarios}
          alGuardar={usuarioCreado}
          alCerrar={() => setAgregando(false)}
        />
      )}

      <DialogoConfirmar
        abierto={porDesactivar !== null}
        titulo={`¿Desactivar a ${porDesactivar?.nombre ?? ''}?`}
        textoConfirmar="Desactivar"
        peligroso
        ocupado={guardando !== null}
        alConfirmar={() => guardarEstado(porDesactivar, false)}
        alCancelar={() => setPorDesactivar(null)}
      >
        <p>No podrá iniciar sesión y se cerrarán sus sesiones abiertas.</p>
        <p>Su historial y sus permisos se conservan; puedes activarlo de nuevo cuando quieras.</p>
      </DialogoConfirmar>
    </div>
  );
}
