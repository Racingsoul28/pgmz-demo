import { useEffect, useId, useState } from 'react';
import { listarPermisosUsuario, retirarPermisoUsuario } from '../api/api_usuarios.js';
import { useAuth } from '../auth/ctx_auth.jsx';
import DialogoConfirmar from '../components/cmp_dialogoConfirmar.jsx';
import { escuchar } from '../utl_eventos.js';
import { formatoFechaHora } from '../utl_formato.js';
import { agruparPermisos, nombreGrupo } from '../utl_permisos.js';
import UsuarioEditarPermisosAgregar from './frm_usuariosEditarPermisosAgregar.jsx';

// Secciones de permisos dentro de Editar usuario (frm_usuariosEditar):
//   - Heredados: los permisos activos de su tipo de usuario (como está guardado). Solo consulta.
//   - Adicionales: los asignados solo a este usuario, con motivo, quién los asignó y su vigencia.
//     Con el permiso usuarios.permisos se pueden agregar (ventana frm_usuariosEditarPermisosAgregar)
//     y retirar (con confirmación), salvo sobre uno mismo.
// Se recargan al cambiar su tipo guardado y cuando se guarda un permiso en la pantalla de Permisos.
// Jerarquía: un permiso sin el acceso a su aplicativo o a su módulo se muestra "Sin efecto"
// (el servidor manda efectivo y faltan en cada permiso).
//   usuario      → el usuario como está guardado
//   idTipoNuevo  → tipo elegido en el formulario sin guardar (para avisar que los heredados cambiarán)

const plural = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;

export default function UsuarioEditarPermisos({ usuario, idTipoNuevo }) {
  const id = useId();
  const { usuario: actual, tienePermiso } = useAuth();
  const puedeAdministrar = tienePermiso('usuarios.permisos') && actual.id !== usuario.id;
  const [agregando, setAgregando] = useState(false);
  const [aRetirar, setARetirar] = useState(null); // permiso adicional que se confirma retirar
  const [retirando, setRetirando] = useState(false);
  const [aviso, setAviso] = useState('');
  const [errorAccion, setErrorAccion] = useState(''); // error al retirar
  const [permisos, setPermisos] = useState(null); // { heredados, adicionales }
  const [error, setError] = useState('');
  const [version, setVersion] = useState(0); // sube para forzar una recarga

  const idTipo = usuario.tipo.id;
  useEffect(() => {
    let vigente = true;
    setError('');
    listarPermisosUsuario(usuario.id)
      .then((p) => vigente && setPermisos(p))
      .catch((e) => vigente && setError(e.message));
    return () => {
      vigente = false;
    };
  }, [usuario.id, idTipo, version]);

  // Los heredados cambian si se edita un permiso (pantalla Permisos) o su tipo de usuario.
  useEffect(() => {
    const recargar = () => setVersion((v) => v + 1);
    const dejar = [escuchar('permisoGuardado', recargar), escuchar('tipoUsuarioGuardado', recargar)];
    return () => dejar.forEach((fn) => fn());
  }, []);

  function permisoAgregado(actualizados, permiso) {
    setPermisos(actualizados);
    setAgregando(false);
    setErrorAccion('');
    setAviso(permiso ? `Se agregó el permiso «${permiso.nombre}».` : 'Se agregó el permiso.');
  }

  function pedirRetiro(permiso) {
    setAviso('');
    setErrorAccion('');
    setARetirar(permiso);
  }

  async function retirar() {
    const permiso = aRetirar;
    setRetirando(true);
    try {
      setPermisos(await retirarPermisoUsuario(usuario.id, permiso.id));
      setAviso(`Se retiró el permiso «${permiso.nombre}».`);
    } catch (err) {
      // Si otra persona ya lo retiró, el servidor manda la lista actual.
      if (err.detalles?.permisos) setPermisos(err.detalles.permisos);
      setErrorAccion(err.message);
    } finally {
      setRetirando(false);
      setARetirar(null);
    }
  }

  const cambiaTipo = idTipoNuevo && Number(idTipoNuevo) !== idTipo;
  const heredados = permisos?.heredados ?? [];
  const adicionales = permisos?.adicionales ?? [];
  const vigentes = adicionales.filter((p) => p.vigente && p.activo).length;
  const heredadosSinEfecto = heredados.filter((p) => p.efectivo === false).length;

  const cargando = !permisos && !error && <p className="gen_textoSecundario">Cargando…</p>;
  const fallo = error && (
    <p className="inp_error" role="alert">
      {error}
    </p>
  );

  return (
    <div className="usr_permisos">
      <section className="lay_tarjeta usr_formulario" aria-labelledby={`${id}-heredados`}>
        <div className="lay_tarjetaCabecera">
          <h2 id={`${id}-heredados`}>Permisos heredados</h2>
          <p className="gen_textoSecundario usr_permisosResumen">
            Por su tipo de usuario «{usuario.tipo.nombre}»
            {permisos && ` · ${plural(heredados.length, 'permiso', 'permisos')}`}
            {heredadosSinEfecto > 0 && ` · ${heredadosSinEfecto} sin efecto`}
          </p>
        </div>
        {cambiaTipo && (
          <p className="gen_aviso" role="status">
            Cambiaste el tipo de usuario: al guardar tendrá los permisos del nuevo tipo en lugar de estos.
          </p>
        )}
        {cargando}
        {fallo}
        {permisos &&
          (heredados.length ? (
            <ListaPermisos permisos={heredados} />
          ) : (
            <p className="gen_textoSecundario">Su tipo de usuario no tiene permisos activos.</p>
          ))}
      </section>

      <section className="lay_tarjeta usr_formulario" aria-labelledby={`${id}-adicionales`}>
        <div className="lay_tarjetaCabecera usr_permisosCabecera">
          <div>
            <h2 id={`${id}-adicionales`}>Permisos adicionales</h2>
            <p className="gen_textoSecundario usr_permisosResumen">
              Asignados solo a este usuario, además de los de su tipo
              {permisos && ` · ${plural(vigentes, 'vigente', 'vigentes')}`}
            </p>
          </div>
          {puedeAdministrar && (
            <button
              type="button"
              className="btn_primario usr_boton"
              onClick={() => {
                setAviso('');
                setErrorAccion('');
                setAgregando(true);
              }}
              disabled={!permisos}
            >
              Agregar permiso
            </button>
          )}
        </div>
        {aviso && (
          <p className="gen_aviso" role="status">
            {aviso}
          </p>
        )}
        {errorAccion && (
          <p className="inp_error" role="alert">
            {errorAccion}
          </p>
        )}
        {cargando}
        {fallo}
        {permisos &&
          (adicionales.length ? (
            <ListaPermisos
              permisos={adicionales}
              detalle={DetalleAdicional}
              accion={
                puedeAdministrar &&
                ((p) => (
                  <button
                    type="button"
                    className="btn_secundario usr_boton"
                    onClick={() => pedirRetiro(p)}
                    disabled={retirando}
                    aria-label={`Retirar el permiso ${p.nombre}`}
                  >
                    Retirar
                  </button>
                ))
              }
            />
          ) : (
            <p className="gen_textoSecundario">No tiene permisos adicionales.</p>
          ))}
      </section>

      {puedeAdministrar && permisos && (
        <UsuarioEditarPermisosAgregar
          abierto={agregando}
          usuario={usuario}
          actuales={permisos}
          alGuardar={permisoAgregado}
          alCerrar={() => setAgregando(false)}
        />
      )}

      {puedeAdministrar && (
        <DialogoConfirmar
          abierto={Boolean(aRetirar)}
          titulo={`¿Retirar «${aRetirar?.nombre ?? ''}»?`}
          textoConfirmar="Retirar permiso"
          peligroso
          ocupado={retirando}
          alConfirmar={retirar}
          alCancelar={() => setARetirar(null)}
        >
          {aRetirar && (
            <>
              <p>
                {usuario.nombre} dejará de tener este permiso de inmediato, aunque tenga una sesión abierta.
              </p>
              {aRetirar.heredado ? (
                <p>Lo seguirá teniendo por su tipo de usuario «{usuario.tipo.nombre}».</p>
              ) : (
                !aRetirar.vigente && <p>El permiso ya estaba vencido: solo se quita de la lista.</p>
              )}
              <p>Si lo necesita de nuevo, se puede volver a agregar.</p>
            </>
          )}
        </DialogoConfirmar>
      )}
    </div>
  );
}

