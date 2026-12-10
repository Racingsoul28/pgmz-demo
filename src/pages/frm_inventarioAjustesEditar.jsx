import { useCallback, useEffect, useRef, useState } from 'react';
import { useAuth } from '../auth/ctx_auth.jsx';
import { usePestana } from '../components/cmp_pestanas.jsx';
import BuscarProducto from '../components/cmp_buscarProducto.jsx';
import DialogoConfirmar from '../components/cmp_dialogoConfirmar.jsx';
import {
  agregarLineaAjuste,
  anularAjuste,
  aplicarAjuste,
  borrarAjuste,
  buscarProductosInventario,
  editarAjuste,
  editarLineaAjuste,
  limpiarAjuste,
  obtenerAjuste,
  quitarLineaAjuste,
} from '../api/api_inventario.js';
import { formatoDinero, formatoFechaHora } from '../utl_formato.js';
import { emitir } from '../utl_eventos.js';
import { ESTADOS_DOCUMENTO, errorCantidad, esBaja, leerNumero, textoLote, textoMovimiento } from '../utl_inventario.js';
import { nombreCompleto, textoCantidad } from '../utl_productos.js';
import InventarioAjusteLinea from './frm_inventarioAjustesEditarLinea.jsx';
import InventarioAjusteProductos from './frm_inventarioAjustesEditarProductos.jsx';

// Valor de una línea: las entradas a su costo; las salidas al costo promedio (en borrador es un
// estimado: al aplicarlo se valoran al promedio de ese momento).
const valorLinea = (l) => Math.round(l.diferencia * (l.costoUnitario ?? l.costoPromedio) * 100) / 100;

