import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useAuth } from '../auth/ctx_auth.jsx';
import { editarProducto, obtenerProducto } from '../api/api_productos.js';
import { listarAuxiliares } from '../api/api_productosAuxiliares.js';
import DialogoConfirmar from '../components/cmp_dialogoConfirmar.jsx';
import { usePestana } from '../components/cmp_pestanas.jsx';
import { formatoDinero, formatoFechaHora } from '../utl_formato.js';
import { emitir, escuchar } from '../utl_eventos.js';
import { CAMPOS_PRODUCTO, aEnviar, datosDe, nombreCompleto, textoCantidad, validarCampoProducto, validarProducto } from '../utl_productos.js';
import { plural } from '../utl_productosAuxiliares.js';
import ProductoCampos from './frm_productosCampos.jsx';
import ProductoCodigos from './frm_productosEditarCodigos.jsx';
import ProductoPrecios from './frm_productosEditarPrecios.jsx';

const CAMPOS_EDICION = CAMPOS_PRODUCTO.filter((c) => c !== 'codigoBarras' && c !== 'precio');

// Pantalla de un producto, en su propia pestaña. Con productos.editar se modifican sus datos y sus
// códigos de barras; sin él se muestra solo para consulta.
export default function ProductoEditar({ idProducto }) {
  const { tienePermiso } = useAuth();
  const pestana = usePestana();
  const id = useId();
  const formRef = useRef(null);
  const puedeEditar = tienePermiso('productos.editar');
  const puedePrecios = tienePermiso('productos.precios');

  const [producto, setProducto] = useState(null); // como está guardado (con sus listas)
  const [listas, setListas] = useState(null);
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
    setProducto(p);
    setDatos(datosDe(p));
    setErrores({});
    setConflicto(null);
    setCambioExterno(false);
  }

  useEffect(() => {
    let vigente = true;
    Promise.all([obtenerProducto(idProducto), listarAuxiliares()])
      .then(([p, l]) => {
        if (!vigente) return;
        cargarDatos(p);
        setListas(l);
      })
      .catch((e) => vigente && setErrorCarga(e.message));
    return () => {
      vigente = false;
    };
  }, [idProducto]);
  useEffect(() => escuchar('auxiliaresProductosGuardados', setListas), []);

  const cambiados = useMemo(() => {
    if (!producto || !datos) return [];
    const ahora = aEnviar(datos);
    const antes = aEnviar(datosDe(producto));
    return Object.keys(antes).filter((k) => JSON.stringify(ahora[k]) !== JSON.stringify(antes[k]));
  }, [datos, producto]);
  const hayCambios = cambiados.length > 0;

  useEffect(() => {
    if (producto) pestana?.ponerTitulo(nombreCompleto(producto));
  }, [producto, pestana]);
  useEffect(() => {
    pestana?.ponerCambiosPendientes(hayCambios);
  }, [hayCambios, pestana]);

  // Guardado en otra pantalla (otra pestaña de este producto, o el alta de precios).
  // Lo emitido por esta misma pestaña se ignora (propioRef).
  const hayCambiosRef = useRef(hayCambios);
  hayCambiosRef.current = hayCambios;
  const propioRef = useRef(null);
  useEffect(
    () =>
      escuchar('productoGuardado', (p) => {
        if (p === propioRef.current || p.id !== idProducto || !p.listaCodigos) return;
        if (hayCambiosRef.current) {
          setProducto((actual) => ({ ...p, ...pick(actual) }));
          setCambioExterno(true);
        } else cargarDatos(p);
      }),
    [idProducto],
  );

  // Precios guardados desde «Precios por sucursal» (ids de productos; [] = pudo ser cualquiera) o
  // cambios en la lista de productos de un proveedor: se recargan las listas de esta pantalla.
  useEffect(() => {
    const recargar = () =>
      obtenerProducto(idProducto)
        .then((p) => setProducto((actual) => ({ ...p, ...(hayCambiosRef.current ? pick(actual) : {}) })))
        .catch(() => {});
    const dejar = [
      escuchar('preciosGuardados', (ids) => (!ids.length || ids.includes(idProducto)) && recargar()),
      escuchar('proveedorGuardado', recargar),
    ];
    return () => dejar.forEach((fn) => fn());
  }, [idProducto]);

  if (errorCarga && !producto) {
    return (
      <div className="pro_pantalla">
        <h1 className="gen_tituloPagina">Producto #{idProducto}</h1>
        <p className="inp_error" role="alert">
          {errorCarga}
        </p>
      </div>
    );
  }
  if (!producto || !datos || !listas) return <p className="gen_textoSecundario">Cargando…</p>;

  const soloLectura = !puedeEditar;
  const contexto = { unidades: listas.unidades };
  const unidad = producto.unidad;

  // Lo que ya no se puede cambiar porque hay movimientos de inventario.
  const bloqueos = {};
  if (producto.movimientos > 0) {
    const motivo = `Ya tiene ${plural(producto.movimientos, 'movimiento', 'movimientos')} de inventario: no se puede cambiar.`;
    bloqueos.idUnidad = motivo;
    bloqueos.controlaExistencia = motivo;
    bloqueos.controlaCaducidad = motivo;
  }
  const conExistencia = producto.listaExistencias.filter((e) => e.existencia !== 0);
  const bloqueoDesactivar =
    producto.activo && conExistencia.length
      ? `tiene existencias (${conExistencia.map((e) => `${textoCantidad(e.existencia, unidad.codigo)} en ${e.sucursal}`).join(', ')}). Véndelas o ajústalas a cero antes.`
      : '';

  function cambiar(campo, valor) {
    setAviso('');
    setDatos((d) => ({ ...d, [campo]: valor }));
    setErrores(({ [campo]: _quitado, ...resto }) => resto);
  }

  function revisar(campo) {
    if (!datos[campo]) return;
    const problema = validarCampoProducto(campo, datos, contexto);
    if (problema) setErrores((e) => ({ ...e, [campo]: problema }));
  }

  function mostrarErrores(campos, texto) {
    setErrores(campos);
    setMensaje(texto);
    const primero = CAMPOS_EDICION.find((c) => campos[c]);
    if (primero) requestAnimationFrame(() => formRef.current?.querySelector(`[name="${primero}"]`)?.focus());
  }

  function intentarGuardar(e) {
    e.preventDefault();
    if (!hayCambios || guardando) return;
    const locales = validarProducto(datos, contexto, CAMPOS_EDICION);
    if (!datos.activo && bloqueoDesactivar) locales.activo = `No se puede desactivar: ${bloqueoDesactivar}`;
    if (Object.keys(locales).length) return mostrarErrores(locales, 'Revisa los campos marcados.');
    setMensaje('');
    if (producto.activo && !datos.activo) setConfirmar(true);
    else guardar();
  }

  async function guardar() {
    setGuardando(true);
    try {
      const guardado = await editarProducto(producto.id, { ...aEnviar(datos), original: aEnviar(datosDe(producto)) });
      cargarDatos(guardado);
      setMensaje('');
      propioRef.current = guardado;
      emitir('productoGuardado', guardado);
      setAviso(`Se guardaron los cambios de «${nombreCompleto(guardado)}».`);
    } catch (err) {
      if (err.codigo === 'modificado') {
        setConflicto(err.detalles.producto);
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
    setDatos(datosDe(producto));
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
    else obtenerProducto(producto.id).then(usar).catch((e) => setMensaje(e.message));
  }

  // Los códigos de barras y los precios se guardan al momento (no esperan a «Guardar cambios»).
  function listasGuardadas(p, texto) {
    setProducto((actual) => ({ ...p, ...(hayCambios ? pick(actual) : {}) }));
    if (!hayCambios) setDatos(datosDe(p));
    setAviso(texto);
    propioRef.current = p;
    emitir('productoGuardado', p);
  }

  return (
    <div className="pro_pantalla">
      <header className="pro_cabecera">
        <div>
          <h1 className="gen_tituloPagina pro_titulo">
            {nombreCompleto(producto)}
            {!producto.activo && <span className="pro_etiqueta">Inactivo</span>}
          </h1>
          <p className="gen_textoSecundario pro_resumen">
            <span className="pro_mono">{producto.codigo}</span>
            {producto.actualizadoEn
              ? ` · Modificado el ${formatoFechaHora(producto.actualizadoEn)}${producto.actualizadoPor ? ` por ${producto.actualizadoPor}` : ''}`
              : ` · Creado el ${formatoFechaHora(producto.creadoEn)}`}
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
          <span>Este producto se modificó en otra pantalla. Tus cambios siguen aquí sin guardar.</span>
          <button type="button" className="btn_secundario" onClick={cargarActuales}>
            Cargar datos actuales
          </button>
        </div>
      )}
      {soloLectura && <p className="gen_aviso">Puedes consultar este producto, pero no modificarlo.</p>}

      <div className="pro_edicion">
        <form ref={formRef} onSubmit={intentarGuardar} noValidate className="lay_tarjeta pro_formulario" aria-labelledby={`${id}-datos`}>
          <div className="lay_tarjetaCabecera">
            <h2 id={`${id}-datos`}>Datos del producto</h2>
          </div>
          <ProductoCampos
            idBase={id}
            datos={datos}
            errores={errores}
            listas={listas}
            alCambiar={cambiar}
            alSalir={revisar}
            soloLectura={soloLectura || guardando}
            bloqueos={bloqueos}
          />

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
                Producto activo
                <span className="inp_ayuda pro_casillaAyuda">
                  {datos.activo && bloqueoDesactivar
                    ? `No se puede desactivar: ${bloqueoDesactivar}`
                    : 'Si se desactiva, ya no se ofrece al vender ni al comprar. Su historial se conserva.'}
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
          <ProductoCodigos producto={producto} editable={puedeEditar} alGuardar={listasGuardadas} />
          <ProductoPrecios producto={producto} editable={puedePrecios && producto.activo} alGuardar={listasGuardadas} />

          <section className="lay_tarjeta" aria-labelledby={`${id}-existencias`}>
            <div className="lay_tarjetaCabecera">
              <h2 id={`${id}-existencias`}>Existencias</h2>
              <p>Se actualizan con las compras, ventas y ajustes (Operación).</p>
            </div>
            {!producto.controlaExistencia ? (
              <p className="lay_tarjetaVacio">Este producto no controla existencias.</p>
            ) : producto.listaExistencias.length === 0 ? (
              <p className="lay_tarjetaVacio">Todavía no tiene movimientos en ninguna sucursal.</p>
            ) : (
              <ul className="pro_listaSimple">
                {producto.listaExistencias.map((e) => (
                  <li key={e.idSucursal}>
                    <span>
                      <span className="pro_nombre">{e.sucursal}</span>
                      <span className="pro_detalle">
                        Mínimo {textoCantidad(e.stockMinimo, unidad.codigo)}
                        {e.costoPromedio > 0 && ` · Costo promedio ${formatoDinero(e.costoPromedio)}`}
                      </span>
                    </span>
                    <span className={e.existencia <= e.stockMinimo && e.stockMinimo > 0 ? 'pro_bajo' : 'pro_nombre'}>
                      {textoCantidad(e.existencia, unidad.codigo)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="lay_tarjeta" aria-labelledby={`${id}-proveedores`}>
            <div className="lay_tarjetaCabecera">
              <h2 id={`${id}-proveedores`}>Proveedores</h2>
              <p>Quién lo surte. Se asignan desde el aplicativo Proveedores.</p>
            </div>
            {producto.listaProveedores.length === 0 ? (
              <p className="lay_tarjetaVacio">Ningún proveedor tiene asignado este producto.</p>
            ) : (
              <ul className="pro_listaSimple">
                {producto.listaProveedores.map((v) => (
                  <li key={v.id} className={v.activo && v.enLista ? undefined : 'pro_itemInactivo'}>
                    <span>
                      <span className="pro_nombre">{v.nombre}</span>
                      <span className="pro_detalle">
                        {[
                          !v.activo ? 'Proveedor inactivo' : !v.enLista && 'Ya no lo surte',
                          v.codigoProveedor && `Su código: ${v.codigoProveedor}`,
                          v.ultimoCosto !== null && `Último costo ${formatoDinero(v.ultimoCosto)}`,
                        ]
                          .filter(Boolean)
                          .join(' · ') || 'Sin compras registradas'}
                      </span>
                    </span>
                    {v.esPreferido && <span className="pro_etiqueta pro_etiquetaPrincipal">Preferido</span>}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>

      <DialogoConfirmar
        abierto={confirmar}
        titulo={`¿Desactivar «${nombreCompleto(producto)}»?`}
        textoConfirmar="Desactivar y guardar"
        peligroso
        ocupado={guardando}
        alConfirmar={guardar}
        alCancelar={() => setConfirmar(false)}
      >
        <p>Ya no se ofrecerá al vender ni al comprar en ninguna sucursal.</p>
        <p>Su historial, precios y códigos se conservan; puedes activarlo de nuevo cuando quieras.</p>
      </DialogoConfirmar>
    </div>
  );
}

// Datos generales guardados de un producto (para conservarlos mientras hay cambios sin guardar
// en el formulario y llega una actualización de sus listas).
function pick(p) {
  if (!p) return {};
  const { listaCodigos: _c, listaPrecios: _p, historialPrecios: _h, listaExistencias: _e, listaProveedores: _v, codigoBarras: _b, codigos: _n, precio: _r, ...generales } = p;
  return generales;
}
