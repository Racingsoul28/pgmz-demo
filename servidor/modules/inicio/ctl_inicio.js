import { pool } from '../../db/bd_conexion.js';
import { listarExistencias } from '../inventario/sql_inventario.js';
import { MOTIVOS } from '../inventario/ctl_inventarioAjustes.js';
import { turnoAbiertoDeUsuario } from '../caja/sql_caja.js';
import * as sql from './sql_inicio.js';

// GET /api/inicio  →  panel de la sucursal de la sesión. Cada parte solo va si el usuario tiene
// el permiso que la respalda (las demás llegan en null):
//   ventas      { tickets, ventas, articulos, alCredito, semana, soloPropias }   ventas.ver (o ventas.crear: las propias)
//   reponer     { lista, total, bajos, agotados, lotesVencidos, lotesPorVencer }  inventario.ver
//   avisos      { creditosVencidos, comprasVencidas, trasladosPorRecibir, turno,
//                 numeracion: { rangos, faltaEmisor } }                        numeracion: ventas.crear o sucursales.numeracion
//   movimientos [{ fecha, tipo, detalle, importe, ruta }]                       documentos de hoy que puede ver (null: ninguno)
export async function panel(req, res) {
  const permisos = req.usuario.permisos;
  const idSucursal = req.sesion.idSucursal;
  const tiene = (p) => permisos.has(p);

  let ventas = null;
  if (tiene('ventas.ver') || tiene('ventas.crear')) {
    const soloPropias = !tiene('ventas.ver');
    const idUsuario = soloPropias ? req.usuario.id : null;
    ventas = { ...(await sql.ventasDeHoy(pool, idSucursal, idUsuario)), semana: await sql.ventasDeLaSemana(pool, idSucursal, idUsuario), soloPropias };
  }

  let reponer = null;
  if (tiene('inventario.ver')) {
    const r = await listarExistencias(pool, { idSucursal, estado: 'bajo', limite: 6, desplazamiento: 0 });
    const { productos: _n, valor: _v, ...resumen } = r.resumen;
    reponer = { lista: r.productos.filter((p) => p.activo), total: r.total, ...resumen };
  }

  const turno = tiene('caja.operar') ? await turnoAbiertoDeUsuario(pool, req.usuario.id) : null;
  const avisos = {
    creditosVencidos: tiene('ventas.ver') || tiene('caja.abonos') ? await sql.creditosVencidos(pool, idSucursal) : null,
    comprasVencidas: tiene('compras.ver') ? await sql.comprasVencidas(pool, idSucursal) : null,
    trasladosPorRecibir: tiene('inventario.ver') ? await sql.trasladosPorRecibir(pool, idSucursal) : null,
    numeracion: tiene('ventas.crear') || tiene('sucursales.numeracion') ? { ...(await sql.numeracionFiscal(pool, idSucursal)), idSucursal } : null,
    turno: turno ? { folio: turno.folio, caja: turno.caja, sucursal: turno.sucursal, aqui: turno.idSucursal === idSucursal, fechaApertura: turno.fechaApertura } : null,
    puedeAbrirTurno: tiene('caja.operar'),
  };

  // Sin permiso para ver ningún tipo de documento: null (el panel no muestra la tarjeta)
  const tipos = { ventas: tiene('ventas.ver'), compras: tiene('compras.ver'), inventario: tiene('inventario.ver') };
  const movimientos = Object.values(tipos).some(Boolean)
    ? (await sql.movimientosDeHoy(pool, idSucursal, tipos)).map((m) =>
        m.tipo === 'Ajuste' ? { ...m, detalle: m.detalle.replace(/ · (\w+)$/, (_, c) => ` · ${MOTIVOS[c]?.nombre ?? c}`) } : m,
      )
    : null;

  res.json({ ventas, reponer, avisos, movimientos });
}
