import { formatoDinero, formatoFechaCorta, formatoFechaHora } from '../utl_formato.js';
import { montoEnLetras } from '../utl_numeroLetras.js';
import { textoCantidad } from '../utl_productos.js';
import { direccionSucursal, rangoAutorizado } from '../utl_ventas.js';

// Documento impreso de una venta (factura del SAR o ticket interno) en dos formatos:
//   formato 'ticket' → rollo de 80 mm;  'carta' → hoja carta.
// Una factura lleva los datos que exige el SAR: CAI, rango autorizado, fecha límite de emisión,
// RTN del emisor y del cliente, importes exento / exonerado / gravados con su ISV, total en letras
// y los datos de exoneración. copia: texto de la copia («ORIGINAL: CLIENTE»…) o vacío.
export default function VentaDocumento({ venta: v, formato = 'ticket', copia = '' }) {
  const fiscal = v.esFiscal && v.cai;
  const negocio = v.negocio ?? {};
  const nombreEmisor = negocio.razonSocial || negocio.nombre;
  const cliente = v.codigoCliente === 'CF' && !v.rtnCliente ? 'Consumidor final' : v.cliente;
  const pagos = v.pagos ?? [];
  const cambio = pagos.reduce((s, p) => s + (p.cambio ?? 0), 0);
  const credito = pagos.filter((p) => p.esCredito).reduce((s, p) => s + p.montoAplicado, 0);
  const importes = [
    ['Descuentos y rebajas', v.descuento],
    ['Importe exento', v.importeExento],
    ['Importe exonerado', v.importeExonerado],
    ['Importe gravado 15 %', v.importeGravado15],
    ['Importe gravado 18 %', v.importeGravado18],
    ['ISV 15 %', v.isv15],
    ['ISV 18 %', v.isv18],
  ].filter(([, monto]) => fiscal || monto > 0); // la factura los lleva todos; el ticket, solo los que tienen monto

  const encabezado = (
    <header className="imp_encabezado">
      <p className="imp_negocio">{negocio.nombre}</p>
      {negocio.razonSocial && negocio.razonSocial !== negocio.nombre && <p>{negocio.razonSocial}</p>}
      {negocio.rtn && <p>RTN {negocio.rtn}</p>}
      <p>{v.sucursal}</p>
      {direccionSucursal(v) && <p>{direccionSucursal(v)}</p>}
      {(v.telefonoSucursal || negocio.telefono) && <p>Tel. {v.telefonoSucursal || negocio.telefono}</p>}
      {negocio.correo && <p>{negocio.correo}</p>}
    </header>
  );

  const datosFiscales = fiscal && (
    <dl className="imp_datos">
      <div>
        <dt>CAI</dt>
        <dd className="imp_cai">{v.cai}</dd>
      </div>
      <div>
        <dt>Rango autorizado</dt>
        <dd>{rangoAutorizado(v)}</dd>
      </div>
      <div>
        <dt>Fecha límite de emisión</dt>
        <dd>{formatoFechaCorta(v.fechaLimiteEmision)}</dd>
      </div>
    </dl>
  );

  const datosVenta = (
    <dl className="imp_datos">
      <div>
        <dt>{fiscal ? 'Factura' : v.documento}</dt>
        <dd className="imp_numero">{v.numeroDocumento}</dd>
      </div>
      <div>
        <dt>Fecha</dt>
        <dd>{formatoFechaHora(v.fecha)}</dd>
      </div>
      <div>
        <dt>Cliente</dt>
        <dd>{cliente}</dd>
      </div>
      {v.rtnCliente && (
        <div>
          <dt>RTN</dt>
          <dd>{v.rtnCliente}</dd>
        </div>
      )}
      <div>
        <dt>Condición</dt>
        <dd>
          {v.condicion === 'credito' ? 'Crédito' : 'Contado'}
          {v.fechaVencimiento && ` · vence ${formatoFechaCorta(v.fechaVencimiento)}`}
        </dd>
      </div>
      <div>
        <dt>Atendió</dt>
        <dd>
          {v.usuario} · {v.caja}
        </dd>
      </div>
      {v.esExonerada && (
        <>
          <div>
            <dt>Nº orden de compra exenta</dt>
            <dd>{v.ordenCompraExenta || '—'}</dd>
          </div>
          <div>
            <dt>Nº constancia de registro de exonerado</dt>
            <dd>{v.constanciaExonerado || '—'}</dd>
          </div>
          <div>
            <dt>Nº registro SAG</dt>
            <dd>{v.registroSag || '—'}</dd>
          </div>
        </>
      )}
    </dl>
  );

  const totales = (
    <dl className="imp_totales">
      {importes.map(([texto, monto]) => (
        <div key={texto}>
          <dt>{texto}</dt>
          <dd>{formatoDinero(monto)}</dd>
        </div>
      ))}
      <div className="imp_total">
        <dt>Total</dt>
        <dd>{formatoDinero(v.total)}</dd>
      </div>
    </dl>
  );

  const pie = (
    <footer className="imp_pie">
      {fiscal && <p className="imp_letras">{montoEnLetras(v.total)}</p>}
      {pagos.length > 0 && (
        <dl className="imp_totales imp_pagos">
          {pagos
            .filter((p) => !p.esCredito)
            .map((p) => (
              <div key={p.id}>
                <dt>
                  {p.formaPago}
                  {p.referencia && ` (${p.referencia})`}
                </dt>
                <dd>{formatoDinero(p.montoRecibido)}</dd>
              </div>
            ))}
          {cambio > 0 && (
            <div>
              <dt>Cambio</dt>
              <dd>{formatoDinero(cambio)}</dd>
            </div>
          )}
          {credito > 0 && (
            <div>
              <dt>Al crédito</dt>
              <dd>{formatoDinero(credito)}</dd>
            </div>
          )}
        </dl>
      )}
      {v.estado === 'anulada' && <p className="imp_anulada">ANULADA</p>}
      {v.mensajeFactura && <p>{v.mensajeFactura}</p>}
      {fiscal && <p>La factura es beneficio de todos. ¡Exíjala!</p>}
      {fiscal && copia && <p className="imp_copia">{copia}</p>}
      {!fiscal && <p className="imp_copia">Este documento no es una factura.</p>}
    </footer>
  );

  if (formato === 'carta') {
    return (
      <article className="imp_documento imp_carta">
        <div className="imp_cartaCabecera">
          {encabezado}
          <div className="imp_cartaTitulo">
            <p className="imp_tipo">{fiscal ? 'FACTURA' : v.documento.toUpperCase()}</p>
            <p className="imp_numero">{v.numeroDocumento}</p>
            {datosFiscales}
          </div>
        </div>
        {datosVenta}
        <table className="imp_lineas">
          <thead>
            <tr>
              <th scope="col">Cant.</th>
              <th scope="col">Descripción</th>
              <th scope="col" className="imp_num">
                Precio
              </th>
              <th scope="col" className="imp_num">
                Desc.
              </th>
              <th scope="col" className="imp_num">
                Total
              </th>
            </tr>
          </thead>
          <tbody>
            {v.listaLineas.map((l) => (
              <tr key={l.id}>
                <td>{textoCantidad(l.cantidad, l.unidad)}</td>
                <td>
                  {[l.nombre, l.presentacion].filter(Boolean).join(' ')}
                  {l.porcentajeImpuesto > 0 ? '' : ' (E)'}
                </td>
                <td className="imp_num">{formatoDinero(l.precioUnitario)}</td>
                <td className="imp_num">{l.descuento > 0 ? formatoDinero(l.descuento) : ''}</td>
                <td className="imp_num">{formatoDinero(l.total)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="imp_cartaFinal">
          {pie}
          {totales}
        </div>
      </article>
    );
  }

  return (
    <article className="imp_documento imp_ticket">
      {encabezado}
      {datosFiscales}
      {datosVenta}
      <table className="imp_lineas">
        <tbody>
          {v.listaLineas.map((l) => (
            <tr key={l.id}>
              <td>
                {[l.nombre, l.presentacion].filter(Boolean).join(' ')}
                {l.porcentajeImpuesto > 0 ? '' : ' (E)'}
                <span className="imp_detalleLinea">
                  {textoCantidad(l.cantidad, l.unidad)} × {formatoDinero(l.precioUnitario)}
                  {l.descuento > 0 && ` − ${formatoDinero(l.descuento)}`}
                </span>
              </td>
              <td className="imp_num">{formatoDinero(l.total)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {totales}
      {pie}
    </article>
  );
}

// Recibo de un abono a un crédito (formato ticket o carta, mismo contenido).
export function ReciboAbono({ recibo, venta: v, formato = 'ticket' }) {
  const negocio = v.negocio ?? {};
  return (
    <article className={`imp_documento ${formato === 'carta' ? 'imp_carta imp_cartaRecibo' : 'imp_ticket'}`}>
      <header className="imp_encabezado">
        <p className="imp_negocio">{negocio.nombre}</p>
        {negocio.rtn && <p>RTN {negocio.rtn}</p>}
        <p>{v.sucursal}</p>
        <p className="imp_tipo">RECIBO DE ABONO Nº {recibo.id}</p>
      </header>
      <dl className="imp_datos">
        <div>
          <dt>Fecha</dt>
          <dd>{formatoFechaHora(recibo.fecha)}</dd>
        </div>
        <div>
          <dt>Cliente</dt>
          <dd>{v.cliente}</dd>
        </div>
        <div>
          <dt>Abono a</dt>
          <dd>{v.numeroDocumento}</dd>
        </div>
        <div>
          <dt>Recibió</dt>
          <dd>{recibo.usuario}</dd>
        </div>
      </dl>
      <dl className="imp_totales">
        <div>
          <dt>Saldo anterior</dt>
          <dd>{formatoDinero(recibo.saldoAnterior)}</dd>
        </div>
        <div className="imp_total">
          <dt>
            Abono ({recibo.formaPago}
            {recibo.referencia && ` ${recibo.referencia}`})
          </dt>
          <dd>{formatoDinero(recibo.monto)}</dd>
        </div>
        <div>
          <dt>Saldo pendiente</dt>
          <dd>{formatoDinero(recibo.saldo)}</dd>
        </div>
      </dl>
      <footer className="imp_pie">
        <p className="imp_letras">{montoEnLetras(recibo.monto)}</p>
        <p className="imp_firma">Firma del cliente</p>
      </footer>
    </article>
  );
}

// Comprobante de una devolución (formato ticket o carta). Si la venta era factura, la devolución
// es una NOTA DE CRÉDITO (d.numeroDocumento) con los datos fiscales y la factura que modifica.
export function ReciboDevolucion({ devolucion: d, venta: v, formato = 'ticket', copia = '' }) {
  if (d.numeroDocumento) return <NotaCredito devolucion={d} venta={v} formato={formato} copia={copia} />;
  const negocio = v.negocio ?? {};
  return (
    <article className={`imp_documento ${formato === 'carta' ? 'imp_carta imp_cartaRecibo' : 'imp_ticket'}`}>
      <header className="imp_encabezado">
        <p className="imp_negocio">{negocio.nombre}</p>
        {negocio.rtn && <p>RTN {negocio.rtn}</p>}
        <p>{v.sucursal}</p>
        <p className="imp_tipo">DEVOLUCIÓN {d.folio}</p>
      </header>
      <dl className="imp_datos">
        <div>
          <dt>Fecha</dt>
          <dd>{formatoFechaHora(d.fecha)}</dd>
        </div>
        <div>
          <dt>Cliente</dt>
          <dd>{v.cliente}</dd>
        </div>
        <div>
          <dt>De la venta</dt>
          <dd>{v.numeroDocumento}</dd>
        </div>
        <div>
          <dt>Atendió</dt>
          <dd>{d.usuario}</dd>
        </div>
      </dl>
      <table className="imp_lineas">
        <tbody>
          {d.lineas.map((l) => (
            <tr key={l.idVentaDet}>
              <td>
                {[l.nombre, l.presentacion].filter(Boolean).join(' ')}
                <span className="imp_detalleLinea">{textoCantidad(l.cantidad, l.unidad)}</span>
              </td>
              <td className="imp_num">{formatoDinero(l.total)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <dl className="imp_totales">
        <div className="imp_total">
          <dt>{d.formaReembolso === 'efectivo' ? 'Devuelto en efectivo' : 'Abonado al crédito'}</dt>
          <dd>{formatoDinero(d.total)}</dd>
        </div>
      </dl>
      <footer className="imp_pie">
        <p>Motivo: {d.motivo}</p>
        <p className="imp_firma">Firma del cliente</p>
      </footer>
    </article>
  );
}

// Nota de crédito (sql_16): mismo encabezado, datos del SAR e importes que la factura, más la
// factura que modifica (número, fecha y CAI) y el motivo.
function NotaCredito({ devolucion: d, venta: v, formato, copia }) {
  const negocio = v.negocio ?? {};
  const cliente = v.codigoCliente === 'CF' && !v.rtnCliente ? 'Consumidor final' : v.cliente;
  const carta = formato === 'carta';
  const importes = [
    ['Importe exento', d.importeExento],
    ['Importe exonerado', d.importeExonerado],
    ['Importe gravado 15 %', d.importeGravado15],
    ['Importe gravado 18 %', d.importeGravado18],
    ['ISV 15 %', d.isv15],
    ['ISV 18 %', d.isv18],
  ];

  const encabezado = (
    <header className="imp_encabezado">
      <p className="imp_negocio">{negocio.nombre}</p>
      {negocio.razonSocial && negocio.razonSocial !== negocio.nombre && <p>{negocio.razonSocial}</p>}
      {negocio.rtn && <p>RTN {negocio.rtn}</p>}
      <p>{v.sucursal}</p>
      {direccionSucursal(v) && <p>{direccionSucursal(v)}</p>}
      {(v.telefonoSucursal || negocio.telefono) && <p>Tel. {v.telefonoSucursal || negocio.telefono}</p>}
      {negocio.correo && <p>{negocio.correo}</p>}
    </header>
  );

  const datosFiscales = (
    <dl className="imp_datos">
      <div>
        <dt>CAI</dt>
        <dd className="imp_cai">{d.cai}</dd>
      </div>
      <div>
        <dt>Rango autorizado</dt>
        <dd>{rangoAutorizado(d)}</dd>
      </div>
      <div>
        <dt>Fecha límite de emisión</dt>
        <dd>{formatoFechaCorta(d.fechaLimiteEmision)}</dd>
      </div>
    </dl>
  );

  const datos = (
    <dl className="imp_datos">
      {!carta && (
        <div>
          <dt>Nota de crédito</dt>
          <dd className="imp_numero">{d.numeroDocumento}</dd>
        </div>
      )}
      <div>
        <dt>Fecha</dt>
        <dd>{formatoFechaHora(d.fecha)}</dd>
      </div>
      <div>
        <dt>Cliente</dt>
        <dd>{cliente}</dd>
      </div>
      {v.rtnCliente && (
        <div>
          <dt>RTN</dt>
          <dd>{v.rtnCliente}</dd>
        </div>
      )}
      <div>
        <dt>Factura que modifica</dt>
        <dd>
          {v.numeroDocumento} · {formatoFechaHora(v.fecha)}
        </dd>
      </div>
      <div>
        <dt>CAI de la factura</dt>
        <dd className="imp_cai">{v.cai}</dd>
      </div>
      <div>
        <dt>{d.formaReembolso === 'efectivo' ? 'Devuelto en efectivo' : 'Abonado al crédito'}</dt>
        <dd>{formatoDinero(d.total)}</dd>
      </div>
      <div>
        <dt>Atendió</dt>
        <dd>
          {d.usuario}
          {d.caja && ` · ${d.caja}`}
        </dd>
      </div>
    </dl>
  );

  const lineas = (
    <table className="imp_lineas">
      {carta && (
        <thead>
          <tr>
            <th scope="col">Cant.</th>
            <th scope="col">Descripción</th>
            <th scope="col" className="imp_num">
              Total
            </th>
          </tr>
        </thead>
      )}
      <tbody>
        {d.lineas.map((l) =>
          carta ? (
            <tr key={l.idVentaDet}>
              <td>{textoCantidad(l.cantidad, l.unidad)}</td>
              <td>
                {[l.nombre, l.presentacion].filter(Boolean).join(' ')}
                {l.exento ? ' (E)' : ''}
              </td>
              <td className="imp_num">{formatoDinero(l.total)}</td>
            </tr>
          ) : (
            <tr key={l.idVentaDet}>
              <td>
                {[l.nombre, l.presentacion].filter(Boolean).join(' ')}
                {l.exento ? ' (E)' : ''}
                <span className="imp_detalleLinea">{textoCantidad(l.cantidad, l.unidad)}</span>
              </td>
              <td className="imp_num">{formatoDinero(l.total)}</td>
            </tr>
          ),
        )}
      </tbody>
    </table>
  );

  const totales = (
    <dl className="imp_totales">
      {importes.map(([texto, monto]) => (
        <div key={texto}>
          <dt>{texto}</dt>
          <dd>{formatoDinero(monto)}</dd>
        </div>
      ))}
      <div className="imp_total">
        <dt>Total</dt>
        <dd>{formatoDinero(d.total)}</dd>
      </div>
    </dl>
  );

  const pie = (
    <footer className="imp_pie">
      <p className="imp_letras">{montoEnLetras(d.total)}</p>
      <p>Motivo: {d.motivo}</p>
      <p className="imp_firma">Firma del cliente</p>
      {copia && <p className="imp_copia">{copia}</p>}
    </footer>
  );

  if (carta) {
    return (
      <article className="imp_documento imp_carta">
        <div className="imp_cartaCabecera">
          {encabezado}
          <div className="imp_cartaTitulo">
            <p className="imp_tipo">NOTA DE CRÉDITO</p>
            <p className="imp_numero">{d.numeroDocumento}</p>
            {datosFiscales}
          </div>
        </div>
        {datos}
        {lineas}
        <div className="imp_cartaFinal">
          {pie}
          {totales}
        </div>
      </article>
    );
  }

  return (
    <article className="imp_documento imp_ticket">
      {encabezado}
      <p className="imp_tipo">NOTA DE CRÉDITO</p>
      {datosFiscales}
      {datos}
      {lineas}
      {totales}
      {pie}
    </article>
  );
}
