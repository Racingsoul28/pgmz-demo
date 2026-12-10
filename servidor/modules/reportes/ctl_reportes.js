import { pool } from '../../db/bd_conexion.js';
import { ErrorApi } from '../../utils/utl_errores.js';
import { sucursalDeConsulta } from '../../utils/utl_sucursalesAcceso.js';
import * as sql from './sql_reportes.js';

const PATRON_FECHA = /^\d{4}-\d{2}-\d{2}$/;
const MAX_DIAS = 731; // dos años: alcanza para comparar un año contra el anterior

// Fecha local de la base como «2026-12-07» (la base corre en America/Tegucigalpa).
async function hoyEnLaBase() {
  const { rows } = await pool.query(`SELECT to_char(CURRENT_DATE, 'YYYY-MM-DD') AS hoy`);
  return rows[0].hoy;
}

// Rango ?desde&hasta (inclusive). Sin fechas: hoy.
async function rangoDeConsulta(req) {
  const hoy = await hoyEnLaBase();
  const leer = (v) => (typeof v === 'string' && PATRON_FECHA.test(v) && !Number.isNaN(Date.parse(v)) ? v : null);
  const desde = leer(req.query.desde) ?? hoy;
  const hasta = leer(req.query.hasta) ?? desde;
  if (desde > hasta) throw new ErrorApi(400, 'La fecha «desde» no puede ser posterior a «hasta».', { campo: 'desde' });
  const dias = (Date.parse(hasta) - Date.parse(desde)) / 86_400_000 + 1;
  if (dias > MAX_DIAS) throw new ErrorApi(400, 'El rango no puede pasar de dos años.', { campo: 'desde' });
  return { desde, hasta };
}

const elegir = (valor, opciones) => (opciones.includes(valor) ? valor : opciones[0]);

// Datos comunes de cada reporte: sucursal consultada, sucursales del usuario, si ve costos y cuándo se generó.
async function contexto(req, { conRango = true } = {}) {
  const { idSucursal, sucursales } = await sucursalDeConsulta(pool, req);
  const rango = conRango ? await rangoDeConsulta(req) : {};
  const costos = req.usuario.permisos.has('reportes.costos');
  return { idSucursal, sucursales, costos, ...rango, generado: new Date().toISOString() };
}

// GET /api/reportes/ventas?idSucursal&desde&hasta&agrupar=dia|cajero|forma
export async function ventas(req, res) {
  const ctx = await contexto(req);
  const agrupar = elegir(req.query.agrupar, ['dia', 'cajero', 'forma']);
  const datos = agrupar === 'forma' ? await sql.ventasFormasPago(pool, ctx) : await sql.ventas(pool, { ...ctx, agrupar });
  res.json({ ...ctx, agrupar, ...datos });
}

// GET /api/reportes/productos?idSucursal&desde&hasta&agrupar=producto|categoria
export async function productos(req, res) {
  const ctx = await contexto(req);
  const agrupar = elegir(req.query.agrupar, ['producto', 'categoria']);
  res.json({ ...ctx, agrupar, ...(await sql.productos(pool, { ...ctx, agrupar })) });
}

// GET /api/reportes/inventario?idSucursal   (existencias al momento)
export async function inventario(req, res) {
  const ctx = await contexto(req, { conRango: false });
  res.json({ ...ctx, ...(await sql.inventario(pool, ctx)) });
}

// GET /api/reportes/cuentas?idSucursal&tipo=cobrar|pagar   (saldos al día de hoy)
export async function cuentas(req, res) {
  const ctx = await contexto(req, { conRango: false });
  const tipo = elegir(req.query.tipo, ['cobrar', 'pagar']);
  res.json({ ...ctx, tipo, ...(await sql.cuentas(pool, { ...ctx, tipo })) });
}

// GET /api/reportes/caja?idSucursal&desde&hasta
export async function caja(req, res) {
  const ctx = await contexto(req);
  res.json({ ...ctx, ...(await sql.caja(pool, ctx)) });
}

// GET /api/reportes/fiscales?idSucursal&desde&hasta&libro=ventas|compras   (reportes.fiscales)
export async function fiscales(req, res) {
  const ctx = await contexto(req);
  const libro = elegir(req.query.libro, ['ventas', 'compras']);
  const datos = libro === 'compras' ? await sql.libroCompras(pool, ctx) : await sql.libroVentas(pool, ctx);
  res.json({ ...ctx, libro, ...datos });
}
