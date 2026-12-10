import { useEffect, useId, useRef, useState } from 'react';
import { formatoDinero, hoyIso } from '../utl_formato.js';
import { importe, OPCIONES_ISV } from '../utl_compras.js';
import { errorCantidad, leerNumero } from '../utl_inventario.js';
import { nombreCompleto, textoCantidad } from '../utl_productos.js';

// Producto elegido en el buscador, antes de agregarlo a la compra: cantidad, costo sin ISV,
// descuento, el ISV con que viene en la factura (el del producto, o el de la última compra a este
// proveedor) y, si controla caducidad, la fecha y el nº de lote.
// Si se leyó el código de barras de una caja (factor > 1), la cantidad y el costo se escriben por
// caja y se guardan por unidad.
// alAgregar(datos) → Promise; si falla con campos, se marcan aquí.
export default function CompraLinea({ producto, compra, alAgregar, alCancelar }) {
  const id = useId();
  const cantidadRef = useRef(null);
  const unidad = producto.unidad;
  const enLempiras = compra.monedaPrincipal;
  const [porCaja, setPorCaja] = useState(producto.factor > 1);
  const factor = porCaja ? producto.factor : 1;
  const costoSugerido = enLempiras && producto.ultimoCosto > 0 ? String(Math.round(producto.ultimoCosto * factor * 10000) / 10000) : '';
  const isvInicial = producto.isvAnterior ?? producto.impuesto.porcentaje;
  const [datos, setDatos] = useState({ cantidad: '', costo: costoSugerido, descuento: '', fechaCaducidad: '', numeroLote: '', isv: String(isvInicial) });
  const [errores, setErrores] = useState({});
  const [error, setError] = useState('');
  const [guardando, setGuardando] = useState(false);

  useEffect(() => {
    requestAnimationFrame(() => cantidadRef.current?.focus());
  }, []);

  const cambiar = (campo) => (e) => {
    setDatos((d) => ({ ...d, [campo]: e.target.value }));
    setErrores((x) => ({ ...x, [campo]: '' }));
  };
  const cambiarModo = (caja) => {
    // Al pasar de caja a unidad (o al revés) se convierte el costo ya escrito
    const c = leerNumero(datos.costo);
    if (c > 0) setDatos((d) => ({ ...d, costo: String(Math.round((caja ? c * producto.factor : c / producto.factor) * 10000) / 10000) }));
    setPorCaja(caja);
  };

  const cantidad = leerNumero(datos.cantidad);
  const costo = leerNumero(datos.costo);
  const descuento = leerNumero(datos.descuento) ?? 0;
  const base = cantidad > 0 && costo >= 0 ? Math.round((cantidad * costo - descuento) * 100) / 100 : null;
  const isv = base !== null ? Math.round((base * Number(datos.isv)) / 100 * 100) / 100 : null;

  function validar() {
    const x = {};
    x.cantidad = errorCantidad(datos.cantidad, porCaja || unidad.permiteDecimales, { nombre: 'la cantidad' });
    if (!x.cantidad && !porCaja && !unidad.permiteDecimales && !Number.isInteger(cantidad)) x.cantidad = 'Esta unidad no admite decimales.';
    if (!x.cantidad && porCaja && !Number.isInteger(Math.round(cantidad * producto.factor * 1000) / 1000) && !unidad.permiteDecimales) x.cantidad = 'Las cajas deben dar unidades enteras.';
    if (costo === null || Number.isNaN(costo) || costo < 0) x.costo = 'Indica el costo sin ISV.';
    if (Number.isNaN(descuento) || descuento < 0) x.descuento = 'Un descuento de 0 o más.';
    else if (base !== null && base < 0) x.descuento = 'No puede pasar del importe.';
    if (producto.controlaCaducidad && !datos.fechaCaducidad) x.fechaCaducidad = 'Indica la fecha de caducidad.';
    if (datos.numeroLote.trim().length > 40) x.numeroLote = 'Hasta 40 caracteres.';
    return Object.fromEntries(Object.entries(x).filter(([, v]) => v));
  }

  async function agregar(e) {
    e.preventDefault();
    const x = validar();
    setErrores(x);
    if (Object.keys(x).length) return;
    const cuerpo = {
      idProducto: producto.id,
      cantidad: Math.round(cantidad * factor * 1000) / 1000,
      costoUnitario: Math.round((costo / factor) * 10000) / 10000,
      descuento,
      porcentajeImpuesto: Number(datos.isv),
    };
    if (producto.controlaCaducidad) Object.assign(cuerpo, { fechaCaducidad: datos.fechaCaducidad, numeroLote: datos.numeroLote.trim() });
    setGuardando(true);
    setError('');
    try {
      await alAgregar(cuerpo);
    } catch (err) {
      const campos = err.detalles?.campos ?? {};
      const marcados = Object.fromEntries(
        Object.entries({ cantidad: campos.cantidad, costo: campos.costoUnitario, descuento: campos.descuento, fechaCaducidad: campos.fechaCaducidad, numeroLote: campos.numeroLote, isv: campos.porcentajeImpuesto }).filter(([, v]) => v),
      );
      setErrores(marcados);
      setError(Object.keys(marcados).length ? '' : (campos.idProducto ?? err.message));
      setGuardando(false);
    }
  }

  const errorDe = (campo) => (errores[campo] ? { 'aria-invalid': 'true', 'aria-describedby': `${id}-${campo}` } : {});
  const mensaje = (campo) =>
    errores[campo] && (
      <span id={`${id}-${campo}`} className="inp_errorCampo">
        {errores[campo]}
      </span>
    );
  const nombreUnidad = porCaja ? `cajas de ${producto.factor}` : unidad.codigo;

  return (
    <form className="ope_nueva" onSubmit={agregar} noValidate aria-label={`Agregar ${nombreCompleto(producto)}`}>
      <div className="ope_nuevaProducto">
        <span className="pro_nombre">{nombreCompleto(producto)}</span>
        <span className="pro_detalle">
          <span className="pro_mono">{producto.codigo}</span>
          {producto.marca && ` · ${producto.marca}`} · Hay {textoCantidad(producto.existencia, unidad.codigo)} · se vende con {producto.impuesto.porcentaje > 0 ? `ISV ${producto.impuesto.porcentaje} %` : 'ISV exento'}
          {producto.ultimoCosto > 0 ? ` · último costo con este proveedor ${formatoDinero(producto.ultimoCosto)}` : producto.costoPromedio > 0 ? ` · costo promedio ${formatoDinero(producto.costoPromedio)}` : ''}
          {!producto.surte && ' · todavía no está en la lista de este proveedor (se agrega al recibir)'}
        </span>
      </div>
      {error && (
        <p className="inp_error" role="alert">
          {error}
        </p>
      )}
      {producto.factor > 1 && (
        <div className="ope_modo" role="radiogroup" aria-label="Cómo se escribe la cantidad">
          <label className="pro_casilla">
            <input type="radio" name={`${id}-modo`} checked={porCaja} onChange={() => cambiarModo(true)} disabled={guardando} />
            <span>Por caja de {producto.factor}</span>
          </label>
          <label className="pro_casilla">
            <input type="radio" name={`${id}-modo`} checked={!porCaja} onChange={() => cambiarModo(false)} disabled={guardando} />
            <span>Por {unidad.nombre.toLowerCase()}</span>
          </label>
        </div>
      )}
      <div className="ope_nuevaCampos">
        <label className="inp_campo ope_campoCantidad">
          <span>Cantidad ({nombreUnidad})</span>
          <input ref={cantidadRef} inputMode="decimal" value={datos.cantidad} onChange={cambiar('cantidad')} disabled={guardando} autoComplete="off" {...errorDe('cantidad')} />
          {mensaje('cantidad') || (porCaja && cantidad > 0 && <span className="inp_ayuda">= {textoCantidad(cantidad * producto.factor, unidad.codigo)}</span>)}
        </label>
        <label className="inp_campo ope_campoCantidad">
          <span>Costo {porCaja ? 'por caja' : 'unitario'} sin ISV</span>
          <input inputMode="decimal" value={datos.costo} onChange={cambiar('costo')} disabled={guardando} autoComplete="off" {...errorDe('costo')} />
          {mensaje('costo') || (!enLempiras && <span className="inp_ayuda">En {compra.moneda}</span>)}
        </label>
        <label className="inp_campo ope_campoCantidad">
          <span>
            Descuento <span className="pro_opcional">(opcional)</span>
          </span>
          <input inputMode="decimal" value={datos.descuento} onChange={cambiar('descuento')} disabled={guardando} autoComplete="off" placeholder="0.00" {...errorDe('descuento')} />
          {mensaje('descuento') || <span className="inp_ayuda">De toda la línea</span>}
        </label>
        <label className="inp_campo ope_campoCantidad">
          <span>ISV en la factura</span>
          <select value={datos.isv} onChange={cambiar('isv')} disabled={guardando} {...errorDe('isv')}>
            {OPCIONES_ISV.map((o) => (
              <option key={o.valor} value={o.valor}>
                {o.nombre}
              </option>
            ))}
          </select>
          {mensaje('isv') ||
            (producto.isvAnterior !== null && producto.isvAnterior !== undefined && producto.isvAnterior !== producto.impuesto.porcentaje && Number(datos.isv) === producto.isvAnterior && (
              <span className="inp_ayuda">Como en la última compra</span>
            ))}
        </label>
        {producto.controlaCaducidad && (
          <>
            <label className="inp_campo ope_campoFecha">
              <span>Vence el</span>
              <input type="date" value={datos.fechaCaducidad} onChange={cambiar('fechaCaducidad')} disabled={guardando} {...errorDe('fechaCaducidad')} />
              {mensaje('fechaCaducidad') || (datos.fechaCaducidad && datos.fechaCaducidad < hoyIso() && <span className="inp_ayuda ope_textoAlerta">Ya venció.</span>)}
            </label>
            <label className="inp_campo ope_campoCorto">
              <span>
                Nº de lote <span className="pro_opcional">(opcional)</span>
              </span>
              <input value={datos.numeroLote} onChange={cambiar('numeroLote')} maxLength={40} disabled={guardando} {...errorDe('numeroLote')} />
              {mensaje('numeroLote')}
            </label>
          </>
        )}
        <div className="ope_nuevaTotal" aria-live="polite">
          <span className="gen_textoSecundario">Total con ISV</span>
          <span className="ope_cifra pro_nombre">{base !== null && base >= 0 ? importe(base + isv, compra) : '—'}</span>
        </div>
        <div className="ope_nuevaAcciones">
          <button type="button" className="btn_secundario" onClick={alCancelar} disabled={guardando}>
            Cancelar
          </button>
          <button type="submit" className="btn_primario" disabled={guardando}>
            {guardando ? 'Agregando…' : 'Agregar'}
          </button>
        </div>
      </div>
    </form>
  );
}
