import { pool, transaccion } from '../../db/bd_conexion.js';
import { ErrorApi } from '../../utils/utl_errores.js';
import { ipCliente } from '../../utils/utl_peticion.js';
import { texto, textoLargo } from '../../utils/utl_validacion.js';
import { turnoAbiertoDeUsuario } from '../caja/sql_caja.js';
import * as sql from './sql_ventas.js';
import { detalle } from './ctl_ventas.js';

// Cobro de créditos de clientes (abonos a ventas pendientes), desde el aplicativo Caja (caja.abonos).
// El efectivo exige un turno abierto en la sucursal de la sesión y cuenta en su cierre; los demás
// medios se ligan al turno si hay uno abierto. Anular un abono: caja.supervisar.

function errorCampos(estado, campos, mensaje = 'Revisa los campos marcados.') {
  return new ErrorApi(estado, mensaje, { campos, campo: Object.keys(campos)[0] });
}
const leerId = (v, mensaje) => {
  const n = Number(v);
  if (!Number.isInteger(n) || n <= 0) throw new ErrorApi(404, mensaje);
  return n;
};
const bitacora = (c, req, accion, idRegistro, antes, despues) =>
  c.query(
    `INSERT INTO tbl_bitacora (id_usuario, id_sucursal, accion, tabla, id_registro, datos_antes, datos_despues, ip)
     VALUES ($1, $2, $3, 'tbl_clientes_abonos', $4, $5, $6, $7)`,
    [req.usuario.id, req.sesion.idSucursal, accion, idRegistro, antes ?? null, despues ?? null, ipCliente(req)],
  );

// GET /api/caja/creditos/:idCliente  →  { cliente, ventas }   (ventas pendientes con sus abonos)
export async function creditosDeCliente(req, res) {
  const cliente = await sql.obtenerCliente(pool, leerId(req.params.idCliente, 'El cliente no existe.'));
  if (!cliente) throw new ErrorApi(404, 'El cliente no existe.');
  const ventas = await sql.ventasPendientes(pool, cliente.id);
  res.json({ cliente, ventas: await Promise.all(ventas.map(async (v) => ({ ...v, abonos: await sql.abonosDeVenta(pool, v.id) }))) });
}

// POST /api/caja/abonos  { idVenta, idFormaPago, monto, referencia? }  →  201 { venta, recibo }
export async function abonar(req, res) {
  const b = req.body ?? {};
  const idVenta = leerId(b.idVenta, 'La venta no existe.');
  const monto = Number(b.monto);
  const referencia = texto(b.referencia);
  const r = await transaccion(async (c) => {
    const v = await sql.bloquearVenta(c, idVenta);
    if (!v) throw new ErrorApi(404, 'La venta no existe.');
    if (v.estado !== 'pendiente') throw new ErrorApi(400, `La venta ${v.numeroDocumento} no tiene saldo pendiente.`);
    const campos = {};
    const forma = await sql.formaPago(c, Number(b.idFormaPago));
    if (!forma || !forma.activo || forma.esCredito) campos.idFormaPago = 'Elige cómo paga.';
    else if (forma.requiereReferencia && !referencia) campos.referencia = `Indica la referencia de la ${forma.nombre.toLowerCase()}.`;
    if (referencia.length > 60) campos.referencia = 'La referencia no puede pasar de 60 caracteres.';
    if (!Number.isFinite(monto) || monto <= 0 || Math.abs(Math.round(monto * 100) - monto * 100) > 1e-6) campos.monto = 'Indica el monto (mayor que 0, hasta 2 decimales).';
    else if (monto > v.saldo) campos.monto = `No puede pasar del saldo (L ${v.saldo.toFixed(2)}).`;
    if (Object.keys(campos).length) throw errorCampos(400, campos);

    const turno = await turnoAbiertoDeUsuario(c, req.usuario.id);
    const turnoAqui = turno && turno.idSucursal === req.sesion.idSucursal ? turno : null;
    if (forma.esEfectivo && !turnoAqui) throw new ErrorApi(400, 'Para cobrar en efectivo abre tu turno de caja en esta sucursal.', { codigo: 'sin_turno' });
    const id = await sql.registrarAbono(c, {
      idCliente: v.idCliente,
      idVenta: v.id,
      idFormaPago: forma.id,
      idMoneda: await sql.monedaPrincipal(c),
      monto,
      referencia,
      idTurno: turnoAqui?.id ?? null,
      idUsuario: req.usuario.id,
    });
    await bitacora(c, req, 'abono_cliente', id, null, { venta: v.numeroDocumento, monto, formaPago: forma.nombre, turno: turnoAqui?.folio });
    const venta = await detalle(c, v.id);
    return { venta, recibo: { id, fecha: new Date().toISOString(), monto, formaPago: forma.nombre, referencia, saldoAnterior: v.saldo, saldo: venta.saldo, usuario: req.usuario.nombre } };
  });
  res.status(201).json(r);
}

// POST /api/caja/abonos/:id/anular  { motivo }  →  { venta }   (caja.supervisar)
export async function anularAbono(req, res) {
  const motivo = textoLargo(req.body?.motivo);
  if (!motivo) throw errorCampos(400, { motivo: 'Indica por qué se anula el abono.' });
  if (motivo.length > 500) throw errorCampos(400, { motivo: 'El motivo no puede pasar de 500 caracteres.' });
  const venta = await transaccion(async (c) => {
    const a = await sql.obtenerAbono(c, leerId(req.params.id, 'El abono no existe.'));
    if (!a) throw new ErrorApi(404, 'El abono no existe.');
    if (a.anulado) throw new ErrorApi(400, 'El abono ya está anulado.');
    if (a.idSucursal !== req.sesion.idSucursal) throw new ErrorApi(400, 'El abono es de otra sucursal: inicia sesión en esa sucursal para anularlo.');
    await sql.anularAbono(c, a.id, req.usuario.id, motivo);
    await bitacora(c, req, 'abono_cliente_anulado', a.id, { anulado: false }, { anulado: true, motivo });
    return detalle(c, a.idVenta);
  });
  res.json({ venta });
}
