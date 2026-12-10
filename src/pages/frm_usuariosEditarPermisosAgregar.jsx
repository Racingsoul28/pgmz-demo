import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { listarPermisos } from '../api/api_permisos.js';
import { agregarPermisoUsuario } from '../api/api_usuarios.js';
import { agruparPermisos, cadenaPadres, nombreGrupo } from '../utl_permisos.js';

// Ventana modal para asignar un permiso adicional a un usuario (desde frm_usuariosEditarPermisos).
//   abierto    → muestra u oculta la ventana
//   usuario    → el usuario al que se le asigna
//   actuales   → { heredados, adicionales } que ya tiene: esos permisos no se ofrecen
//   alGuardar  → recibe (permisos actualizados del usuario, permiso asignado)
//   alCerrar   → se cierra sin guardar (Cancelar, Escape)
//
// El servidor vuelve a validar: permiso activo, que no lo tenga ya y que la fecha sea futura.

const CAMPOS = ['idPermiso', 'motivo', 'venceEn'];
const VACIO = { idPermiso: '', motivo: '', venceEn: '' };
const MAX_MOTIVO = 200;

// Fecha local de hoy como AAAA-MM-DD (lo que usa <input type="date">).
function hoy() {
  const f = new Date();
  return `${f.getFullYear()}-${String(f.getMonth() + 1).padStart(2, '0')}-${String(f.getDate()).padStart(2, '0')}`;
}

function validar(datos) {
  const errores = {};
  if (!datos.idPermiso) errores.idPermiso = 'Selecciona el permiso.';
  const motivo = datos.motivo.trim();
  if (!motivo) errores.motivo = 'Indica el motivo por el que se le da este permiso.';
  else if (motivo.length > MAX_MOTIVO) errores.motivo = `El motivo no puede pasar de ${MAX_MOTIVO} caracteres.`;
  if (datos.venceEn && datos.venceEn < hoy()) errores.venceEn = 'La fecha de vencimiento no puede ser pasada.';
  return errores;
}

