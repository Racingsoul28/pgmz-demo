import { useEffect, useId, useRef, useState } from 'react';
import { buscarClientesVenta } from '../api/api_ventas.js';
import { formatoDinero } from '../utl_formato.js';

// Ventana para elegir el cliente de la venta (por nombre, código, RTN o identidad).
// «Consumidor final» siempre está a mano. Muestra el crédito disponible de cada cliente.
//   alElegir(cliente);  conDeuda: solo clientes que deben (cobro de créditos)
export default function VentasCliente({ abierto, consumidorFinal, conDeuda = false, titulo = 'Cliente de la venta', alElegir, alCerrar }) {
  const ref = useRef(null);
  const id = useId();
  const [termino, setTermino] = useState('');
  const [clientes, setClientes] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    const dialogo = ref.current;
    if (abierto && !dialogo.open) {
      setTermino('');
      setError('');
      dialogo.showModal();
    }
    if (!abierto && dialogo.open) dialogo.close();
  }, [abierto]);

  useEffect(() => {
    if (!abierto) return undefined;
    let vigente = true;
    const t = setTimeout(
      () =>
        buscarClientesVenta(termino.trim(), conDeuda)
          .then((r) => vigente && setClientes(r.clientes))
          .catch((e) => vigente && setError(e.message)),
      termino ? 250 : 0,
    );
    return () => {
      vigente = false;
      clearTimeout(t);
    };
  }, [termino, abierto, conDeuda]);

  const lista = (clientes ?? []).filter((c) => c.id !== consumidorFinal?.id);

  return (
    <dialog
      ref={ref}
      className="dlg_dialogo dlg_formulario"
      aria-labelledby={`${id}-titulo`}
      onCancel={(e) => {
        e.preventDefault();
        alCerrar();
      }}
    >
      <h2 id={`${id}-titulo`} className="dlg_titulo">
        {titulo}
      </h2>
      <div className="dlg_cuerpo ope_formulario">
        {error && (
          <p className="inp_error" role="alert">
            {error}
          </p>
        )}
        <label className="inp_campo">
          <span>Buscar</span>
          <input type="search" value={termino} onChange={(e) => setTermino(e.target.value)} placeholder="Nombre, código, RTN o identidad" maxLength={60} autoFocus autoComplete="off" />
        </label>
        <ul className="ope_clientes" aria-label="Clientes">
          {consumidorFinal && !conDeuda && (
            <li>
              <button type="button" className="ope_cliente" onClick={() => alElegir(consumidorFinal)}>
                <span className="pro_nombre">Consumidor final</span>
                <span className="pro_detalle">Sin datos del cliente</span>
              </button>
            </li>
          )}
          {lista.map((c) => (
            <li key={c.id}>
              <button type="button" className="ope_cliente" onClick={() => alElegir(c)}>
                <span>
                  <span className="pro_nombre">{c.nombre}</span>
                  <span className="pro_detalle">
                    <span className="pro_mono">{c.codigo}</span>
                    {c.rtn && ` · RTN ${c.rtn}`}
                    {c.esExonerado && ' · exonerado'}
                  </span>
                </span>
                <span className="ope_clienteCredito">
                  {c.deuda > 0 && <span className={c.vencidas ? 'ope_textoPeligro' : ''}>Debe {formatoDinero(c.deuda)}</span>}
                  {c.permiteCredito && !conDeuda && <span className="pro_detalle">Disponible {formatoDinero(Math.max(0, c.limiteCredito - c.deuda))}</span>}
                </span>
              </button>
            </li>
          ))}
        </ul>
        {clientes && lista.length === 0 && <p className="inp_ayuda">{termino ? `Ningún cliente coincide con «${termino.trim()}».` : conDeuda ? 'Ningún cliente tiene saldo pendiente.' : 'Escribe para buscar un cliente.'}</p>}
      </div>
      <div className="dlg_acciones">
        <button type="button" className="btn_secundario" onClick={alCerrar}>
          Cancelar
        </button>
      </div>
    </dialog>
  );
}
