import { useEffect, useId, useRef, useState } from 'react';
import { crearCompra } from '../api/api_compras.js';

// Ventana para empezar una compra: se elige el proveedor y se abre su pestaña, donde se completan
// la factura, la condición de pago y los productos. Se registra en la sucursal de la sesión.
//   proveedores → activos [{ id, codigo, nombre, rtn, diasCredito }];  alGuardar(compra)
export default function CompraAgregar({ abierto, proveedores, sucursal, alGuardar, alCerrar }) {
  const ref = useRef(null);
  const id = useId();
  const [idProveedor, setIdProveedor] = useState('');
  const [filtro, setFiltro] = useState('');
  const [error, setError] = useState('');
  const [guardando, setGuardando] = useState(false);

  useEffect(() => {
    const dialogo = ref.current;
    if (abierto && !dialogo.open) {
      setIdProveedor('');
      setFiltro('');
      setError('');
      dialogo.showModal();
    }
    if (!abierto && dialogo.open) dialogo.close();
  }, [abierto]);

  const t = filtro.trim().toLowerCase();
  const visibles = t ? proveedores.filter((p) => `${p.nombre} ${p.codigo} ${p.rtn}`.toLowerCase().includes(t)) : proveedores;

  async function guardar(e) {
    e.preventDefault();
    if (!idProveedor) return setError('Elige el proveedor.');
    setGuardando(true);
    setError('');
    try {
      const { compra } = await crearCompra({ idProveedor: Number(idProveedor) });
      alGuardar(compra);
    } catch (err) {
      setError(err.detalles?.campos?.idProveedor ?? err.message);
    } finally {
      setGuardando(false);
    }
  }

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
          Nueva compra
        </h2>
        <div className="dlg_cuerpo ope_formulario">
          {error && (
            <p className="inp_error" role="alert">
              {error}
            </p>
          )}
          {proveedores.length === 0 ? (
            <p>No hay proveedores activos. Regístralos en Catálogos › Proveedores.</p>
          ) : (
            <>
              {proveedores.length > 8 && (
                <label className="inp_campo">
                  <span>Buscar proveedor</span>
                  <input type="search" value={filtro} onChange={(e) => setFiltro(e.target.value)} placeholder="Nombre, código o RTN" autoFocus disabled={guardando} />
                </label>
              )}
              <fieldset className="ope_opciones ope_opcionesLista">
                <legend>Proveedor</legend>
                {visibles.map((p) => (
                  <label key={p.id} className="ope_opcion">
                    <input type="radio" name="proveedor" value={p.id} checked={idProveedor === String(p.id)} onChange={() => setIdProveedor(String(p.id))} disabled={guardando} />
                    <span>
                      <span className="ope_opcionNombre">{p.nombre}</span>
                      <span className="inp_ayuda">
                        <span className="pro_mono">{p.codigo}</span>
                        {p.rtn && ` · RTN ${p.rtn}`} · {p.diasCredito > 0 ? `${p.diasCredito} días de crédito` : 'De contado'}
                      </span>
                    </span>
                  </label>
                ))}
                {visibles.length === 0 && <p className="inp_ayuda">Ningún proveedor coincide.</p>}
              </fieldset>
            </>
          )}
          <p className="inp_ayuda">Se registra en {sucursal}. Queda en borrador: la mercadería entra al inventario cuando se recibe.</p>
        </div>
        <div className="dlg_acciones">
          <button type="button" className="btn_secundario" onClick={alCerrar} disabled={guardando}>
            Cancelar
          </button>
          <button type="submit" className="btn_primario" disabled={guardando || proveedores.length === 0}>
            {guardando ? 'Creando…' : 'Crear y agregar productos'}
          </button>
        </div>
      </form>
    </dialog>
  );
}