export default function UsuarioEditarPermisosAgregar({ abierto, usuario, actuales, alGuardar, alCerrar }) {
  const ref = useRef(null);
  const id = useId();
  const [catalogo, setCatalogo] = useState(null); // permisos activos del sistema
  const [errorCatalogo, setErrorCatalogo] = useState('');
  const [datos, setDatos] = useState(VACIO);
  const [errores, setErrores] = useState({});
  const [mensaje, setMensaje] = useState('');
  const [guardando, setGuardando] = useState(false);

  // Al abrir: formulario vacío. El catálogo se vuelve a cargar cada vez (pudo cambiar en Permisos).
  useEffect(() => {
    const dialogo = ref.current;
    if (abierto && !dialogo.open) {
      setDatos(VACIO);
      setErrores({});
      setMensaje('');
      dialogo.showModal();
    }
    if (!abierto && dialogo.open) dialogo.close();
  }, [abierto]);

  useEffect(() => {
    if (!abierto) return undefined;
    let vigente = true;
    setErrorCatalogo('');
    listarPermisos()
      .then(({ permisos }) => vigente && setCatalogo(permisos.filter((p) => p.activo)))
      .catch((e) => vigente && setErrorCatalogo(e.message));
    return () => {
      vigente = false;
    };
  }, [abierto]);

  // Se ofrecen los permisos que no tiene: ni por su tipo ni como adicional vigente.
  const disponibles = useMemo(() => {
    if (!catalogo) return [];
    const tiene = new Set([
      ...actuales.heredados.map((p) => p.id),
      ...actuales.adicionales.filter((p) => p.vigente).map((p) => p.id),
    ]);
    return catalogo.filter((p) => !tiene.has(p.id));
  }, [catalogo, actuales]);

  const elegido = disponibles.find((p) => String(p.id) === datos.idPermiso);

  // Accesos de arriba (aplicativo y módulo) que el usuario no tiene: sin ellos el permiso no tendría efecto.
  const faltanAccesos = useMemo(() => {
    if (!elegido || !catalogo) return [];
    const tiene = new Set([
      ...actuales.heredados.map((p) => p.id),
      ...actuales.adicionales.filter((p) => p.vigente && p.activo).map((p) => p.id),
    ]);
    const porId = new Map(catalogo.map((p) => [p.id, p]));
    return cadenaPadres(elegido, porId).filter((padre) => padre.falta || !tiene.has(padre.id));
  }, [elegido, catalogo, actuales]);
  const vencido = actuales.adicionales.find((p) => String(p.id) === datos.idPermiso && !p.vigente);

  function cambiar(campo, valor) {
    setDatos((d) => ({ ...d, [campo]: valor }));
    setErrores(({ [campo]: _quitado, ...resto }) => resto);
  }

  function mostrarErrores(campos, texto) {
    setErrores(campos);
    setMensaje(texto);
    const primero = CAMPOS.find((c) => campos[c]);
    if (primero) requestAnimationFrame(() => ref.current.querySelector(`[name="${primero}"]`)?.focus());
  }

  async function guardar(e) {
    e.preventDefault();
    const locales = validar(datos);
    if (Object.keys(locales).length) {
      mostrarErrores(locales, 'Revisa los campos marcados.');
      return;
    }
    setGuardando(true);
    setMensaje('');
    try {
      const permisos = await agregarPermisoUsuario(usuario.id, {
        idPermiso: Number(datos.idPermiso),
        motivo: datos.motivo.trim(),
        // Vence al terminar el día elegido (hora local).
        venceEn: datos.venceEn ? new Date(`${datos.venceEn}T23:59:59`).toISOString() : null,
      });
      alGuardar(permisos, elegido);
    } catch (err) {
      const campos = err.detalles?.campos ?? (err.campo ? { [err.campo]: err.message } : {});
      mostrarErrores(campos, err.message);
    } finally {
      setGuardando(false);
    }
  }

  const marca = (campo) =>
    errores[campo] ? { 'aria-invalid': 'true', 'aria-describedby': `${id}-${campo}-error` } : {};
  const mensajeCampo = (campo) =>
    errores[campo] ? (
      <span id={`${id}-${campo}-error`} className="inp_errorCampo">
        {errores[campo]}
      </span>
    ) : null;
  const propsCampo = (campo) => ({ name: campo, value: datos[campo], disabled: guardando, ...marca(campo) });

  const obligatorio = <span className="inp_requerido">*</span>;
  const cargando = !catalogo && !errorCatalogo;
  const sinOpciones = catalogo && disponibles.length === 0;

  return (
    <dialog
      ref={ref}
      className="dlg_dialogo dlg_formulario"
      aria-labelledby={`${id}-titulo`}
      onCancel={(e) => {
        e.preventDefault();
        if (!guardando) alCerrar();
      }}
    >
      <form onSubmit={guardar} noValidate>
        <h2 id={`${id}-titulo`} className="dlg_titulo">
          Agregar permiso adicional
        </h2>

        <div className="dlg_cuerpo usr_formulario">
          <p className="gen_textoSecundario">
            Para <strong>{usuario.nombre}</strong> ({usuario.usuario}), además de los permisos de su tipo «
            {usuario.tipo.nombre}».
          </p>

          {(mensaje || errorCatalogo) && (
            <p className="inp_error" role="alert">
              {mensaje || `No se pudieron cargar los permisos: ${errorCatalogo}`}
            </p>
          )}
          {sinOpciones && (
            <p className="gen_aviso" role="status">
              Ya tiene todos los permisos activos del sistema.
            </p>
          )}

          <label className="inp_campo">
            <span>Permiso {obligatorio}</span>
            <select
              {...propsCampo('idPermiso')}
              disabled={guardando || !catalogo || sinOpciones}
              onChange={(e) => cambiar('idPermiso', e.target.value)}
            >
              <option value="">{cargando ? 'Cargando…' : 'Selecciona…'}</option>
              {agruparPermisos(disponibles).map(({ grupo, permisos }) => (
                <optgroup key={grupo} label={nombreGrupo(grupo)}>
                  {permisos.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.nombre}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
            {mensajeCampo('idPermiso') ??
              (elegido && (
                <span className="inp_ayuda">
                  <span className="usr_permisoCodigo">{elegido.codigo}</span>
                  {elegido.descripcion && ` · ${elegido.descripcion}`}
                  {vencido && ' · Lo tuvo antes y venció: se le asigna de nuevo.'}
                </span>
              ))}
          </label>
          {faltanAccesos.length > 0 && (
            <p className="gen_aviso" role="status">
              Para que este permiso tenga efecto, {usuario.nombre} también necesita{' '}
              {faltanAccesos.map((f) => (f.falta ? 'un permiso que está inactivo' : `«${f.nombre}»`)).join(' y ')}.
              Puedes agregarlo como otro permiso adicional o asignarlo a su tipo de usuario.
            </p>
          )}

          <label className="inp_campo">
            <span>Motivo {obligatorio}</span>
            <textarea
              {...propsCampo('motivo')}
              onChange={(e) => cambiar('motivo', e.target.value)}
              maxLength={MAX_MOTIVO}
              rows={3}
              placeholder="Cubre la caja los fines de semana"
            />
            {mensajeCampo('motivo') ?? (
              <span className="inp_ayuda">
                Queda como respaldo de por qué se le dio. {datos.motivo.trim().length}/{MAX_MOTIVO}
              </span>
            )}
          </label>

          <label className="inp_campo">
            <span>
              Vence el <span className="usr_opcional">(opcional)</span>
            </span>
            <input {...propsCampo('venceEn')} type="date" min={hoy()} onChange={(e) => cambiar('venceEn', e.target.value)} />
            {mensajeCampo('venceEn') ?? (
              <span className="inp_ayuda">
                Vale hasta el final de ese día. Déjalo vacío para que no venza.
              </span>
            )}
          </label>

          <p className="inp_ayuda">
            Se aplica de inmediato, aunque tenga una sesión abierta. {obligatorio} Campo obligatorio
          </p>
        </div>

        <div className="dlg_acciones">
          <button type="button" className="btn_secundario" onClick={alCerrar} disabled={guardando}>
            Cancelar
          </button>
          <button type="submit" className="btn_primario" disabled={guardando || !catalogo || sinOpciones}>
            {guardando ? 'Guardando…' : 'Agregar permiso'}
          </button>
        </div>
      </form>
    </dialog>
  );
}
