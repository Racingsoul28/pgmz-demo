import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useAuth } from '../auth/ctx_auth.jsx';
import { editarSucursal, listarSucursales, obtenerSucursal } from '../api/api_sucursales.js';
import DialogoConfirmar from '../components/cmp_dialogoConfirmar.jsx';
import EnlaceAcceso from '../components/cmp_enlaceAcceso.jsx';
import { usePestana } from '../components/cmp_pestanas.jsx';
import { formatoFechaHora } from '../utl_formato.js';
import { emitir, escuchar } from '../utl_eventos.js';
import {
  CAMPOS_SUCURSAL,
  aEnviar,
  datosDe,
  validarCampoSucursal,
  validarSucursal,
} from '../utl_sucursales.js';
import SucursalCajas from './frm_sucursalesEditarCajas.jsx';
import SucursalCampos from './frm_sucursalesCampos.jsx';

const plural = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;

// Campos con cambios entre los datos en pantalla y los guardados.
function camposCambiados(datos, sucursal) {
  const ahora = aEnviar(datos);
  const antes = datosDe(sucursal);
  return Object.keys(antes).filter((k) => ahora[k] !== antes[k]);
}

// Pantalla de una sucursal, en su propia pestaña. Con sucursales.editar se puede modificar;
// sin él se muestra solo para consulta.
export default function SucursalEditar({ idSucursal }) {
  const { usuario: actual, tienePermiso } = useAuth();
  const pestana = usePestana();
  const id = useId();
  const formRef = useRef(null);
  const puedeEditar = tienePermiso('sucursales.editar');

  const [sucursal, setSucursal] = useState(null); // como está guardada (con listaUsuarios y listaCajas)
  const [departamentos, setDepartamentos] = useState([]);
  const [lista, setLista] = useState([]); // todas las sucursales: repetidos y nombre de la principal
  const [errorCarga, setErrorCarga] = useState('');
  const [datos, setDatos] = useState(null);
  const [errores, setErrores] = useState({});
  const [mensaje, setMensaje] = useState('');
  const [aviso, setAviso] = useState('');
  const [conflicto, setConflicto] = useState(null); // datos actuales cuando otro la modificó
  const [cambioExterno, setCambioExterno] = useState(false); // se guardó en otra pantalla con cambios aquí
  const [confirmar, setConfirmar] = useState(false);
  const [guardando, setGuardando] = useState(false);

  function cargarDatos(s) {
    setSucursal(s);
    setDatos(datosDe(s));
    setErrores({});
    setConflicto(null);
    setCambioExterno(false);
  }

  useEffect(() => {
    let vigente = true;
    Promise.all([obtenerSucursal(idSucursal), listarSucursales()])
      .then(([d, l]) => {
        if (!vigente) return;
        cargarDatos(d.sucursal);
        setDepartamentos(d.departamentos);
        setLista(l.sucursales);
      })
      .catch((e) => vigente && setErrorCarga(e.message));
    return () => {
      vigente = false;
    };
  }, [idSucursal]);

  const cambiados = useMemo(() => (sucursal && datos ? camposCambiados(datos, sucursal) : []), [datos, sucursal]);
  const hayCambios = cambiados.length > 0;

  useEffect(() => {
    if (sucursal) pestana?.ponerTitulo(sucursal.nombre);
  }, [sucursal, pestana]);
  useEffect(() => {
    pestana?.ponerCambiosPendientes(hayCambios);
  }, [hayCambios, pestana]);

  // Sucursales guardadas en otras pantallas: esta misma, o una que pasó a ser la principal
  // (entonces esta pudo perder la marca).
  const hayCambiosRef = useRef(hayCambios);
  hayCambiosRef.current = hayCambios;
  const esPrincipalRef = useRef(false);
  esPrincipalRef.current = Boolean(sucursal?.esPrincipal);
  useEffect(
    () =>
      escuchar('sucursalGuardada', (s) => {
        setLista((l) => [...l.filter((x) => x.id !== s.id), s].map((x) => (s.esPrincipal && x.id !== s.id ? { ...x, esPrincipal: false } : x)));
        const afectada = s.id === idSucursal || (s.esPrincipal && esPrincipalRef.current);
        if (!afectada) return;
        if (hayCambiosRef.current) setCambioExterno(true);
        else if (s.id === idSucursal) cargarDatos(s);
        else obtenerSucursal(idSucursal).then((d) => cargarDatos(d.sucursal)).catch(() => setCambioExterno(true));
      }),
    [idSucursal],
  );

  if (errorCarga && !sucursal) {
    return (
      <div className="suc_pantalla">
        <h1 className="gen_tituloPagina">Sucursal #{idSucursal}</h1>
        <p className="inp_error" role="alert">
          {errorCarga}
        </p>
      </div>
    );
  }
  if (!sucursal || !datos) return <p className="gen_textoSecundario">Cargando…</p>;

  const soloLectura = !puedeEditar;
  const principalActual = lista.find((s) => s.esPrincipal && s.id !== sucursal.id);
  const esSesionActual = actual.sucursal.id === sucursal.id;

  // Por qué no se puede desactivar (el servidor revisa lo mismo); '' si se puede.
  const bloqueoDesactivar = !sucursal.activo
    ? ''
    : datos.esPrincipal
      ? 'Es la sucursal principal.'
      : sucursal.usuarios > 0
        ? `Tiene ${plural(sucursal.usuarios, 'usuario activo asignado', 'usuarios activos asignados')}: cámbialos de sucursal o desactívalos antes.`
        : esSesionActual
          ? 'Es la sucursal de tu sesión actual.'
          : '';
  const textoBloqueo =
    bloqueoDesactivar && `No se puede desactivar: ${bloqueoDesactivar.charAt(0).toLowerCase()}${bloqueoDesactivar.slice(1)}`;

  // Consecuencias que se confirman antes de guardar.
  const consecuencias = [];
  if (datos.esPrincipal && !sucursal.esPrincipal) {
    consecuencias.push(
      principalActual
        ? `«${sucursal.nombre}» pasa a ser la sucursal principal y «${principalActual.nombre}» deja de serlo.`
        : `«${sucursal.nombre}» pasa a ser la sucursal principal.`,
    );
  }
  if (!datos.activo && sucursal.activo) {
    consecuencias.push('La sucursal queda inactiva: nadie podrá iniciar sesión en ella y se cierran las sesiones abiertas en ella.');
  }
  const establecimiento = aEnviar(datos).codigoEstablecimiento;
  if (establecimiento !== sucursal.codigoEstablecimiento) {
    consecuencias.push(
      `Las facturas nuevas usarán el establecimiento ${establecimiento} en lugar de ${sucursal.codigoEstablecimiento}. ` +
        'Debe coincidir con lo registrado en el SAR para esta sucursal.',
    );
  }

  function cambiar(campo, valor) {
    setAviso('');
    setDatos((d) => ({ ...d, [campo]: valor }));
    setErrores(({ [campo]: _quitado, ...resto }) => resto);
  }

  function revisar(campo) {
    const problema = datos[campo] ? validarCampoSucursal(campo, datos, { sucursales: lista, idActual: sucursal.id }) : '';
    if (problema) setErrores((e) => ({ ...e, [campo]: problema }));
  }

  function mostrarErrores(campos, texto) {
    setErrores(campos);
    setMensaje(texto);
    const primero = [...CAMPOS_SUCURSAL, 'esPrincipal', 'activo'].find((c) => campos[c]);
    if (primero) requestAnimationFrame(() => formRef.current?.querySelector(`[name="${primero}"]`)?.focus());
  }

  function intentarGuardar(e) {
    e.preventDefault();
    if (!hayCambios || guardando) return;
    const locales = validarSucursal(datos, { sucursales: lista, idActual: sucursal.id });
    if (!datos.activo && bloqueoDesactivar) locales.activo = textoBloqueo;
    if (Object.keys(locales).length) {
      mostrarErrores(locales, 'Revisa los campos marcados.');
      return;
    }
    setMensaje('');
    if (consecuencias.length) setConfirmar(true);
    else guardar();
  }

  async function guardar() {
    setGuardando(true);
    try {
      const guardada = await editarSucursal(sucursal.id, { ...aEnviar(datos), original: datosDe(sucursal) });
      cargarDatos(guardada);
      setMensaje('');
      emitir('sucursalGuardada', guardada);
      setAviso(`Se guardaron los cambios de «${guardada.nombre}».`);
    } catch (err) {
      if (err.codigo === 'modificado') {
        setConflicto(err.detalles.sucursal);
        setMensaje(err.message);
      } else {
        mostrarErrores(err.detalles?.campos ?? (err.campo ? { [err.campo]: err.message } : {}), err.message);
      }
    } finally {
      setGuardando(false);
      setConfirmar(false);
    }
  }

  function descartar() {
    setDatos(datosDe(sucursal));
    setErrores({});
    setMensaje('');
  }

  // Datos actuales del servidor (tras un conflicto o un cambio desde otra pantalla).
  function cargarActuales() {
    const usar = (s) => {
      cargarDatos(s);
      setMensaje('');
      setAviso('');
    };
    if (conflicto) usar(conflicto);
    else obtenerSucursal(sucursal.id).then((d) => usar(d.sucursal)).catch((e) => setMensaje(e.message));
  }

  const marca = (campo) => (errores[campo] ? { 'aria-invalid': 'true', 'aria-describedby': `${id}-${campo}-error` } : {});
  const mensajeCampo = (campo) =>
    errores[campo] ? (
      <span id={`${id}-${campo}-error`} className="inp_errorCampo">
        {errores[campo]}
      </span>
    ) : null;

  return (
    <div className="suc_pantalla">
      <header className="suc_cabecera">
        <div>
          <h1 className="gen_tituloPagina suc_titulo">
            {sucursal.nombre}
            {sucursal.esPrincipal && <span className="suc_etiqueta suc_etiquetaPrincipal">Principal</span>}
            {!sucursal.activo && <span className="suc_etiqueta">Inactiva</span>}
          </h1>
          <p className="gen_textoSecundario suc_resumen">
            <span className="suc_mono">{sucursal.codigo}</span>
            {sucursal.actualizadoEn
              ? ` · Modificada el ${formatoFechaHora(sucursal.actualizadoEn)}${sucursal.actualizadoPor ? ` por ${sucursal.actualizadoPor}` : ''}`
              : ` · Creada el ${formatoFechaHora(sucursal.creadoEn)}`}
          </p>
        </div>
      </header>

      {aviso && (
        <p className="gen_aviso" role="status">
          {aviso}
        </p>
      )}
      {mensaje && (
        <div className="inp_error suc_mensaje" role="alert">
          <span>{mensaje}</span>
          {conflicto && (
            <button type="button" className="btn_secundario" onClick={cargarActuales}>
              Cargar datos actuales
            </button>
          )}
        </div>
      )}
      {cambioExterno && (
        <div className="gen_aviso suc_mensaje" role="status">
          <span>Esta sucursal se modificó en otra pantalla. Tus cambios siguen aquí sin guardar.</span>
          <button type="button" className="btn_secundario" onClick={cargarActuales}>
            Cargar datos actuales
          </button>
        </div>
      )}
      {soloLectura && <p className="gen_aviso">Puedes consultar esta sucursal, pero no modificarla.</p>}

      <form ref={formRef} onSubmit={intentarGuardar} noValidate className="suc_edicion">
        <section className="lay_tarjeta suc_formulario" aria-labelledby={`${id}-datos`}>
          <div className="lay_tarjetaCabecera">
            <h2 id={`${id}-datos`}>Datos de la sucursal</h2>
          </div>
          <SucursalCampos
            idBase={id}
            datos={datos}
            errores={errores}
            departamentos={departamentos}
            alCambiar={cambiar}
            alSalir={revisar}
            soloLectura={soloLectura || guardando}
            avisoEstablecimiento={
              establecimiento !== sucursal.codigoEstablecimiento && !errores.codigoEstablecimiento
                ? `Antes: ${sucursal.codigoEstablecimiento}. Cámbialo solo si el SAR le asignó otro código a esta sucursal.`
                : ''
            }
          />
        </section>

        <div className="suc_lateral">
          <section className="lay_tarjeta suc_formulario" aria-labelledby={`${id}-estado`}>
            <div className="lay_tarjetaCabecera">
              <h2 id={`${id}-estado`}>Estado</h2>
            </div>
            <label className="suc_casilla">
              <input
                type="checkbox"
                name="esPrincipal"
                checked={datos.esPrincipal}
                disabled={soloLectura || guardando || sucursal.esPrincipal}
                onChange={(e) => cambiar('esPrincipal', e.target.checked)}
                {...marca('esPrincipal')}
              />
              <span>
                Sucursal principal
                <span className="inp_ayuda suc_casillaAyuda">
                  {sucursal.esPrincipal
                    ? 'Siempre hay una principal: para cambiarla, marca otra sucursal como principal.'
                    : principalActual
                      ? `Reemplaza a «${principalActual.nombre}» como principal.`
                      : 'La principal es la sucursal sugerida al crear usuarios.'}
                </span>
              </span>
            </label>
            {mensajeCampo('esPrincipal')}

            <label className="suc_casilla">
              <input
                type="checkbox"
                name="activo"
                checked={datos.activo}
                disabled={soloLectura || guardando || (datos.activo && Boolean(bloqueoDesactivar))}
                onChange={(e) => cambiar('activo', e.target.checked)}
                {...marca('activo')}
              />
              <span>
                Sucursal activa
                <span className="inp_ayuda suc_casillaAyuda">
                  {datos.activo && bloqueoDesactivar
                    ? textoBloqueo
                    : 'Si se desactiva, nadie podrá iniciar sesión en ella y se cierran sus sesiones abiertas.'}
                </span>
              </span>
            </label>
            {mensajeCampo('activo')}
          </section>

          <section className="lay_tarjeta" aria-labelledby={`${id}-usuarios`}>
            <div className="lay_tarjetaCabecera">
              <h2 id={`${id}-usuarios`}>Usuarios asignados</h2>
              <p>{plural(sucursal.listaUsuarios.length, 'usuario', 'usuarios')} con esta sucursal asignada</p>
            </div>
            {sucursal.listaUsuarios.length === 0 ? (
              <p className="lay_tarjetaVacio">Ningún usuario tiene asignada esta sucursal.</p>
            ) : (
              <ul className="suc_listaSimple">
                {sucursal.listaUsuarios.map((u) => (
                  <li key={u.id} className={u.activo ? undefined : 'suc_itemInactivo'}>
                    <span>
                      <EnlaceAcceso ruta={`usuarios/editar/${u.id}`} className="suc_enlace" candado={false}>
                        {u.nombre}
                      </EnlaceAcceso>
                      {u.id === actual.id && <span className="suc_tu"> (tú)</span>}
                      <span className="suc_detalle">
                        {u.usuario} · {u.tipo}
                      </span>
                    </span>
                    {!u.activo && <span className="suc_etiqueta">Inactivo</span>}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>

        {puedeEditar && (
          <div className="suc_edicionAcciones">
            <p className="inp_ayuda">
              <span className="inp_requerido">*</span> Campo obligatorio
            </p>
            <button type="button" className="btn_secundario" onClick={descartar} disabled={!hayCambios || guardando}>
              Descartar cambios
            </button>
            <button type="submit" className="btn_primario" disabled={!hayCambios || guardando}>
              {guardando ? 'Guardando…' : 'Guardar cambios'}
            </button>
          </div>
        )}
      </form>

      {/* Fuera del formulario: sus cambios se guardan al momento y tiene sus propias ventanas con formulario. */}
      <SucursalCajas sucursal={sucursal} />

      <DialogoConfirmar
        abierto={confirmar}
        titulo="Confirmar cambios"
        textoConfirmar="Guardar cambios"
        ocupado={guardando}
        alConfirmar={guardar}
        alCancelar={() => setConfirmar(false)}
      >
        <p>Antes de guardar, revisa lo que va a pasar:</p>
        <ul className="suc_consecuencias">
          {consecuencias.map((c) => (
            <li key={c}>{c}</li>
          ))}
        </ul>
      </DialogoConfirmar>
    </div>
  );
}
