import { useId, useState } from 'react';
import { obtenerProducto } from '../api/api_productos.js';
import { guardarPrecios } from '../api/api_productosPrecios.js';
import { formatoDinero, formatoFechaHora } from '../utl_formato.js';
import { margen, textoMargen, validarPrecio } from '../utl_productos.js';

// Tarjeta «Precios de venta» de la pestaña de un producto (frm_productosEditar).
// Precio vigente en cada sucursal; con productos.precios se cambia al momento (queda en el historial).
//   producto  → con listaPrecios, historialPrecios e impuesto
//   editable  → con productos.precios (y el producto activo)
//   alGuardar(producto actualizado, texto del aviso)
export default function ProductoPrecios({ producto, editable, alGuardar }) {
  const id = useId();
  const [editando, setEditando] = useState(null); // { idSucursal, texto, anterior }
  const [error, setError] = useState('');
  const [verHistorial, setVerHistorial] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const porcentaje = producto.impuesto.porcentaje;

  async function guardar(p) {
    const texto = editando.texto.trim().replace(',', '.');
    const problema = validarPrecio(texto);
    if (problema) return setError(problema);
    if (Number(texto) === p.precio) return setEditando(null);
    setOcupado(true);
    setError('');
    try {
      await guardarPrecios(p.idSucursal, [{ idProducto: producto.id, precio: texto, anterior: editando.anterior }]);
      const actualizado = await obtenerProducto(producto.id);
      setEditando(null);
      alGuardar(actualizado, `Nuevo precio en ${p.sucursal}: ${formatoDinero(Number(texto))}.`);
    } catch (err) {
      setError(err.detalles?.campos?.[producto.id] ?? err.message);
      if (err.codigo === 'conflicto') {
        // Otro lo cambió: se muestra el precio actual para decidir de nuevo.
        obtenerProducto(producto.id).then((a) => alGuardar(a, '')).catch(() => {});
        setEditando(null);
      }
    } finally {
      setOcupado(false);
    }
  }

  return (
    <section className="lay_tarjeta" aria-labelledby={`${id}-titulo`}>
      <div className="lay_tarjetaCabecera">
        <h2 id={`${id}-titulo`}>Precios de venta</h2>
        <p>Por sucursal, ISV incluido.</p>
      </div>
      {error && (
        <p className="inp_error pro_mensajeTarjeta" role="alert">
          {error}
        </p>
      )}
      <ul className="pro_listaSimple">
        {producto.listaPrecios.map((p) => {
          const m = margen(p.precio, p.costoPromedio, porcentaje);
          const enEdicion = editando?.idSucursal === p.idSucursal;
          return (
            <li key={p.idSucursal} className={p.activo ? undefined : 'pro_itemInactivo'}>
              <span className="pro_codigoDatos">
                <span className="pro_nombre">
                  {p.sucursal}
                  {!p.activo && ' (inactiva)'}
                </span>
                <span className="pro_detalle">
                  {p.precio !== null
                    ? `Desde el ${formatoFechaHora(p.vigenteDesde)}${p.registradoPor ? ` · ${p.registradoPor}` : ''}`
                    : 'No se puede vender en esta sucursal hasta registrar su precio.'}
                  {m !== null && ` · Margen ${textoMargen(m)}`}
                </span>
              </span>
              {enEdicion ? (
                <span className="pro_factorEdicion">
                  <label className="inp_campo">
                    <span className="gen_soloLectores">Nuevo precio en {p.sucursal}</span>
                    <input
                      value={editando.texto}
                      onChange={(e) => {
                        setEditando((x) => ({ ...x, texto: e.target.value }));
                        setError('');
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') guardar(p);
                        if (e.key === 'Escape') setEditando(null);
                      }}
                      inputMode="decimal"
                      maxLength={12}
                      autoFocus
                      disabled={ocupado}
                      placeholder="0.00"
                      aria-invalid={error ? 'true' : undefined}
                    />
                  </label>
                  <button type="button" className="btn_secundario pro_boton" onClick={() => guardar(p)} disabled={ocupado}>
                    {ocupado ? 'Guardando…' : 'Guardar'}
                  </button>
                  <button type="button" className="btn_enlace" onClick={() => setEditando(null)} disabled={ocupado}>
                    Cancelar
                  </button>
                </span>
              ) : (
                <span className="pro_codigoAcciones">
                  <span className="pro_precio">{p.precio !== null ? formatoDinero(p.precio) : <span className="pro_sinDato">Sin precio</span>}</span>
                  {editable && p.activo && (
                    <button
                      type="button"
                      className="btn_enlace"
                      onClick={() => {
                        setError('');
                        setEditando({ idSucursal: p.idSucursal, texto: p.precio !== null ? p.precio.toFixed(2) : '', anterior: p.precio });
                      }}
                      aria-label={`${p.precio !== null ? 'Cambiar' : 'Registrar'} el precio en ${p.sucursal}`}
                    >
                      {p.precio !== null ? 'Cambiar' : 'Registrar'}
                    </button>
                  )}
                </span>
              )}
            </li>
          );
        })}
      </ul>

      {producto.historialPrecios.length > 0 && (
        <div className="pro_historial">
          <button type="button" className="btn_enlace" aria-expanded={verHistorial} onClick={() => setVerHistorial((v) => !v)}>
            {verHistorial ? 'Ocultar historial' : `Ver historial (${producto.historialPrecios.length})`}
          </button>
          {verHistorial && (
            <table className="tbl_datos pro_tablaHistorial">
              <thead>
                <tr>
                  <th scope="col">Desde</th>
                  <th scope="col">Sucursal</th>
                  <th scope="col" className="tbl_numero">
                    Precio
                  </th>
                </tr>
              </thead>
              <tbody>
                {producto.historialPrecios.map((h) => (
                  <tr key={h.id} className={h.vigenteHasta ? 'pro_filaInactiva' : undefined}>
                    <td>
                      {formatoFechaHora(h.vigenteDesde)}
                      <span className="pro_detalle">{h.registradoPor ?? ''}</span>
                    </td>
                    <td>{h.sucursal}</td>
                    <td className="tbl_numero">
                      {formatoDinero(h.precio)}
                      <span className="pro_detalle">{h.vigenteHasta ? 'Anterior' : 'Vigente'}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}
    </section>
  );
}
