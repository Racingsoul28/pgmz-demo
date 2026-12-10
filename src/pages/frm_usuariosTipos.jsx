import { useEffect, useId, useState } from 'react';
import { useNavigate } from 'react-router';
import { useAuth } from '../auth/ctx_auth.jsx';
import { listarTiposUsuario } from '../api/api_usuariosTipos.js';
import { emitir, escuchar } from '../utl_eventos.js';
import UsuariosTiposAgregar from './frm_usuariosTiposAgregar.jsx';

// Sección "Tipos de usuario" dentro de la pantalla Usuarios y permisos (frm_usuarios).
// Cada tipo con su descripción, cuántos usuarios lo tienen y cuántos permisos activos da.
//   - Con usuarios.permisos: Agregar tipo (ventana modal) y Editar (abre su pestaña).
//   - Sin él: Ver (abre la pestaña solo para consulta).
// Se recarga al guardar un tipo, un usuario (pudo cambiar de tipo o de estado) o un permiso.

const plural = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;

export default function UsuariosTipos() {
  const id = useId();
  const { tienePermiso } = useAuth();
  const puedeAdministrar = tienePermiso('usuarios.permisos');
  const navegar = useNavigate();
  const [tipos, setTipos] = useState(null);
  const [error, setError] = useState('');
  const [aviso, setAviso] = useState('');
  const [agregando, setAgregando] = useState(false);
  const [version, setVersion] = useState(0); // sube para forzar una recarga

  useEffect(() => {
    let vigente = true;
    listarTiposUsuario()
      .then((lista) => {
        if (!vigente) return;
        setTipos(lista);
        setError('');
      })
      .catch((e) => vigente && setError(e.message));
    return () => {
      vigente = false;
    };
  }, [version]);

  useEffect(() => {
    const recargar = () => setVersion((v) => v + 1);
    const dejar = ['tipoUsuarioGuardado', 'usuarioGuardado', 'permisoGuardado'].map((evento) => escuchar(evento, recargar));
    return () => dejar.forEach((fn) => fn());
  }, []);

  function tipoCreado(t) {
    setAgregando(false);
    setAviso(
      `Se creó el tipo «${t.nombre}» con ${plural(t.permisos.length, 'permiso', 'permisos')}. ` +
        'Usa «Editar» para ajustar sus permisos.',
    );
    emitir('tipoUsuarioGuardado', t); // recarga esta lista y las pantallas que muestran tipos
  }

  // Cada tipo se edita en su propia pestaña; si ya estaba abierta, solo se activa.
  const abrir = (t) => navegar(`/usuarios/tipos/editar/${t.id}`);

  const activos = tipos?.filter((t) => t.activo).length ?? 0;

  return (
    <section className="lay_tarjeta" aria-labelledby={`${id}-titulo`}>
      <div className="lay_tarjetaCabecera usr_permisosCabecera">
        <div>
          <h2 id={`${id}-titulo`}>Tipos de usuario</h2>
          <p>
            {tipos
              ? `${plural(tipos.length, 'tipo', 'tipos')}${tipos.length !== activos ? ` · ${activos} activos` : ''}. ` +
                'Cada usuario tiene un tipo y hereda sus permisos.'
              : 'Cargando…'}
          </p>
        </div>
        {puedeAdministrar && (
          <button
            type="button"
            className="btn_primario"
            onClick={() => {
              setAviso('');
              setAgregando(true);
            }}
            disabled={!tipos}
          >
            Agregar tipo
          </button>
        )}
      </div>

      {error && (
        <p className="inp_error" role="alert">
          {error}
        </p>
      )}
      {aviso && (
        <p className="gen_aviso usr_tiposAviso" role="status">
          {aviso}
        </p>
      )}

      {tipos &&
        (tipos.length === 0 ? (
          <p className="lay_tarjetaVacio">No hay tipos de usuario registrados.</p>
        ) : (
          <div className="usr_tablaContenedor">
            <table className="tbl_datos">
              <thead>
                <tr>
                  <th scope="col">Tipo</th>
                  <th scope="col" className="tbl_numero">
                    Usuarios
                  </th>
                  <th scope="col" className="tbl_numero">
                    Permisos
                  </th>
                  <th scope="col">Estado</th>
                  <th scope="col">
                    <span className="gen_soloLectores">Acciones</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {tipos.map((t) => (
                  <tr key={t.id}>
                    <td>
                      <p className="usr_nombre">{t.nombre}</p>
                      {t.descripcion && <p className="usr_detalle">{t.descripcion}</p>}
                    </td>
                    <td className="tbl_numero">
                      {t.usuariosActivos}
                      {t.usuarios !== t.usuariosActivos && (
                        <p className="usr_detalle">
                          +{plural(t.usuarios - t.usuariosActivos, 'inactivo', 'inactivos')}
                        </p>
                      )}
                    </td>
                    <td className="tbl_numero">{t.permisos.length}</td>
                    <td>
                      <span className={`eti_estado usr_estado ${t.activo ? 'usr_estadoActivo' : 'usr_estadoInactivo'}`}>
                        {t.activo ? 'Activo' : 'Inactivo'}
                      </span>
                    </td>
                    <td className="usr_acciones">
                      <button
                        type="button"
                        className="btn_secundario usr_boton"
                        onClick={() => abrir(t)}
                        aria-label={`${puedeAdministrar ? 'Editar' : 'Ver'} el tipo ${t.nombre}`}
                      >
                        {puedeAdministrar ? 'Editar' : 'Ver'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ))}

      {puedeAdministrar && tipos && (
        <UsuariosTiposAgregar
          abierto={agregando}
          tipos={tipos}
          alGuardar={tipoCreado}
          alCerrar={() => setAgregando(false)}
        />
      )}
    </section>
  );
}
