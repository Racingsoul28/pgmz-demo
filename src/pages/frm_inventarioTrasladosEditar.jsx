import { useCallback, useEffect, useRef, useState } from 'react';
import { useAuth } from '../auth/ctx_auth.jsx';
import { usePestana } from '../components/cmp_pestanas.jsx';
import BuscarProducto from '../components/cmp_buscarProducto.jsx';
import DialogoConfirmar from '../components/cmp_dialogoConfirmar.jsx';
import {
  agregarLineaTraslado,
  anularTraslado,
  borrarTraslado,
  buscarProductosInventario,
  editarLineaTraslado,
  editarTraslado,
  enviarTraslado,
  obtenerTraslado,
  quitarLineaTraslado,
  recibirTraslado,
} from '../api/api_inventario.js';
import { formatoDinero, formatoFechaHora } from '../utl_formato.js';
import { emitir } from '../utl_eventos.js';
import { ESTADOS_TRASLADO, errorCantidad, leerNumero, textoLote } from '../utl_inventario.js';
import { nombreCompleto, textoCantidad } from '../utl_productos.js';
import TrasladoLinea from './frm_inventarioTrasladosEditarLinea.jsx';

// Pestaña de un traslado. El origen lo prepara en borrador y lo envía (sale de su inventario);
// el destino lo recibe (entra al suyo con los mismos lotes). Uno enviado se puede anular desde el
// origen antes de que lo reciban: la mercadería regresa.
export default function InventarioTrasladoEditar({ idTraslado }) {
  const { usuario, tienePermiso } = useAuth();
  const pestana = usePestana();
  const buscadorRef = useRef(null);
  const [traslado, setTraslado] = useState(null);
  const [destinos, setDestinos] = useState([]);
  const [error, setError] = useState('');
  const [aviso, setAviso] = useState('');
  const [encabezado, setEncabezado] = useState({ idDestino: '', observacion: '' });
  const [errorEncabezado, setErrorEncabezado] = useState('');
  const [nuevo, setNuevo] = useState(null);
  const [dialogo, setDialogo] = useState(null); // 'enviar' | 'recibir' | 'anular' | 'borrar'
  const [motivoAnular, setMotivoAnular] = useState('');
  const [errorDialogo, setErrorDialogo] = useState('');
  const [ocupado, setOcupado] = useState(false);

  const recibirDatos = useCallback((t) => {
    setTraslado(t);
    setEncabezado({ idDestino: String(t.idDestino), observacion: t.observacion });
  }, []);

  useEffect(() => {
    let vigente = true;
    obtenerTraslado(idTraslado)
      .then((r) => {
        if (!vigente) return;
        setDestinos(r.destinos);
        recibirDatos(r.traslado);
      })
      .catch((e) => vigente && setError(e.message));
    return () => {
      vigente = false;
    };
  }, [idTraslado, recibirDatos]);

  const puede = tienePermiso('inventario.traslados');
  const enOrigen = traslado?.idOrigen === usuario.sucursal.id;
  const enDestino = traslado?.idDestino === usuario.sucursal.id;
  const editable = traslado?.estado === 'borrador' && enOrigen && puede;
  const encabezadoCambiado = traslado && (encabezado.idDestino !== String(traslado.idDestino) || encabezado.observacion.trim() !== traslado.observacion);

  useEffect(() => {
    if (traslado) pestana?.ponerTitulo(`Traslado ${traslado.folio}`);
  }, [traslado, pestana]);
  useEffect(() => {
    pestana?.ponerCambiosPendientes(Boolean(encabezadoCambiado || nuevo));
  }, [encabezadoCambiado, nuevo, pestana]);

  const actualizar = (t, texto = '') => {
    recibirDatos(t);
    setAviso(texto);
    setError('');
    emitir('trasladoGuardado', t);
  };

  async function guardarEncabezado(e) {
    e.preventDefault();
    setOcupado(true);
    setErrorEncabezado('');
    try {
      const { traslado: t } = await editarTraslado(traslado.id, { idDestino: Number(encabezado.idDestino), observacion: encabezado.observacion.trim() });
      actualizar(t, 'Datos del traslado guardados.');
    } catch (err) {
      setErrorEncabezado(Object.values(err.detalles?.campos ?? {})[0] ?? err.message);
    } finally {
      setOcupado(false);
    }
  }

  const buscar = useCallback((q) => buscarProductosInventario(q).then((r) => r.productos), []);

  async function agregarLinea(cuerpo) {
    const { traslado: t } = await agregarLineaTraslado(traslado.id, cuerpo);
    setNuevo(null);
    actualizar(t);
    requestAnimationFrame(() => buscadorRef.current?.enfocar());
  }

  async function guardarLinea(linea, cantidad) {
    const { traslado: t } = await editarLineaTraslado(traslado.id, linea.id, { cantidad });
    actualizar(t);
  }

  async function quitarLinea(linea) {
    try {
      const { traslado: t } = await quitarLineaTraslado(traslado.id, linea.id);
      actualizar(t, `Se quitó «${nombreCompleto(linea)}».`);
    } catch (err) {
      setError(err.message);
    }
  }

  function cerrarDialogo() {
    setDialogo(null);
    setErrorDialogo('');
    setMotivoAnular('');
  }

  async function confirmar() {
    setOcupado(true);
    setErrorDialogo('');
    try {
      if (dialogo === 'enviar') {
        const { traslado: t } = await enviarTraslado(traslado.id);
        actualizar(t, `Traslado enviado: la mercadería salió de ${t.origen}. ${t.destino} lo recibe al llegar.`);
        emitir('inventarioCambiado');
      } else if (dialogo === 'recibir') {
        const { traslado: t } = await recibirTraslado(traslado.id);
        actualizar(t, `Traslado recibido: la mercadería ya está en el inventario de ${t.destino}.`);
        emitir('inventarioCambiado');
      } else if (dialogo === 'anular') {
        const enviado = traslado.estado === 'enviado';
        const { traslado: t } = await anularTraslado(traslado.id, motivoAnular.trim());
        actualizar(t, enviado ? `Traslado anulado: la mercadería regresó a ${t.origen}.` : 'Traslado anulado.');
        if (enviado) emitir('inventarioCambiado');
      } else if (dialogo === 'borrar') {
        await borrarTraslado(traslado.id);
        emitir('trasladoGuardado', { id: traslado.id, borrado: true });
        pestana?.ponerCambiosPendientes(false);
        pestana?.cerrar();
        return;
      }
      cerrarDialogo();
    } catch (err) {
      setErrorDialogo(err.detalles?.campos?.motivo ?? err.message);
    } finally {
      setOcupado(false);
    }
  }

  if (error && !traslado) {
    return (
      <p className="inp_error" role="alert">
        {error}
      </p>
    );
  }
  if (!traslado) return <p className="gen_textoSecundario">Cargando traslado…</p>;

  const lineas = traslado.listaLineas;
  const borrador = traslado.estado === 'borrador';
  const estado = ESTADOS_TRASLADO[traslado.estado];
  const sinExistencia = borrador ? lineas.filter((l) => l.cantidad > l.existencia) : [];
  const valorEstimado = lineas.reduce((s, l) => s + l.cantidad * (l.costoUnitario ?? l.costoPromedio), 0);
  const yaEsta = (p) => !p.controlaCaducidad && lineas.some((l) => l.idProducto === p.id);

  return (
    <div className="pro_pantalla">
      <header className="pro_cabecera">
        <div>
          <h1 className="gen_tituloPagina">
            Traslado <span className="pro_mono ope_folio">{traslado.folio}</span>
          </h1>
          <p className="gen_textoSecundario pro_resumen">
            <span className={`eti_estado ope_estadoEnLinea ${estado.clase}`}>{estado.texto}</span> · {traslado.origen} → {traslado.destino} · Preparó {traslado.usuario} el {formatoFechaHora(traslado.creadoEn)}
            {traslado.enviadoPor && ` · Envió ${traslado.enviadoPor} el ${formatoFechaHora(traslado.fechaEnvio)}`}
            {traslado.recibidoPor && ` · Recibió ${traslado.recibidoPor} el ${formatoFechaHora(traslado.fechaRecepcion)}`}
          </p>
        </div>
        <div className="ope_cabeceraAcciones">
          {editable && (
            <button type="button" className="btn_secundario" onClick={() => setDialogo('borrar')}>
              Borrar borrador
            </button>
          )}
          {puede && enOrigen && (borrador || traslado.estado === 'enviado') && (
            <button type="button" className="btn_secundario" onClick={() => setDialogo('anular')}>
              Anular
            </button>
          )}
          {editable && (
            <button type="button" className="btn_primario" disabled={lineas.length === 0 || Boolean(nuevo) || sinExistencia.length > 0} onClick={() => setDialogo('enviar')}>
              Enviar
            </button>
          )}
          {puede && enDestino && traslado.estado === 'enviado' && (
            <button type="button" className="btn_primario" onClick={() => setDialogo('recibir')}>
              Recibir
            </button>
          )}
        </div>
      </header>

      {aviso && (
        <p className="gen_aviso" role="status">
          {aviso}
        </p>
      )}
      {error && (
        <p className="inp_error" role="alert">
          {error}
        </p>
      )}
      {traslado.estado === 'anulado' && (
        <p className="inp_error" role="status">
          Anulado por {traslado.anuladoPor} el {formatoFechaHora(traslado.anuladoEn)}
          {traslado.motivoAnulacion && `: ${traslado.motivoAnulacion}`}
        </p>
      )}
      {traslado.estado === 'enviado' && !enDestino && <p className="gen_aviso">En camino: lo recibe {traslado.destino} (iniciando sesión en esa sucursal).</p>}
      {borrador && !enOrigen && <p className="gen_aviso">Este traslado sale de «{traslado.origen}»: inicia sesión en esa sucursal para continuarlo.</p>}
      {sinExistencia.length > 0 && <p className="inp_error">Ya no alcanza la existencia de: {sinExistencia.map((l) => nombreCompleto(l)).join(', ')}. Corrige la cantidad para enviarlo.</p>}

      <section className="lay_tarjeta" aria-label="Datos del traslado">
        {editable ? (
          <form className="ope_encabezado" onSubmit={guardarEncabezado} noValidate>
            <label className="inp_campo">
              <span>Hacia</span>
              <select value={encabezado.idDestino} onChange={(e) => setEncabezado((d) => ({ ...d, idDestino: e.target.value }))} disabled={ocupado}>
                {destinos.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.nombre}
                  </option>
                ))}
              </select>
            </label>
            <label className="inp_campo ope_encabezadoNota">
              <span>
                Nota <span className="pro_opcional">(opcional)</span>
              </span>
              <input value={encabezado.observacion} onChange={(e) => setEncabezado((d) => ({ ...d, observacion: e.target.value }))} maxLength={500} disabled={ocupado} />
            </label>
            {encabezadoCambiado && (
              <button type="submit" className="btn_primario" disabled={ocupado}>
                Guardar
              </button>
            )}
            {errorEncabezado && (
              <p className="inp_error ope_encabezadoError" role="alert">
                {errorEncabezado}
              </p>
            )}
          </form>
        ) : (
          <dl className="ope_datosDocumento">
            <div>
              <dt>Ruta</dt>
              <dd>
                {traslado.origen} → {traslado.destino}
              </dd>
            </div>
            <div>
              <dt>Nota</dt>
              <dd>{traslado.observacion || <span className="pro_sinDato">—</span>}</dd>
            </div>
          </dl>
        )}
      </section>

      {editable && (
        <section className="lay_tarjeta ope_agregar" aria-label="Agregar productos">
          {nuevo ? (
            <TrasladoLinea key={nuevo.id} producto={nuevo} alAgregar={agregarLinea} alCancelar={() => setNuevo(null)} />
          ) : (
            <div className="ope_agregarBuscar">
              <BuscarProducto
                ref={buscadorRef}
                buscar={buscar}
                autoFocus
                alElegir={setNuevo}
                detalle={(p) => textoCantidad(p.existencia, p.unidad.codigo)}
                deshabilitado={(p) => (yaEsta(p) ? 'Ya está en el traslado' : !(p.existencia > 0) ? 'Sin existencia' : '')}
              />
            </div>
          )}
          <p className="inp_ayuda">Busca o escanea cada producto e indica cuánto se envía. Sale del inventario al enviarlo.</p>
        </section>
      )}

      <section className="lay_tarjeta" aria-label="Productos del traslado">
        <div className="lay_tarjetaCabecera ope_tarjetaCabecera">
          <h2>Productos</h2>
        </div>
        {lineas.length === 0 ? (
          <p className="lay_tarjetaVacio">{editable ? 'Agrega los productos con el buscador.' : 'El traslado no tiene productos.'}</p>
        ) : (
          <div className="pro_tablaContenedor">
            <table className="tbl_datos pro_tabla ope_lineas">
              <thead>
                <tr>
                  <th scope="col">Producto</th>
                  {borrador && (
                    <th scope="col" className="tbl_numero tbl_ocultarMovil">
                      Hay
                    </th>
                  )}
                  <th scope="col" className="tbl_numero">
                    Cantidad
                  </th>
                  <th scope="col" className="tbl_numero tbl_ocultarMovil">
                    Costo
                  </th>
                  <th scope="col" className="tbl_numero">
                    Valor
                  </th>
                  {editable && (
                    <th scope="col">
                      <span className="gen_soloLectores">Acciones</span>
                    </th>
                  )}
                </tr>
              </thead>
              <tbody>
                {lineas.map((l) => (
                  <FilaLinea key={l.id} linea={l} borrador={borrador} editable={editable} alGuardar={guardarLinea} alQuitar={quitarLinea} />
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <th scope="row" colSpan={borrador ? 3 : 2}>
                    {lineas.length} productos
                  </th>
                  <td className="tbl_ocultarMovil" />
                  <td className="tbl_numero ope_cifra">{formatoDinero(traslado.valor > 0 ? traslado.valor : Math.round(valorEstimado * 100) / 100)}</td>
                  {editable && <td />}
                </tr>
              </tfoot>
            </table>
          </div>
        )}
        {borrador && lineas.length > 0 && <p className="inp_ayuda">El valor es un estimado al costo promedio: al enviarlo se valora con el costo de ese momento.</p>}
      </section>

      <DialogoConfirmar abierto={dialogo === 'enviar'} titulo={`Enviar el traslado ${traslado.folio}`} textoConfirmar="Enviar" ocupado={ocupado} alConfirmar={confirmar} alCancelar={cerrarDialogo}>
        {errorDialogo && (
          <p className="inp_error" role="alert">
            {errorDialogo}
          </p>
        )}
        <p>
          Salen {lineas.length} productos del inventario de {traslado.origen} hacia {traslado.destino}. Allá lo reciben al llegar.
        </p>
        <p className="inp_ayuda">Después no se puede modificar: solo anularlo antes de que lo reciban (la mercadería regresa).</p>
      </DialogoConfirmar>

      <DialogoConfirmar abierto={dialogo === 'recibir'} titulo={`Recibir el traslado ${traslado.folio}`} textoConfirmar="Recibir" ocupado={ocupado} alConfirmar={confirmar} alCancelar={cerrarDialogo}>
        {errorDialogo && (
          <p className="inp_error" role="alert">
            {errorDialogo}
          </p>
        )}
        <p>
          Entran {lineas.length} productos al inventario de {traslado.destino}, con los mismos lotes. Revisa que llegó todo lo de la lista.
        </p>
        <p className="inp_ayuda">Si llegó menos o algo dañado, recíbelo y registra la diferencia con un ajuste de inventario.</p>
      </DialogoConfirmar>

      <DialogoConfirmar abierto={dialogo === 'anular'} titulo={`Anular el traslado ${traslado.folio}`} textoConfirmar="Anular" peligroso ocupado={ocupado} alConfirmar={confirmar} alCancelar={cerrarDialogo}>
        {errorDialogo && (
          <p className="inp_error" role="alert">
            {errorDialogo}
          </p>
        )}
        {traslado.estado === 'enviado' ? (
          <>
            <p>La mercadería regresa al inventario de {traslado.origen} y {traslado.destino} ya no lo podrá recibir.</p>
            <label className="inp_campo">
              <span>¿Por qué se anula?</span>
              <textarea rows={2} value={motivoAnular} onChange={(e) => setMotivoAnular(e.target.value)} maxLength={500} disabled={ocupado} />
            </label>
          </>
        ) : (
          <p>El borrador queda anulado y no se puede continuar. Si solo quieres descartarlo, bórralo.</p>
        )}
      </DialogoConfirmar>

      <DialogoConfirmar abierto={dialogo === 'borrar'} titulo="Borrar el borrador" textoConfirmar="Borrar" peligroso ocupado={ocupado} alConfirmar={confirmar} alCancelar={cerrarDialogo}>
        {errorDialogo && (
          <p className="inp_error" role="alert">
            {errorDialogo}
          </p>
        )}
        <p>
          Se borra el traslado {traslado.folio} con sus {lineas.length} productos. Las existencias no cambian.
        </p>
      </DialogoConfirmar>
    </div>
  );
}

// Una línea del traslado. En borrador la cantidad se corrige en la misma fila (al salir del campo o con Enter).
function FilaLinea({ linea: l, borrador, editable, alGuardar, alQuitar }) {
  const [cantidad, setCantidad] = useState(String(l.cantidad));
  const [previa, setPrevia] = useState(l.cantidad);
  const [error, setError] = useState('');
  const [guardando, setGuardando] = useState(false);
  if (l.cantidad !== previa) {
    setPrevia(l.cantidad);
    setCantidad(String(l.cantidad));
  }

  async function guardar() {
    const n = leerNumero(cantidad);
    if (n === l.cantidad) return setError('');
    const e = errorCantidad(cantidad, l.permiteDecimales, { nombre: 'cuánto se envía' });
    if (e) return setError(e);
    setGuardando(true);
    try {
      await alGuardar(l, n);
      setError('');
    } catch (err) {
      setError(err.detalles?.campos?.cantidad ?? err.message);
    } finally {
      setGuardando(false);
    }
  }

  const nombre = nombreCompleto(l);
  const costo = l.costoUnitario ?? l.costoPromedio;
  const lote = l.controlaCaducidad ? (l.idLote ? textoLote(l) : 'de los que vencen primero') : '';
  return (
    <tr>
      <td>
        <span className="pro_nombre">{nombre}</span>
        <span className="pro_detalle">
          <span className="pro_mono">{l.codigo}</span>
          {lote && ` · ${lote}`}
        </span>
        {error && <span className="inp_errorCampo">{error}</span>}
      </td>
      {borrador && <td className={`tbl_numero tbl_ocultarMovil ${l.cantidad > l.existencia ? 'ope_textoPeligro' : ''}`}>{textoCantidad(l.existencia, l.unidad)}</td>}
      <td className="tbl_numero">
        {editable ? (
          <input
            className="ope_campoTabla"
            inputMode="decimal"
            value={cantidad}
            onChange={(e) => setCantidad(e.target.value)}
            onBlur={guardar}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                e.currentTarget.blur();
              } else if (e.key === 'Escape') {
                setCantidad(String(l.cantidad));
                setError('');
              }
            }}
            disabled={guardando}
            aria-label={`Cantidad que se envía de ${nombre}`}
            aria-invalid={error ? 'true' : undefined}
          />
        ) : (
          textoCantidad(l.cantidad, l.unidad)
        )}
      </td>
      <td className="tbl_numero tbl_ocultarMovil">{costo > 0 ? <span className={l.costoUnitario ? '' : 'gen_textoSecundario'}>{formatoDinero(costo)}</span> : <span className="pro_sinDato">—</span>}</td>
      <td className="tbl_numero ope_cifra">{costo > 0 ? formatoDinero(Math.round(l.cantidad * costo * 100) / 100) : <span className="pro_sinDato">—</span>}</td>
      {editable && (
        <td className="pro_acciones">
          <button type="button" className="btn_secundario pro_boton" onClick={() => alQuitar(l)} disabled={guardando} aria-label={`Quitar ${nombre}`}>
            Quitar
          </button>
        </td>
      )}
    </tr>
  );
}
