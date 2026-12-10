import { transaccion } from '../../db/bd_conexion.js';
import { ErrorApi } from '../../utils/utl_errores.js';
import { ipCliente } from '../../utils/utl_peticion.js';
import { textoLargo } from '../../utils/utl_validacion.js';
import { turnoAbiertoDeUsuario } from '../caja/sql_caja.js';
import { detalle } from './ctl_ventas.js';
import * as sql from './sql_ventas.js';

// Devoluciones de clientes (ventas.devoluciones). Se registran completas en una transacción desde
// el detalle de la venta, en la sucursal de la venta:
//   - Cada línea devuelve hasta lo vendido menos lo ya devuelto; vale lo que se cobró por ella
//     (precio, descuento e ISV de la venta).
//   - regresaInventario: la mercadería vuelve a sus lotes (no si llegó dañada o vencida).
//   - Reembolso en efectivo: sale del turno abierto del usuario (cuenta en su cierre).
//     Abono al crédito: baja el saldo de una venta al crédito (no puede pasar del saldo).
//   - Una venta con devoluciones ya no se anula. Una devolución aplicada no se anula.
const FORMAS = ['efectivo', 'abono_credito'];

function errorCampos(estado, campos, mensaje = 'Revisa los campos marcados.') {
  return new ErrorApi(estado, mensaje, { campos, campo: Object.keys(campos)[0] });
}

// POST /api/ventas/:id/devoluciones
//   { lineas: [{ idVentaDet, cantidad }], formaReembolso: 'efectivo'|'abono_credito', regresaInventario, motivo }
//   →  201 { venta, devolucion: { id, folio, total, formaReembolso } }
export async function devolver(req, res) {
  const b = req.body ?? {};
  const idVenta = Number(req.params.id);
  if (!Number.isInteger(idVenta) || idVenta <= 0) throw new ErrorApi(404, 'La venta no existe.');
  const motivo = textoLargo(b.motivo);
  const campos = {};
  if (!motivo) campos.motivo = 'Indica por qué devuelve el cliente.';
  else if (motivo.length > 500) campos.motivo = 'El motivo no puede pasar de 500 caracteres.';
  if (!FORMAS.includes(b.formaReembolso)) campos.formaReembolso = 'Elige cómo se le devuelve al cliente.';
  const pedidas = (Array.isArray(b.lineas) ? b.lineas : []).filter((l) => Number(l?.cantidad) > 0);
  if (pedidas.length === 0) campos.lineas = 'Indica cuánto devuelve de cada producto.';
  if (Object.keys(campos).length) throw errorCampos(400, campos);

  const r = await transaccion(async (c) => {
    const v = await sql.bloquearVenta(c, idVenta);
    if (!v || v.estado === 'en_proceso') throw new ErrorApi(404, 'La venta no existe.');
    if (v.estado === 'anulada') throw new ErrorApi(400, `La venta ${v.numeroDocumento} está anulada.`);
    if (v.idSucursal !== req.sesion.idSucursal) throw new ErrorApi(400, `La venta es de «${v.sucursal}»: la devolución se hace en esa sucursal.`);
    if (b.formaReembolso === 'abono_credito' && v.estado !== 'pendiente') throw errorCampos(400, { formaReembolso: 'La venta no tiene saldo al crédito: devuelve el dinero en efectivo.' });

    const turno = await turnoAbiertoDeUsuario(c, req.usuario.id);
    const turnoAqui = turno && turno.idSucursal === req.sesion.idSucursal ? turno : null;
    if (b.formaReembolso === 'efectivo' && !turnoAqui) throw new ErrorApi(400, 'Para devolver efectivo abre tu turno de caja en esta sucursal.', { codigo: 'sin_turno' });

    // Líneas: de esta venta, sin pasar de lo que queda por devolver
    const lineas = await sql.lineasDeVenta(c, v.id);
    const vistas = new Set();
    for (const p of pedidas) {
      const l = lineas.find((x) => String(x.id) === String(p.idVentaDet));
      if (!l) throw errorCampos(400, { lineas: 'Una de las líneas no es de esta venta.' });
      if (vistas.has(String(l.id))) throw errorCampos(400, { lineas: `«${l.nombre}» está repetido.` });
      vistas.add(String(l.id));
      const cantidad = Number(p.cantidad);
      const queda = Math.round((l.cantidad - l.devuelto) * 1000) / 1000;
      if (!l.permiteDecimales && !Number.isInteger(cantidad)) throw errorCampos(400, { lineas: `«${l.nombre}» se devuelve en unidades enteras.` });
      if (Math.abs(Math.round(cantidad * 1000) - cantidad * 1000) > 1e-6) throw errorCampos(400, { lineas: `Revisa la cantidad de «${l.nombre}» (hasta 3 decimales).` });
      if (cantidad > queda + 1e-9) throw errorCampos(400, { lineas: queda > 0 ? `De «${l.nombre}» se pueden devolver hasta ${queda} ${l.unidad}.` : `«${l.nombre}» ya se devolvió completo.` });
    }

    const id = await sql.crearDevolucion(c, {
      idVenta: v.id,
      idSucursal: v.idSucursal,
      motivo,
      regresaInventario: b.regresaInventario !== false,
      formaReembolso: b.formaReembolso,
      idUsuario: req.usuario.id,
      idTurno: turnoAqui?.id ?? null,
    });
    for (const p of pedidas) await sql.agregarLineaDevolucion(c, id, p.idVentaDet, Number(p.cantidad));
    const aDevolver = await sql.totalDevolucion(c, id);
    if (b.formaReembolso === 'abono_credito' && aDevolver > v.saldo + 0.001) {
      throw errorCampos(400, { formaReembolso: `La devolución (L ${aDevolver.toFixed(2)}) pasa del saldo de la venta (L ${v.saldo.toFixed(2)}): abona hasta el saldo y devuelve el resto en efectivo en otra devolución.` });
    }
    if (b.formaReembolso === 'efectivo') {
      // Lo cobrado (pagos y abonos) menos lo ya devuelto: total − saldo − devoluciones anteriores
      const anteriores = (await sql.devolucionesDeVenta(c, v.id)).reduce((s, d) => s + d.total, 0);
      const cobrado = Math.round((v.total - v.saldo - anteriores) * 100) / 100;
      if (aDevolver > cobrado + 0.001) {
        throw errorCampos(400, {
          formaReembolso: cobrado > 0 ? `En efectivo se devuelve hasta lo que el cliente pagó (L ${cobrado.toFixed(2)}); el resto, como abono al crédito.` : 'El cliente no ha pagado nada de esta venta: usa abono al crédito.',
        });
      }
    }
    // Si la venta es factura, el trigger la numera como nota de crédito (sql_16)
    const total = await sql.aplicarDevolucion(c, id);
    const devolucion = (await sql.devolucionesDeVenta(c, v.id)).find((d) => String(d.id) === String(id));
    await c.query(
      `INSERT INTO tbl_bitacora (id_usuario, id_sucursal, accion, tabla, id_registro, datos_antes, datos_despues, ip)
       VALUES ($1, $2, 'devolucion_cliente', 'tbl_ventas_devoluciones', $3, NULL, $4, $5)`,
      [req.usuario.id, req.sesion.idSucursal, id, { venta: v.numeroDocumento, notaCredito: devolucion.numeroDocumento, total, formaReembolso: b.formaReembolso, regresaInventario: b.regresaInventario !== false, motivo }, ipCliente(req)],
    );
    return { venta: await detalle(c, v.id), devolucion };
  });
  res.status(201).json(r);
}