// Pestaña de un ajuste de inventario. En borrador (y en la sucursal de la sesión) se agregan
// productos y se corrigen cantidades; quien tiene inventario.aplicar lo aplica o lo anula.
export default function InventarioAjusteEditar({ idAjuste }) {
  const { usuario, tienePermiso } = useAuth();
  const pestana = usePestana();
  const buscadorRef = useRef(null);
  const [ajuste, setAjuste] = useState(null);
  const [motivos, setMotivos] = useState({});
  const [error, setError] = useState('');
  const [aviso, setAviso] = useState('');
  const [encabezado, setEncabezado] = useState({ motivo: '', observacion: '' });
  const [errorEncabezado, setErrorEncabezado] = useState('');
  const [nuevo, setNuevo] = useState(null); // producto elegido en el buscador
  const [dialogo, setDialogo] = useState(null); // 'aplicar' | 'anular' | 'borrar' | 'limpiar' | 'productos'
  const [motivoAnular, setMotivoAnular] = useState('');
  const [errorDialogo, setErrorDialogo] = useState('');
  const [ocupado, setOcupado] = useState(false);

  const recibir = useCallback((a) => {
    setAjuste(a);
    setEncabezado({ motivo: a.motivo, observacion: a.observacion });
  }, []);

  useEffect(() => {
    let vigente = true;
    obtenerAjuste(idAjuste)
      .then((r) => {
        if (!vigente) return;
        setMotivos(r.motivos);
        recibir(r.ajuste);
      })
      .catch((e) => vigente && setError(e.message));
    return () => {
      vigente = false;
    };
  }, [idAjuste, recibir]);

  const baja = ajuste ? esBaja(ajuste.motivo) : false;
  const nombreMotivo = ajuste ? (motivos[ajuste.motivo]?.nombre ?? ajuste.motivo) : '';
  const enSesion = ajuste?.idSucursal === usuario.sucursal.id;
  const editable = ajuste?.estado === 'borrador' && enSesion && tienePermiso('inventario.ajustes');
  const puedeAplicar = enSesion && tienePermiso('inventario.aplicar');
  const puedeBorrar = editable && (ajuste.idUsuario === usuario.id || tienePermiso('inventario.aplicar'));
  const encabezadoCambiado = ajuste && (encabezado.motivo !== ajuste.motivo || encabezado.observacion.trim() !== ajuste.observacion);

  useEffect(() => {
    if (ajuste) pestana?.ponerTitulo(`Ajuste ${ajuste.folio}`);
  }, [ajuste, pestana]);
  useEffect(() => {
    pestana?.ponerCambiosPendientes(Boolean(encabezadoCambiado || nuevo));
  }, [encabezadoCambiado, nuevo, pestana]);

  // Cambios en las líneas: se avisa a la lista (para el conteo de líneas y el valor)
  const actualizar = (a, texto = '') => {
    recibir(a);
    setAviso(texto);
    setError('');
    emitir('ajusteGuardado', a);
  };

  async function guardarEncabezado(e) {
    e.preventDefault();
    setOcupado(true);
    setErrorEncabezado('');
    try {
      const { ajuste: a } = await editarAjuste(ajuste.id, { motivo: encabezado.motivo, observacion: encabezado.observacion.trim() });
      actualizar(a, 'Datos del ajuste guardados.');
    } catch (err) {
      setErrorEncabezado(err.detalles?.campos?.motivo ?? err.detalles?.campos?.observacion ?? err.message);
    } finally {
      setOcupado(false);
    }
  }

  const buscar = useCallback((q) => buscarProductosInventario(q).then((r) => r.productos), []);

  async function agregarLinea(cuerpo) {
    const { ajuste: a } = await agregarLineaAjuste(ajuste.id, cuerpo);
    setNuevo(null);
    actualizar(a);
    requestAnimationFrame(() => buscadorRef.current?.enfocar());
  }

  async function guardarLinea(linea, cuerpo) {
    const { ajuste: a } = await editarLineaAjuste(ajuste.id, linea.id, cuerpo);
    actualizar(a);
  }

  async function quitarLinea(linea) {
    try {
      const { ajuste: a } = await quitarLineaAjuste(ajuste.id, linea.id);
      actualizar(a, `Se quitó «${nombreCompleto(linea)}».`);
    } catch (err) {
      setError(err.message);
    }
  }

  function cerrarDialogo() {
    setDialogo(null);
    setErrorDialogo('');
    setMotivoAnular('');
  }

  // Aplicar, anular, borrar y limpiar se confirman en un diálogo.
  async function confirmar() {
    setOcupado(true);
    setErrorDialogo('');
    try {
      if (dialogo === 'aplicar') {
        const { ajuste: a } = await aplicarAjuste(ajuste.id);
        actualizar(a, 'Ajuste aplicado: las existencias quedaron actualizadas.');
        emitir('inventarioCambiado');
      } else if (dialogo === 'anular') {
        const estabaAplicado = ajuste.estado === 'aplicado';
        const { ajuste: a } = await anularAjuste(ajuste.id, motivoAnular.trim());
        actualizar(a, estabaAplicado ? 'Ajuste anulado: sus movimientos se revirtieron.' : 'Ajuste anulado.');
        if (estabaAplicado) emitir('inventarioCambiado');
      } else if (dialogo === 'limpiar') {
        const { ajuste: a, quitados } = await limpiarAjuste(ajuste.id);
        actualizar(a, quitados ? `Se quitaron ${quitados} productos sin diferencia.` : 'Todos los productos tienen diferencia.');
      } else if (dialogo === 'borrar') {
        await borrarAjuste(ajuste.id);
        emitir('ajusteGuardado', { id: ajuste.id, borrado: true });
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

  if (error && !ajuste) {
    return (
      <p className="inp_error" role="alert">
        {error}
      </p>
    );
  }
  if (!ajuste) return <p className="gen_textoSecundario">Cargando ajuste…</p>;

  const lineas = ajuste.listaLineas;
  const estado = ESTADOS_DOCUMENTO[ajuste.estado];
  const entradas = lineas.reduce((s, l) => s + Math.max(valorLinea(l), 0), 0);
  const salidas = lineas.reduce((s, l) => s + Math.min(valorLinea(l), 0), 0);
  const conDiferencia = lineas.filter((l) => l.diferencia !== 0).length;
  const sinCosto = lineas.filter((l) => l.diferencia > 0 && !(l.costoUnitario > 0) && !(l.costoPromedio > 0));
  const yaEsta = (p) => !p.controlaCaducidad && lineas.some((l) => l.idProducto === p.id);

  return (
    <div className="pro_pantalla">
      <header className="pro_cabecera">
        <div>
          <h1 className="gen_tituloPagina">
            {nombreMotivo} <span className="pro_mono ope_folio">{ajuste.folio}</span>
          </h1>
          <p className="gen_textoSecundario pro_resumen">
            <span className={`eti_estado ope_estadoEnLinea ${estado.clase}`}>{estado.texto}</span> · {ajuste.sucursal} · Preparó {ajuste.usuario} el {formatoFechaHora(ajuste.fecha)}
            {ajuste.aplicadoPor && ` · Aplicó ${ajuste.aplicadoPor} el ${formatoFechaHora(ajuste.aplicadoEn)}`}
          </p>
        </div>
        <div className="ope_cabeceraAcciones">
          {puedeBorrar && (
            <button type="button" className="btn_secundario" onClick={() => setDialogo('borrar')}>
              Borrar borrador
            </button>
          )}
          {puedeAplicar && ajuste.estado !== 'anulado' && (
            <button type="button" className="btn_secundario" onClick={() => setDialogo('anular')}>
              Anular
            </button>
          )}
          {puedeAplicar && ajuste.estado === 'borrador' && (
            <button type="button" className="btn_primario" disabled={lineas.length === 0 || Boolean(nuevo)} onClick={() => setDialogo('aplicar')}>
              Aplicar ajuste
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
      {ajuste.estado === 'anulado' && (
        <p className="inp_error" role="status">
          Anulado por {ajuste.anuladoPor} el {formatoFechaHora(ajuste.anuladoEn)}
          {ajuste.motivoAnulacion && `: ${ajuste.motivoAnulacion}`}
        </p>
      )}
      {ajuste.estado === 'borrador' && !enSesion && <p className="gen_aviso">Este ajuste es de «{ajuste.sucursal}»: inicia sesión en esa sucursal para continuarlo.</p>}

      <section className="lay_tarjeta" aria-label="Datos del ajuste">
        {editable ? (
          <form className="ope_encabezado" onSubmit={guardarEncabezado} noValidate>
            <label className="inp_campo">
              <span>Motivo</span>
              <select value={encabezado.motivo} onChange={(e) => setEncabezado((d) => ({ ...d, motivo: e.target.value }))} disabled={ocupado}>
                {Object.entries(motivos).map(([clave, m]) => (
                  <option key={clave} value={clave} disabled={lineas.length > 0 && esBaja(clave) !== baja}>
                    {m.nombre}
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
              <dt>Motivo</dt>
              <dd>{nombreMotivo}</dd>
            </div>
            <div>
              <dt>Nota</dt>
              <dd>{ajuste.observacion || <span className="pro_sinDato">—</span>}</dd>
            </div>
          </dl>
        )}
      </section>

      {editable && (
        <section className="lay_tarjeta ope_agregar" aria-label="Agregar productos">
          {nuevo ? (
            <InventarioAjusteLinea key={nuevo.id} producto={nuevo} baja={baja} alAgregar={agregarLinea} alCancelar={() => setNuevo(null)} />
          ) : (
            <div className="ope_agregarBuscar">
              <BuscarProducto
                ref={buscadorRef}
                buscar={buscar}
                autoFocus
                alElegir={setNuevo}
                detalle={(p) => textoCantidad(p.existencia, p.unidad.codigo)}
                deshabilitado={(p) => (yaEsta(p) ? 'Ya está en el ajuste' : '')}
              />
              {!baja && (
                <button type="button" className="btn_secundario" onClick={() => setDialogo('productos')}>
                  Agregar varios…
                </button>
              )}
            </div>
          )}
          <p className="inp_ayuda">{baja ? 'Busca cada producto e indica la cantidad que se da de baja.' : 'Busca o escanea cada producto e indica cuánto hay. La diferencia se calcula al aplicarlo, con la existencia de ese momento.'}</p>
        </section>
      )}

      <section className="lay_tarjeta" aria-label="Productos del ajuste">
        <div className="lay_tarjetaCabecera ope_tarjetaCabecera">
          <h2>Productos</h2>
          {editable && conDiferencia < lineas.length && !baja && (
            <button type="button" className="btn_secundario pro_boton" onClick={() => setDialogo('limpiar')}>
              Quitar los que no tienen diferencia
            </button>
          )}
        </div>
        {lineas.length === 0 ? (
          <p className="lay_tarjetaVacio">{editable ? 'Agrega los productos con el buscador.' : 'El ajuste no tiene productos.'}</p>
        ) : (
          <div className="pro_tablaContenedor">
            <table className="tbl_datos pro_tabla ope_lineas">
              <thead>
                <tr>
                  <th scope="col">Producto</th>
                  <th scope="col" className="tbl_numero">
                    Sistema
                  </th>
                  <th scope="col" className="tbl_numero">
                    {baja ? 'Baja' : 'Contado'}
                  </th>
                  <th scope="col" className="tbl_numero">
                    Diferencia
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
                  <FilaLinea key={l.id} linea={l} baja={baja} editable={editable} borrador={ajuste.estado === 'borrador'} alGuardar={guardarLinea} alQuitar={quitarLinea} />
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <th scope="row" colSpan={3}>
                    {lineas.length} productos · {conDiferencia} con diferencia
                  </th>
                  <td colSpan={2} className="tbl_numero tbl_ocultarMovil gen_textoSecundario">
                    {entradas > 0 && `Entra ${formatoDinero(entradas)}`}
                    {entradas > 0 && salidas < 0 && ' · '}
                    {salidas < 0 && `Sale ${formatoDinero(-salidas)}`}
                  </td>
                  <td className={`tbl_numero ope_cifra ${entradas + salidas < 0 ? 'ope_textoPeligro' : ''}`}>{formatoDinero(entradas + salidas)}</td>
                  {editable && <td />}
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </section>

      <InventarioAjusteProductos
        abierto={dialogo === 'productos'}
        idAjuste={ajuste.id}
        inicial={ajuste.motivo === 'inicial'}
        alGuardar={({ ajuste: a, agregados }) => {
          setDialogo(null);
          actualizar(a, agregados ? `Se agregaron ${agregados} productos: escribe lo contado en cada uno.` : 'No había productos que agregar con esos filtros.');
        }}
        alCerrar={() => setDialogo(null)}
      />

      <DialogoConfirmar
        abierto={dialogo === 'aplicar'}
        titulo={`Aplicar el ajuste ${ajuste.folio}`}
        textoConfirmar="Aplicar"
        ocupado={ocupado}
        alConfirmar={confirmar}
        alCancelar={cerrarDialogo}
      >
        {errorDialogo && (
          <p className="inp_error" role="alert">
            {errorDialogo}
          </p>
        )}
        <p>
          Las existencias de {ajuste.sucursal} se actualizan con {lineas.length} productos{baja ? ' dados de baja' : ''}. {!baja && 'La diferencia se calcula con la existencia de este momento.'}
        </p>
        {sinCosto.length > 0 && <p className="ope_textoAlerta">Falta el costo de: {sinCosto.map((l) => nombreCompleto(l)).join(', ')}.</p>}
        <p className="inp_ayuda">Después no se puede modificar: solo anularlo (sus movimientos se revierten).</p>
      </DialogoConfirmar>

      <DialogoConfirmar
        abierto={dialogo === 'anular'}
        titulo={`Anular el ajuste ${ajuste.folio}`}
        textoConfirmar="Anular"
        peligroso
        ocupado={ocupado}
        alConfirmar={confirmar}
        alCancelar={cerrarDialogo}
      >
        {errorDialogo && (
          <p className="inp_error" role="alert">
            {errorDialogo}
          </p>
        )}
        {ajuste.estado === 'aplicado' ? (
          <>
            <p>Se revierten sus movimientos: las existencias vuelven a como estaban antes de este ajuste.</p>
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
          Se borra el ajuste {ajuste.folio} con sus {lineas.length} productos. Las existencias no cambian.
        </p>
      </DialogoConfirmar>

      <DialogoConfirmar abierto={dialogo === 'limpiar'} titulo="Quitar productos sin diferencia" textoConfirmar="Quitar" ocupado={ocupado} alConfirmar={confirmar} alCancelar={cerrarDialogo}>
        {errorDialogo && (
          <p className="inp_error" role="alert">
            {errorDialogo}
          </p>
        )}
        <p>Se quitan {lineas.length - conDiferencia} productos cuyo conteo coincide con el sistema. Quedan los que tienen diferencia.</p>
      </DialogoConfirmar>
    </div>
  );
}

// Una línea del ajuste. En borrador, la cantidad (y el costo si entra) se corrigen en la misma fila:
// se guardan al salir del campo o con Enter.
function FilaLinea({ linea: l, baja, editable, borrador, alGuardar, alQuitar }) {
  const valorCantidad = baja ? l.existenciaSistema - l.existenciaFisica : l.existenciaFisica;
  const [cantidad, setCantidad] = useState(String(valorCantidad));
  const [costo, setCosto] = useState(l.costoUnitario != null ? String(l.costoUnitario) : '');
  const [error, setError] = useState('');
  const [guardando, setGuardando] = useState(false);

  useEffect(() => {
    setCantidad(String(baja ? l.existenciaSistema - l.existenciaFisica : l.existenciaFisica));
    setCosto(l.costoUnitario != null ? String(l.costoUnitario) : '');
  }, [l.existenciaFisica, l.existenciaSistema, l.costoUnitario, baja]);

  const n = leerNumero(cantidad);
  const fisica = baja ? l.existenciaSistema - n : n;
  const diferencia = n === null || Number.isNaN(n) ? l.diferencia : fisica - l.existenciaSistema;
  const entra = diferencia > 0;
  const lote = l.controlaCaducidad ? textoLote(l) : '';

  async function guardar() {
    const c = leerNumero(costo);
    const cambioCantidad = n !== valorCantidad;
    const cambioCosto = entra && c !== (l.costoUnitario ?? null);
    if (!cambioCantidad && !cambioCosto) return setError('');
    const e = errorCantidad(cantidad, l.permiteDecimales, { permitirCero: !baja, nombre: baja ? 'la cantidad' : 'cuánto hay' });
    if (e) return setError(e);
    if (c !== null && (Number.isNaN(c) || c < 0)) return setError('Costo inválido.');
    setGuardando(true);
    try {
      await alGuardar(l, { [baja ? 'cantidad' : 'existenciaFisica']: n, ...(entra && c !== null ? { costoUnitario: c } : {}) });
      setError('');
    } catch (err) {
      const campos = err.detalles?.campos ?? {};
      setError(campos.cantidad ?? campos.existenciaFisica ?? campos.costoUnitario ?? err.message);
    } finally {
      setGuardando(false);
    }
  }

  const teclas = (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      e.currentTarget.blur();
    } else if (e.key === 'Escape') {
      setCantidad(String(valorCantidad));
      setCosto(l.costoUnitario != null ? String(l.costoUnitario) : '');
      setError('');
    }
  };
  const nombre = nombreCompleto(l);
  const faltaCosto = borrador && entra && !(leerNumero(costo) > 0) && !(l.costoPromedio > 0);

  return (
    <tr className={diferencia === 0 && borrador ? 'ope_filaSinDiferencia' : undefined}>
      <td>
        <span className="pro_nombre">{nombre}</span>
        <span className="pro_detalle">
          <span className="pro_mono">{l.codigo}</span>
          {lote && ` · ${lote}`}
          {borrador && l.controlaCaducidad && !l.idLote && ' · lote nuevo'}
        </span>
        {error && <span className="inp_errorCampo">{error}</span>}
      </td>
      <td className="tbl_numero">{textoCantidad(l.existenciaSistema, l.unidad)}</td>
      <td className="tbl_numero">
        {editable ? (
          <input
            className="ope_campoTabla"
            inputMode="decimal"
            value={cantidad}
            onChange={(e) => setCantidad(e.target.value)}
            onBlur={guardar}
            onKeyDown={teclas}
            disabled={guardando}
            aria-label={`${baja ? 'Cantidad a dar de baja' : 'Cantidad contada'} de ${nombre}`}
            aria-invalid={error ? 'true' : undefined}
          />
        ) : (
          textoCantidad(valorCantidad, l.unidad)
        )}
      </td>
      <td className={`tbl_numero ope_cifra ${diferencia < 0 ? 'ope_textoPeligro' : diferencia > 0 ? 'ope_textoOk' : ''}`}>{diferencia === 0 ? '—' : textoMovimiento(diferencia, l.unidad)}</td>
      <td className="tbl_numero tbl_ocultarMovil">
        {editable && entra ? (
          <input
            className="ope_campoTabla"
            inputMode="decimal"
            value={costo}
            placeholder={l.costoPromedio > 0 ? String(l.costoPromedio) : 'Falta'}
            onChange={(e) => setCosto(e.target.value)}
            onBlur={guardar}
            onKeyDown={teclas}
            disabled={guardando}
            aria-label={`Costo unitario sin ISV de ${nombre}`}
            aria-invalid={faltaCosto ? 'true' : undefined}
          />
        ) : l.costoUnitario != null ? (
          formatoDinero(l.costoUnitario)
        ) : l.costoPromedio > 0 && diferencia !== 0 ? (
          <span className="gen_textoSecundario">{formatoDinero(l.costoPromedio)}</span>
        ) : (
          <span className="pro_sinDato">—</span>
        )}
      </td>
      <td className={`tbl_numero ${valorLinea({ ...l, diferencia }) < 0 ? 'ope_textoPeligro' : ''}`}>{diferencia === 0 ? <span className="pro_sinDato">—</span> : formatoDinero(valorLinea({ ...l, diferencia, costoUnitario: leerNumero(costo) || l.costoUnitario }))}</td>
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
