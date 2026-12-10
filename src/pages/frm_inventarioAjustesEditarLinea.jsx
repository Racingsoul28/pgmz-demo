import { useEffect, useId, useRef, useState } from 'react';
import { lotesParaAjuste } from '../api/api_inventario.js';
import { formatoDinero, hoyIso } from '../utl_formato.js';
import { errorCantidad, leerNumero, textoLote, textoVencimiento } from '../utl_inventario.js';
import { nombreCompleto, textoCantidad } from '../utl_productos.js';

// Producto elegido en el buscador, antes de agregarlo al ajuste.
//   Conteo: cuánto hay (y el costo si entra y el producto todavía no tiene costo).
//   Baja: cuánto se da de baja.
//   Con caducidad: el lote (en conteos también uno nuevo: fecha de caducidad y nº de lote).
// alAgregar(datos) → Promise; si falla con campos, se marcan aquí.
export default function InventarioAjusteLinea({ producto, baja, alAgregar, alCancelar }) {
  const id = useId();
  const cantidadRef = useRef(null);
  const conLotes = producto.controlaCaducidad;
  const unidad = producto.unidad;
  const [lotes, setLotes] = useState(conLotes ? null : []);
  const [datos, setDatos] = useState({ idLote: '', fechaCaducidad: '', numeroLote: '', cantidad: '', costo: '' });
  const [errores, setErrores] = useState({});
  const [error, setError] = useState('');
  const [guardando, setGuardando] = useState(false);

  useEffect(() => {
    if (!conLotes) return;
    let vigente = true;
    lotesParaAjuste(producto.id)
      .then(({ lotes: l }) => {
        if (!vigente) return;
        setLotes(l);
        // Baja: se propone el lote que vence primero; conteo sin lotes: lote nuevo.
        setDatos((d) => ({ ...d, idLote: l.length ? String(l[0].id) : baja ? '' : 'nuevo' }));
      })
      .catch((e) => vigente && setError(e.message));
    return () => {
      vigente = false;
    };
  }, [producto.id, conLotes, baja]);

  useEffect(() => {
    if (lotes) requestAnimationFrame(() => cantidadRef.current?.focus());
  }, [lotes]);

  const lote = lotes?.find((l) => String(l.id) === datos.idLote);
  const loteNuevo = datos.idLote === 'nuevo';
  // Lo que dice el sistema de lo elegido (en un lote nuevo, 0)
  const sistema = conLotes ? (lote?.existencia ?? 0) : producto.existencia;
  const cantidad = leerNumero(datos.cantidad);
  const entra = !baja && cantidad !== null && !Number.isNaN(cantidad) && cantidad > sistema;
  const sinCosto = !(producto.costoPromedio > 0);
  const cambiar = (campo) => (e) => {
    setDatos((d) => ({ ...d, [campo]: e.target.value }));
    setErrores((x) => ({ ...x, [campo]: '' }));
  };

  function validar() {
    const x = {};
    if (conLotes) {
      if (!datos.idLote) x.idLote = baja ? 'Elige el lote del que se da de baja.' : 'Elige el lote o indica uno nuevo.';
      if (loteNuevo && !datos.fechaCaducidad) x.fechaCaducidad = 'Indica la fecha de caducidad.';
      if (loteNuevo && datos.numeroLote.trim().length > 40) x.numeroLote = 'Hasta 40 caracteres.';
    }
    x.cantidad = errorCantidad(datos.cantidad, unidad.permiteDecimales, { permitirCero: !baja, nombre: baja ? 'cuánto se da de baja' : 'cuánto hay' });
    if (!x.cantidad && baja && cantidad > sistema) x.cantidad = `Solo hay ${textoCantidad(sistema, unidad.codigo)}${conLotes ? ' en ese lote' : ''}.`;
    const costo = leerNumero(datos.costo);
    if (costo !== null && (Number.isNaN(costo) || costo < 0)) x.costo = 'Un costo de 0 o más.';
    else if (entra && sinCosto && !(costo > 0)) x.costo = 'Indica el costo sin ISV: el producto todavía no tiene costo.';
    return Object.fromEntries(Object.entries(x).filter(([, v]) => v));
  }

  async function agregar(e) {
    e.preventDefault();
    const x = validar();
    setErrores(x);
    if (Object.keys(x).length) return;
    const cuerpo = { idProducto: producto.id };
    if (conLotes && loteNuevo) Object.assign(cuerpo, { fechaCaducidad: datos.fechaCaducidad, numeroLote: datos.numeroLote.trim() });
    else if (conLotes) cuerpo.idLote = Number(datos.idLote);
    if (baja) cuerpo.cantidad = cantidad;
    else cuerpo.existenciaFisica = cantidad;
    if (entra && leerNumero(datos.costo) !== null) cuerpo.costoUnitario = leerNumero(datos.costo);
    setGuardando(true);
    setError('');
    try {
      await alAgregar(cuerpo);
    } catch (err) {
      const campos = err.detalles?.campos ?? {};
      const traducidos = { idLote: campos.idLote, fechaCaducidad: campos.fechaCaducidad, numeroLote: campos.numeroLote, cantidad: campos.cantidad ?? campos.existenciaFisica, costo: campos.costoUnitario };
      const marcados = Object.fromEntries(Object.entries(traducidos).filter(([, v]) => v));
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

  return (
    <form className="ope_nueva" onSubmit={agregar} noValidate aria-label={`Agregar ${nombreCompleto(producto)}`}>
      <div className="ope_nuevaProducto">
        <span className="pro_nombre">{nombreCompleto(producto)}</span>
        <span className="pro_detalle">
          <span className="pro_mono">{producto.codigo}</span>
          {producto.marca && ` · ${producto.marca}`} · El sistema dice {textoCantidad(producto.existencia, unidad.codigo)}
          {producto.costoPromedio > 0 ? ` · costo promedio ${formatoDinero(producto.costoPromedio)}` : ' · sin costo todavía'}
        </span>
      </div>
      {error && (
        <p className="inp_error" role="alert">
          {error}
        </p>
      )}
      {conLotes && lotes === null && !error && <p className="gen_textoSecundario">Cargando lotes…</p>}
      {lotes && (
        <div className="ope_nuevaCampos">
          {conLotes && (
            <label className="inp_campo ope_campoLote">
              <span>Lote</span>
              <select value={datos.idLote} onChange={cambiar('idLote')} disabled={guardando} {...errorDe('idLote')}>
                {baja && lotes.length === 0 && <option value="">No hay lotes con existencia</option>}
                {lotes.map((l) => (
                  <option key={l.id} value={l.id}>
                    {textoLote(l) || `Lote #${l.id}`} · {textoCantidad(l.existencia, unidad.codigo)} · {textoVencimiento(l.diasParaVencer)}
                  </option>
                ))}
                {!baja && <option value="nuevo">Lote nuevo (no registrado)</option>}
              </select>
              {mensaje('idLote')}
            </label>
          )}
          {loteNuevo && (
            <>
              <label className="inp_campo ope_campoFecha">
                <span>Vence el</span>
                <input type="date" value={datos.fechaCaducidad} onChange={cambiar('fechaCaducidad')} disabled={guardando} {...errorDe('fechaCaducidad')} />
                {datos.fechaCaducidad && datos.fechaCaducidad < hoyIso() && <span className="inp_ayuda ope_textoAlerta">Ya venció.</span>}
                {mensaje('fechaCaducidad')}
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
          <label className="inp_campo ope_campoCantidad">
            <span>
              {baja ? 'Dar de baja' : '¿Cuánto hay?'} ({unidad.codigo})
            </span>
            <input ref={cantidadRef} inputMode="decimal" value={datos.cantidad} onChange={cambiar('cantidad')} disabled={guardando} autoComplete="off" {...errorDe('cantidad')} />
            {mensaje('cantidad') || (conLotes && !loteNuevo && lote && <span className="inp_ayuda">En el lote: {textoCantidad(sistema, unidad.codigo)}</span>)}
          </label>
          {!baja && (entra || sinCosto) && (
            <label className="inp_campo ope_campoCantidad">
              <span>
                Costo sin ISV {!sinCosto && <span className="pro_opcional">(opcional)</span>}
              </span>
              <input inputMode="decimal" value={datos.costo} onChange={cambiar('costo')} disabled={guardando} placeholder={sinCosto ? '' : String(producto.costoPromedio)} autoComplete="off" {...errorDe('costo')} />
              {mensaje('costo') || (!sinCosto && <span className="inp_ayuda">Vacío: costo promedio.</span>)}
            </label>
          )}
          <div className="ope_nuevaAcciones">
            <button type="button" className="btn_secundario" onClick={alCancelar} disabled={guardando}>
              Cancelar
            </button>
            <button type="submit" className="btn_primario" disabled={guardando || (baja && conLotes && lotes.length === 0)}>
              {guardando ? 'Agregando…' : 'Agregar'}
            </button>
          </div>
        </div>
      )}
    </form>
  );
}