// Permisos agrupados por módulo. "detalle" agrega información debajo de cada permiso;
// "accion" (opcional) recibe el permiso y devuelve un botón que va a la derecha.
function ListaPermisos({ permisos, detalle: Detalle, accion }) {
  return (
    <div className="usr_permisosGrupos">
      {agruparPermisos(permisos).map(({ grupo, permisos: lista }) => (
        <div key={grupo}>
          <h3 className="usr_permisosGrupo">{nombreGrupo(grupo)}</h3>
          <ul className="usr_permisosLista">
            {lista.map((p) => {
              const sinEfecto = p.efectivo === false;
              const apagado = sinEfecto || (Detalle && (!p.vigente || !p.activo));
              return (
                <li key={p.id} className={`usr_permisoFila${apagado ? ' usr_permisoApagado' : ''}`}>
                  <div className="usr_permisoTexto">
                    <p className="usr_permisoNombre" title={p.descripcion ?? undefined}>
                      {p.nombre}
                    </p>
                    <p className="usr_permisoCodigo">{p.codigo}</p>
                    {Detalle && <Detalle permiso={p} />}
                    {sinEfecto && (
                      <p className="usr_permisoMarcas">
                        <span className="usr_permisoMarca usr_sinEfecto">
                          {p.faltan?.length
                            ? `Sin efecto: falta ${p.faltan.map((n) => `«${n}»`).join(' y ')}`
                            : 'Sin efecto: su grupo no es un módulo ni un aplicativo'}
                        </span>
                      </p>
                    )}
                  </div>
                  {accion && accion(p)}
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </div>
  );
}

function DetalleAdicional({ permiso: p }) {
  const asignado = [`Asignado el ${formatoFechaHora(p.asignadoEn)}`, p.asignadoPor && `por ${p.asignadoPor}`]
    .filter(Boolean)
    .join(' ');
  const vigencia = !p.venceEn
    ? 'Sin vencimiento'
    : `${p.vigente ? 'Vence' : 'Venció'} el ${formatoFechaHora(p.venceEn)}`;
  const marcas = [
    !p.vigente && 'Vencido',
    !p.activo && 'Permiso inactivo',
    p.heredado && 'Ya lo tiene por su tipo',
  ].filter(Boolean);

  return (
    <>
      {p.motivo && <p className="usr_permisoDetalle">Motivo: {p.motivo}</p>}
      <p className="usr_permisoDetalle">
        {asignado} · {vigencia}
      </p>
      {marcas.length > 0 && (
        <p className="usr_permisoMarcas">
          {marcas.map((m) => (
            <span key={m} className="usr_permisoMarca">
              {m}
            </span>
          ))}
        </p>
      )}
    </>
  );
}
