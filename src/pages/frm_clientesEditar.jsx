import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useAuth } from '../auth/ctx_auth.jsx';
import { contactosCliente, editarCliente, obtenerCliente } from '../api/api_clientes.js';
import Contactos from '../components/cmp_contactos.jsx';
import DialogoConfirmar from '../components/cmp_dialogoConfirmar.jsx';
import { usePestana } from '../components/cmp_pestanas.jsx';
import { formatoDinero, formatoFechaCorta, formatoFechaHora, hoyIso } from '../utl_formato.js';
import { emitir, escuchar } from '../utl_eventos.js';
import { CAMPOS_CLIENTE, aEnviar, datosDe, validarCampoCliente, validarCliente } from '../utl_clientes.js';
import { plural } from '../utl_productosAuxiliares.js';
import ClienteCampos from './frm_clientesCampos.jsx';

// Pantalla de un cliente, en su propia pestaña: datos, cuenta (saldo al crédito) y contactos.
// Con clientes.editar se modifica; sin él se muestra solo para consulta.
// «Consumidor final» (esFijo) siempre es de solo consulta.
export default function ClienteEditar({ idCliente }) {
  const { tienePermiso } = useAuth();
  const pestana = usePestana();
  const id = useId();
  const formRef = useRef(null);

  const [cliente, setCliente] = useState(null);
  const [errorCarga, setErrorCarga] = useState('');
  const [datos, setDatos] = useState(null);
  const [errores, setErrores] = useState({});
  const [mensaje, setMensaje] = useState('');
  const [aviso, setAviso] = useState('');
  const [conflicto, setConflicto] = useState(null);
  const [cambioExterno, setCambioExterno] = useState(false);
  const [confirmar, setConfirmar] = useState(false);
  const [guardando, setGuardando] = useState(false);

  function cargarDatos(c) {
    setCliente(c);
    setDatos(datosDe(c));
    setErrores({});
    setConflicto(null);
    setCambioExterno(false);
  }

  useEffect(() => {
    let vigente = true;
    obtenerCliente(idCliente)
      .then((r) => vigente && cargarDatos(r.cliente))
      .catch((e) => vigente && setErrorCarga(e.message));
    return () => {
      vigente = false;
    };
  }, [idCliente]);

  const cambiados = useMemo(() => {
    if (!cliente || !datos) return [];
    const ahora = aEnviar(datos);
    const antes = aEnviar(datosDe(cliente));
    return Object.keys(antes).filter((k) => ahora[k] !== antes[k] && !(Number.isNaN(ahora[k]) && Number.isNaN(antes[k])));
  }, [datos, cliente]);
  const hayCambios = cambiados.length > 0;

  useEffect(() => {
    if (cliente) pestana?.ponerTitulo(cliente.nombre);
  }, [cliente, pestana]);
  useEffect(() => {
    pestana?.ponerCambiosPendientes(hayCambios);
  }, [hayCambios, pestana]);

  // Guardado en otra pestaña de este mismo cliente (lo emitido aquí se ignora).
  const hayCambiosRef = useRef(hayCambios);
  hayCambiosRef.current = hayCambios;
  const propioRef = useRef(null);
  useEffect(
    () =>
      escuchar('clienteGuardado', (c) => {
        if (c === propioRef.current || c.id !== idCliente || !c.listaContactos) return;
        if (hayCambiosRef.current) {
          setCliente((actual) => ({ ...actual, listaContactos: c.listaContactos }));
          setCambioExterno(true);
        } else cargarDatos(c);
      }),
    [idCliente],
  );

  if (errorCarga && !cliente) {
    return (
      <div className="pro_pantalla">
        <h1 className="gen_tituloPagina">Cliente #{idCliente}</h1>
        <p className="inp_error" role="alert">
          {errorCarga}
        </p>
      </div>
    );
  }
  if (!cliente || !datos) return <p className="gen_textoSecundario">Cargando…</p>;

  const puedeEditar = tienePermiso('clientes.editar') && !cliente.esFijo;
  const soloLectura = !puedeEditar;
  const bloqueoDesactivar = cliente.activo && cliente.saldo > 0 ? `debe ${formatoDinero(cliente.saldo)} en ventas al crédito: que lo pague antes.` : '';

  function cambiar(campo, valor) {
    setAviso('');
    setDatos((d) => ({ ...d, [campo]: valor }));
    setErrores(({ [campo]: _q, ...resto }) => resto);
    if (campo === 'esExonerado') setErrores(({ rtn: _r, ...resto }) => resto);
  }

  function revisar(campo) {
    if (!datos[campo]) return;
    const problema = validarCampoCliente(campo, datos);
    if (problema) setErrores((e) => ({ ...e, [campo]: problema }));
  }

  function mostrarErrores(campos, texto) {
    setErrores(campos);
    setMensaje(texto);
    const primero = CAMPOS_CLIENTE.find((c) => campos[c]);
    if (primero) requestAnimationFrame(() => formRef.current?.querySelector(`[name="${primero}"]`)?.focus());
  }

  function intentarGuardar(e) {
    e.preventDefault();
    if (!hayCambios || guardando) return;
    const locales = validarCliente(datos);
    if (!datos.activo && bloqueoDesactivar) locales.activo = `No se puede desactivar: ${bloqueoDesactivar}`;
    if (Object.keys(locales).length) return mostrarErrores(locales, 'Revisa los campos marcados.');
    setMensaje('');
    if (cliente.activo && !datos.activo) setConfirmar(true);
    else guardar();
  }

  function publicar(c) {
    propioRef.current = c;
    emitir('clienteGuardado', c);
  }

  async function guardar() {
    setGuardando(true);
    try {
      const guardado = await editarCliente(cliente.id, { ...aEnviar(datos), original: aEnviar(datosDe(cliente)) });
      cargarDatos(guardado);
      setMensaje('');
      publicar(guardado);
      setAviso(`Se guardaron los cambios de «${guardado.nombre}».`);
    } catch (err) {
      if (err.codigo === 'modificado') {
        setConflicto(err.detalles.cliente);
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
    setDatos(datosDe(cliente));
    setErrores({});
    setMensaje('');
  }

  function cargarActuales() {
    const usar = (c) => {
      cargarDatos(c);
      setMensaje('');
      setAviso('');
    };
    if (conflicto) usar(conflicto);
    else
      obtenerCliente(cliente.id)
        .then((r) => usar(r.cliente))
        .catch((e) => setMensaje(e.message));
  }

  // Los contactos se guardan al momento: se actualiza la lista sin tocar el formulario.
  function contactosGuardados(lista, texto) {
    const principal = lista[0];
    const c = {
      ...cliente,
      listaContactos: lista,
      contactos: lista.length,
      contacto: principal ? { nombre: principal.nombre, telefono: principal.telefono, cargo: principal.cargo } : null,
    };
    setCliente(c);
    setAviso(texto);
    publicar(c);
  }

  const disponible = cliente.permiteCredito ? cliente.limiteCredito - cliente.saldo : 0;

  return (
    <div className="pro_pantalla">
      <header className="pro_cabecera">
        <div>
          <h1 className="gen_tituloPagina pro_titulo">
            {cliente.nombre}
            {cliente.esFijo && <span className="pro_etiqueta">Fijo</span>}
            {!cliente.activo && <span className="pro_etiqueta">Inactivo</span>}
          </h1>
          <p className="gen_textoSecundario pro_resumen">
            <span className="pro_mono">{cliente.codigo}</span>
            {cliente.actualizadoEn
              ? ` · Modificado el ${formatoFechaHora(cliente.actualizadoEn)}${cliente.actualizadoPor ? ` por ${cliente.actualizadoPor}` : ''}`
              : ` · Creado el ${formatoFechaHora(cliente.creadoEn)}`}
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
          <span>Este cliente se modificó en otra pantalla. Tus cambios siguen aquí sin guardar.</span>
          <button type="button" className="btn_secundario" onClick={cargarActuales}>
            Cargar datos actuales
          </button>
        </div>
      )}
      {cliente.esFijo ? (
        <p className="gen_aviso">«Consumidor final» es un cliente fijo del sistema: se usa en las ventas sin cliente y no se modifica.</p>
      ) : (
        soloLectura && <p className="gen_aviso">Puedes consultar este cliente, pero no modificarlo.</p>
      )}

      <div className="pro_edicion">
        <form ref={formRef} onSubmit={intentarGuardar} noValidate className="lay_tarjeta pro_formulario" aria-labelledby={`${id}-datos`}>
          <div className="lay_tarjetaCabecera">
            <h2 id={`${id}-datos`}>Datos del cliente</h2>
          </div>
          <ClienteCampos
            idBase={id}
            datos={datos}
            errores={errores}
            alCambiar={cambiar}
            alSalir={revisar}
            soloLectura={soloLectura || guardando}
            saldo={cliente.saldo}
          />

          {!cliente.esFijo && (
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
                  Cliente activo
                  <span className="inp_ayuda pro_casillaAyuda">
                    {datos.activo && bloqueoDesactivar
                      ? `No se puede desactivar: ${bloqueoDesactivar}`
                      : 'Si se desactiva, ya no se ofrece al vender. Su historial se conserva.'}
                  </span>
                </span>
              </label>
              {errores.activo && (
                <span id={`${id}-activo-error`} className="inp_errorCampo">
                  {errores.activo}
                </span>
              )}
            </fieldset>
          )}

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
              <p>Las ventas al crédito y los abonos se registran en Operación.</p>
            </div>
            <dl className="cli_cuenta">
              <div>
                <dt>Saldo pendiente</dt>
                <dd className={cliente.saldo > 0 ? 'cli_saldo' : undefined}>{cliente.saldo > 0 ? formatoDinero(cliente.saldo) : 'Al día'}</dd>
              </div>
              {cliente.saldoVencido > 0 && (
                <div>
                  <dt>Vencido</dt>
                  <dd className="cli_vencido">{formatoDinero(cliente.saldoVencido)}</dd>
                </div>
              )}
              {cliente.ventasPendientes > 0 && (
                <div>
                  <dt>Ventas por cobrar</dt>
                  <dd>
                    {cliente.ventasPendientes}
                    {cliente.vencimientoMasAntiguo &&
                      ` · la primera ${cliente.vencimientoMasAntiguo < hoyIso() ? 'venció' : 'vence'} el ${formatoFechaCorta(cliente.vencimientoMasAntiguo)}`}
                  </dd>
                </div>
              )}
              <div>
                <dt>Crédito</dt>
                <dd>{cliente.permiteCredito ? `Hasta ${formatoDinero(cliente.limiteCredito)} a ${plural(cliente.diasCredito, 'día', 'días')}` : 'Solo de contado'}</dd>
              </div>
              {cliente.permiteCredito && (
                <div>
                  <dt>Disponible</dt>
                  <dd className={disponible <= 0 ? 'cli_vencido' : undefined}>{formatoDinero(Math.max(0, disponible))}</dd>
                </div>
              )}
              <div>
                <dt>Última compra</dt>
                <dd>{cliente.ultimaCompra ? formatoFechaHora(cliente.ultimaCompra) : 'Sin compras'}</dd>
              </div>
            </dl>
          </section>

          {!cliente.esFijo && (
            <Contactos
              contactos={cliente.listaContactos}
              api={contactosCliente(cliente.id)}
              editable={puedeEditar}
              descripcion="Familiares, encargados de pago o quien recoge los pedidos."
              alGuardar={contactosGuardados}
            />
          )}
        </div>
      </div>

      <DialogoConfirmar
        abierto={confirmar}
        titulo={`¿Desactivar a «${cliente.nombre}»?`}
        textoConfirmar="Desactivar y guardar"
        peligroso
        ocupado={guardando}
        alConfirmar={guardar}
        alCancelar={() => setConfirmar(false)}
      >
        <p>Ya no se ofrecerá al vender.</p>
        <p>Sus contactos e historial se conservan; puedes activarlo de nuevo cuando quieras.</p>
      </DialogoConfirmar>
    </div>
  );
}
