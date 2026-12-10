import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useAuth } from '../auth/ctx_auth.jsx';
import { contactosProveedor, editarProveedor, obtenerProveedor } from '../api/api_proveedores.js';
import Contactos from '../components/cmp_contactos.jsx';
import DialogoConfirmar from '../components/cmp_dialogoConfirmar.jsx';
import { usePestana } from '../components/cmp_pestanas.jsx';
import { formatoDinero, formatoFechaHora } from '../utl_formato.js';
import { emitir, escuchar } from '../utl_eventos.js';
import { plural } from '../utl_productosAuxiliares.js';
import { CAMPOS_PROVEEDOR, aEnviar, datosDe, textoCredito, textoVisita, validarCampoProveedor, validarProveedor } from '../utl_proveedores.js';
import { textoRtn } from '../utl_validacion.js';
import ProveedorCampos from './frm_proveedoresCampos.jsx';
import ProveedorProductos from './frm_proveedoresEditarProductos.jsx';

// Pantalla de un proveedor, en su propia pestaña: datos generales, contactos y productos que surte.
// Con proveedores.editar se modifica; sin él se muestra solo para consulta.
// Los contactos y los productos se guardan al momento; los datos generales con «Guardar cambios».
export default function ProveedorEditar({ idProveedor }) {
  const { tienePermiso } = useAuth();
  const pestana = usePestana();
  const id = useId();
  const formRef = useRef(null);
  const puedeEditar = tienePermiso('proveedores.editar');
  const puedeBuscar = tienePermiso('productos.ver');

  const [proveedor, setProveedor] = useState(null);
  const [errorCarga, setErrorCarga] = useState('');
  const [datos, setDatos] = useState(null);
  const [errores, setErrores] = useState({});
  const [mensaje, setMensaje] = useState('');
  const [aviso, setAviso] = useState('');
  const [conflicto, setConflicto] = useState(null);
  const [cambioExterno, setCambioExterno] = useState(false);
  const [confirmar, setConfirmar] = useState(false);
  const [guardando, setGuardando] = useState(false);

  function cargarDatos(p) {
    setProveedor(p);
    setDatos(datosDe(p));
    setErrores({});
    setConflicto(null);
    setCambioExterno(false);
  }

  useEffect(() => {
    let vigente = true;
    obtenerProveedor(idProveedor)
      .then((r) => vigente && cargarDatos(r.proveedor))
      .catch((e) => vigente && setErrorCarga(e.message));
    return () => {
      vigente = false;
    };
  }, [idProveedor]);

  const cambiados = useMemo(() => {
    if (!proveedor || !datos) return [];
    const ahora = aEnviar(datos);
    const antes = aEnviar(datosDe(proveedor));
    return Object.keys(antes).filter((k) => ahora[k] !== antes[k]);
  }, [datos, proveedor]);
  const hayCambios = cambiados.length > 0;

  useEffect(() => {
    if (proveedor) pestana?.ponerTitulo(proveedor.nombre);
  }, [proveedor, pestana]);
  useEffect(() => {
    pestana?.ponerCambiosPendientes(hayCambios);
  }, [hayCambios, pestana]);

  // Guardado en otra pestaña de este mismo proveedor (lo emitido aquí se ignora).
  const hayCambiosRef = useRef(hayCambios);
  hayCambiosRef.current = hayCambios;
  const propioRef = useRef(null);
  useEffect(
    () =>
      escuchar('proveedorGuardado', (p) => {
        if (p === propioRef.current || p.id !== idProveedor || !p.listaContactos) return;
        if (hayCambiosRef.current) {
          setProveedor((actual) => ({ ...actual, listaContactos: p.listaContactos, listaProductos: p.listaProductos }));
          setCambioExterno(true);
        } else cargarDatos(p);
      }),
    [idProveedor],
  );

  if (errorCarga && !proveedor) {
    return (
      <div className="pro_pantalla">
        <h1 className="gen_tituloPagina">Proveedor #{idProveedor}</h1>
        <p className="inp_error" role="alert">
          {errorCarga}
        </p>
      </div>
    );
  }
  if (!proveedor || !datos) return <p className="gen_textoSecundario">Cargando…</p>;

  const soloLectura = !puedeEditar;
  const bloqueoDesactivar = !proveedor.activo
    ? ''
    : proveedor.borradores > 0
      ? `tiene ${plural(proveedor.borradores, 'compra en borrador', 'compras en borrador')}: recíbelas o anúlalas antes.`
      : proveedor.saldo > 0
        ? `se le deben ${formatoDinero(proveedor.saldo)} en compras al crédito: págalas antes.`
        : '';

  function cambiar(campo, valor) {
    setAviso('');
    setDatos((d) => ({ ...d, [campo]: valor }));
    setErrores(({ [campo]: _q, ...resto }) => resto);
  }

  function revisar(campo) {
    if (!datos[campo]) return;
    const problema = validarCampoProveedor(campo, datos);
    if (problema) setErrores((e) => ({ ...e, [campo]: problema }));
  }

  function mostrarErrores(campos, texto) {
    setErrores(campos);
    setMensaje(texto);
    const primero = CAMPOS_PROVEEDOR.find((c) => campos[c]);
    if (primero) requestAnimationFrame(() => formRef.current?.querySelector(`[name="${primero}"]`)?.focus());
  }

  function intentarGuardar(e) {
    e.preventDefault();
    if (!hayCambios || guardando) return;
    const locales = validarProveedor(datos);
    if (!datos.activo && bloqueoDesactivar) locales.activo = `No se puede desactivar: ${bloqueoDesactivar}`;
    if (Object.keys(locales).length) return mostrarErrores(locales, 'Revisa los campos marcados.');
    setMensaje('');
    if (proveedor.activo && !datos.activo) setConfirmar(true);
    else guardar();
  }

  // Avisa a las demás pantallas (lista de proveedores, otras pestañas, productos).
  function publicar(p) {
    propioRef.current = p;
    emitir('proveedorGuardado', p);
  }

  async function guardar() {
    setGuardando(true);
    try {
      const guardado = await editarProveedor(proveedor.id, { ...aEnviar(datos), original: aEnviar(datosDe(proveedor)) });
      cargarDatos(guardado);
      setMensaje('');
      publicar(guardado);
      setAviso(`Se guardaron los cambios de «${guardado.nombre}».`);
    } catch (err) {
      if (err.codigo === 'modificado') {
        setConflicto(err.detalles.proveedor);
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
    setDatos(datosDe(proveedor));
    setErrores({});
    setMensaje('');
  }

  function cargarActuales() {
    const usar = (p) => {
      cargarDatos(p);
      setMensaje('');
      setAviso('');
    };
    if (conflicto) usar(conflicto);
    else
      obtenerProveedor(proveedor.id)
        .then((r) => usar(r.proveedor))
        .catch((e) => setMensaje(e.message));
  }

  // Contactos y productos se guardan al momento: se actualiza la lista sin tocar el formulario.
  function listaGuardada(cambio, texto) {
    const p = { ...proveedor, ...cambio };
    if (cambio.listaContactos) {
      p.contactos = cambio.listaContactos.length;
      const principal = cambio.listaContactos[0];
      p.contacto = principal ? { nombre: principal.nombre, telefono: principal.telefono, cargo: principal.cargo } : null;
    }
    if (cambio.listaProductos) p.productos = cambio.listaProductos.filter((x) => x.activo).length;
    setProveedor(p);
    setAviso(texto);
    publicar(p);
  }

  const visita = textoVisita(proveedor.diasVisita);

  return (
    <div className="pro_pantalla">
      <header className="pro_cabecera">
        <div>
          <h1 className="gen_tituloPagina pro_titulo">
            {proveedor.nombre}
            {!proveedor.activo && <span className="pro_etiqueta">Inactivo</span>}
          </h1>
          <p className="gen_textoSecundario pro_resumen">
            <span className="pro_mono">{proveedor.codigo}</span>
            {proveedor.actualizadoEn
              ? ` · Modificado el ${formatoFechaHora(proveedor.actualizadoEn)}${proveedor.actualizadoPor ? ` por ${proveedor.actualizadoPor}` : ''}`
              : ` · Creado el ${formatoFechaHora(proveedor.creadoEn)}`}
          </p>
        </div>
      </header>

      {aviso && (
        <p className="gen_aviso" role="status">
          {aviso}
        </p>
      )}
      {mensaje && (
        <div className="inp_error pro_mensaje" role="alert">
          <span>{mensaje}</span>
          {conflicto && (
            <button type="button" className="btn_secundario" onClick={cargarActuales}>
              Cargar datos actuales
            </button>
          )}
        </div>
      )}
      {cambioExterno && (
        <div className="gen_aviso pro_mensaje" role="status">
          <span>Este proveedor se modificó en otra pantalla. Tus cambios siguen aquí sin guardar.</span>
          <button type="button" className="btn_secundario" onClick={cargarActuales}>
            Cargar datos actuales
          </button>
        </div>
      )}
      {soloLectura && <p className="gen_aviso">Puedes consultar este proveedor, pero no modificarlo.</p>}

      <div className="pro_edicion prv_edicion">
        <form ref={formRef} onSubmit={intentarGuardar} noValidate className="lay_tarjeta pro_formulario" aria-labelledby={`${id}-datos`}>
          <div className="lay_tarjetaCabecera">
            <h2 id={`${id}-datos`}>Datos del proveedor</h2>
          </div>
          <ProveedorCampos idBase={id} datos={datos} errores={errores} alCambiar={cambiar} alSalir={revisar} soloLectura={soloLectura || guardando} />

          <fieldset className="pro_seccion">
            <legend>Estado</legend>
            <label className="pro_casilla">
              <input
                type="checkbox"
                name="activo"
                checked={datos.activo}
                disabled={soloLectura || guardando || (datos.activo && Boolean(bloqueoDesactivar))}
                onChange={(e) => cambiar('activo', e.target.checked)}
                {...(errores.activo ? { 'aria-invalid': 'true', 'aria-describedby': `${id}-activo-error` } : {})}
              />
              <span>
                Proveedor activo
                <span className="inp_ayuda pro_casillaAyuda">
                  {datos.activo && bloqueoDesactivar
                    ? `No se puede desactivar: ${bloqueoDesactivar}`
                    : 'Si se desactiva, ya no se ofrece al registrar compras. Su historial se conserva.'}
                </span>
              </span>
            </label>
            {errores.activo && (
              <span id={`${id}-activo-error`} className="inp_errorCampo">
                {errores.activo}
              </span>
            )}
          </fieldset>

          {puedeEditar && (
            <div className="pro_edicionAcciones">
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

        <div className="pro_lateral">
          <section className="lay_tarjeta" aria-labelledby={`${id}-cuenta`}>
            <div className="lay_tarjetaCabecera">
              <h2 id={`${id}-cuenta`}>Cuenta</h2>
              <p>El saldo y las compras se registran en Operación › Compras.</p>
            </div>
            <dl className="prv_cuenta">
              <div>
                <dt>Saldo pendiente</dt>
                <dd className={proveedor.saldo > 0 ? 'prv_saldo' : undefined}>{proveedor.saldo > 0 ? formatoDinero(proveedor.saldo) : 'Al día'}</dd>
              </div>
              <div>
                <dt>Compras en borrador</dt>
                <dd>{proveedor.borradores || 'Ninguna'}</dd>
              </div>
              <div>
                <dt>Condiciones</dt>
                <dd>{textoCredito(proveedor.diasCredito)}</dd>
              </div>
              <div>
                <dt>Visita</dt>
                <dd>{visita || 'Sin días definidos'}</dd>
              </div>
              {proveedor.rtn && (
                <div>
                  <dt>RTN</dt>
                  <dd className="pro_mono">{textoRtn(proveedor.rtn)}</dd>
                </div>
              )}
            </dl>
          </section>

          <Contactos
            contactos={proveedor.listaContactos}
            api={contactosProveedor(proveedor.id)}
            editable={puedeEditar}
            descripcion="Vendedores, cobros y demás personas con quien se trata."
            alGuardar={(lista, texto) => listaGuardada({ listaContactos: lista }, texto)}
          />
        </div>
      </div>

      <ProveedorProductos
        proveedor={proveedor}
        editable={puedeEditar && proveedor.activo}
        puedeBuscar={puedeBuscar}
        alGuardar={(lista, texto) => listaGuardada({ listaProductos: lista }, texto)}
      />

      <DialogoConfirmar
        abierto={confirmar}
        titulo={`¿Desactivar a «${proveedor.nombre}»?`}
        textoConfirmar="Desactivar y guardar"
        peligroso
        ocupado={guardando}
        alConfirmar={guardar}
        alCancelar={() => setConfirmar(false)}
      >
        <p>Ya no se ofrecerá al registrar compras.</p>
        <p>Sus contactos, productos e historial se conservan; puedes activarlo de nuevo cuando quieras.</p>
      </DialogoConfirmar>
    </div>
  );
}
