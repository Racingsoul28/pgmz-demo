// Consultas de compras a proveedores y sus pagos.
// Flujo de la base (sql_02): borrador + detalle → 'recibida' (calcula totales, entra al inventario,
// crea lotes y actualiza el último costo del proveedor) o 'anulada' (revierte el inventario).
// Los pagos (tbl_proveedores_pagos) bajan el saldo de las compras a crédito (trigger).

export const FOLIO = (col) => `'CO-' || lpad(${col}::text, 6, '0')`;

const SELECT_COMPRA = `
  SELECT c.id, ${FOLIO('c.id')} AS folio, c.id_sucursal AS "idSucursal", s.nombre AS sucursal,
         c.id_proveedor AS "idProveedor", pr.nombre AS proveedor, COALESCE(pr.rtn, '') AS "rtnProveedor", pr.dias_credito AS "diasCredito",
         COALESCE(c.numero_factura, '') AS "numeroFactura", COALESCE(c.cai_proveedor, '') AS "caiProveedor",
         c.fecha, to_char(c.fecha AT TIME ZONE current_setting('TimeZone'), 'YYYY-MM-DD') AS "fechaDocumento",
         c.condicion, to_char(c.fecha_vencimiento, 'YYYY-MM-DD') AS "fechaVencimiento",
         CASE WHEN c.estado = 'recibida' AND c.saldo > 0 AND c.fecha_vencimiento IS NOT NULL THEN c.fecha_vencimiento - CURRENT_DATE END AS "diasParaVencer",
         c.id_moneda AS "idMoneda", m.codigo AS moneda, m.simbolo AS "simboloMoneda", m.es_principal AS "monedaPrincipal",
         c.tasa_cambio::float8 AS "tasaCambio",
         c.importe_exento::float8 AS "importeExento", c.importe_gravado_15::float8 AS "importeGravado15", c.importe_gravado_18::float8 AS "importeGravado18",
         c.isv_15::float8 AS isv15, c.isv_18::float8 AS isv18, c.descuento::float8 AS descuento,
         c.total::float8 AS total, c.saldo::float8 AS saldo, c.estado, COALESCE(c.observacion, '') AS observacion,
         c.id_usuario AS "idUsuario", u.nombre AS usuario,
         an.nombre AS "anuladaPor", c.anulada_en AS "anuladaEn", COALESCE(c.motivo_anulacion, '') AS "motivoAnulacion",
         (SELECT COUNT(*)::int FROM tbl_compras_det d WHERE d.id_compra = c.id) AS lineas,
         (SELECT COALESCE(SUM(d.total), 0)::float8 FROM tbl_compras_det d WHERE d.id_compra = c.id) AS "totalDetalle"
    FROM tbl_compras c
    JOIN tbl_sucursales s ON s.id = c.id_sucursal
    JOIN tbl_proveedores pr ON pr.id = c.id_proveedor
    JOIN tbl_monedas m ON m.id = c.id_moneda
    JOIN tbl_usuarios u ON u.id = c.id_usuario
    LEFT JOIN tbl_usuarios an ON an.id = c.anulada_por`;

const sinTotal = ({ total_filas: _t, ...f }) => f;

// filtros: { idSucursal, estado: ''|'borrador'|'recibida'|'anulada'|'porPagar'|'vencidas', idProveedor, buscar }
export async function listarCompras(cliente, { idSucursal, estado, idProveedor, buscar, limite, desplazamiento }) {
  const valores = [idSucursal];
  const condiciones = ['c.id_sucursal = $1'];
  if (['borrador', 'recibida', 'anulada'].includes(estado)) {
    valores.push(estado);
    condiciones.push(`c.estado = $${valores.length}`);
  }
  if (estado === 'porPagar') condiciones.push(`c.estado = 'recibida' AND c.saldo > 0`);
  if (estado === 'vencidas') condiciones.push(`c.estado = 'recibida' AND c.saldo > 0 AND c.fecha_vencimiento < CURRENT_DATE`);
  if (idProveedor) {
    valores.push(idProveedor);
    condiciones.push(`c.id_proveedor = $${valores.length}`);
  }
  if (buscar) {
    valores.push(`%${buscar.replace(/[\\%_]/g, '\\$&')}%`);
    const n = valores.length;
    condiciones.push(`(c.numero_factura ILIKE $${n} OR pr.nombre ILIKE $${n} OR ${FOLIO('c.id')} ILIKE $${n})`);
  }
  valores.push(limite, desplazamiento);
  const { rows } = await cliente.query(
    `SELECT *, COUNT(*) OVER ()::int AS total_filas FROM (${SELECT_COMPRA} WHERE ${condiciones.join(' AND ')}) t
      ORDER BY (t.estado = 'borrador') DESC, t.fecha DESC, t.id DESC
      LIMIT $${valores.length - 1} OFFSET $${valores.length}`,
    valores,
  );
  return { compras: rows.map(sinTotal), total: rows[0]?.total_filas ?? 0 };
}

// Lo que se debe en la sucursal (en lempiras) y cuántos borradores hay.
export async function resumen(cliente, idSucursal) {
  const { rows } = await cliente.query(
    `SELECT COALESCE(SUM(c.saldo * c.tasa_cambio) FILTER (WHERE c.estado = 'recibida'), 0)::float8 AS "porPagar",
            COALESCE(SUM(c.saldo * c.tasa_cambio) FILTER (WHERE c.estado = 'recibida' AND c.fecha_vencimiento < CURRENT_DATE), 0)::float8 AS vencido,
            COUNT(*) FILTER (WHERE c.estado = 'recibida' AND c.saldo > 0)::int AS "comprasPorPagar",
            COUNT(*) FILTER (WHERE c.estado = 'recibida' AND c.saldo > 0 AND c.fecha_vencimiento < CURRENT_DATE)::int AS vencidas,
            COUNT(*) FILTER (WHERE c.estado = 'borrador')::int AS borradores,
            COALESCE(SUM(c.total * c.tasa_cambio) FILTER (WHERE c.estado = 'recibida' AND date_trunc('month', c.fecha) = date_trunc('month', NOW())), 0)::float8 AS "compradoMes"
       FROM tbl_compras c WHERE c.id_sucursal = $1`,
    [idSucursal],
  );
  return rows[0];
}

export async function obtenerCompra(cliente, id) {
  const { rows } = await cliente.query(`${SELECT_COMPRA} WHERE c.id = $1`, [id]);
  return rows[0] ?? null;
}

export async function bloquearCompra(cliente, id) {
  await cliente.query('SELECT 1 FROM tbl_compras WHERE id = $1 FOR UPDATE', [id]);
  return obtenerCompra(cliente, id);
}

export async function lineasDeCompra(cliente, id) {
  const { rows } = await cliente.query(
    `SELECT d.id, d.id_producto AS "idProducto", p.codigo, p.nombre, COALESCE(p.presentacion, '') AS presentacion,
            un.codigo AS unidad, un.permite_decimales AS "permiteDecimales", p.controla_caducidad AS "controlaCaducidad",
            p.controla_existencia AS "controlaExistencia",
            d.cantidad::float8 AS cantidad, d.costo_unitario::float8 AS "costoUnitario", d.descuento::float8 AS descuento,
            d.porcentaje_impuesto::float8 AS "porcentajeImpuesto", d.impuesto::float8 AS impuesto, d.total::float8 AS total,
            COALESCE(d.numero_lote, '') AS "numeroLote", to_char(d.fecha_caducidad, 'YYYY-MM-DD') AS "fechaCaducidad",
            pp.ultimo_costo::float8 AS "ultimoCosto", i.porcentaje::float8 AS "isvProducto"
       FROM tbl_compras_det d
       JOIN tbl_compras c ON c.id = d.id_compra
       JOIN tbl_productos p ON p.id = d.id_producto
       JOIN tbl_impuestos i ON i.id = p.id_impuesto
       JOIN tbl_productos_unidades un ON un.id = p.id_unidad
       LEFT JOIN tbl_productos_proveedores pp ON pp.id_producto = d.id_producto AND pp.id_proveedor = c.id_proveedor
      WHERE d.id_compra = $1
      ORDER BY d.id`,
    [id],
  );
  return rows;
}

export async function obtenerLinea(cliente, idCompra, idLinea) {
  const { rows } = await cliente.query(
    `SELECT d.id, d.id_producto AS "idProducto", d.cantidad::float8 AS cantidad, d.costo_unitario::float8 AS "costoUnitario",
            d.descuento::float8 AS descuento, COALESCE(d.numero_lote, '') AS "numeroLote", to_char(d.fecha_caducidad, 'YYYY-MM-DD') AS "fechaCaducidad",
            d.porcentaje_impuesto::float8 AS "porcentajeImpuesto"
       FROM tbl_compras_det d WHERE d.id_compra = $1 AND d.id = $2`,
    [idCompra, idLinea],
  );
  return rows[0] ?? null;
}

// ¿Ya está ese producto (y lote) en la compra?
export async function lineaRepetida(cliente, idCompra, { idProducto, numeroLote, fechaCaducidad }, idExcluir = null) {
  const { rows } = await cliente.query(
    `SELECT 1 FROM tbl_compras_det
      WHERE id_compra = $1 AND id_producto = $2 AND id IS DISTINCT FROM $5::bigint
        AND COALESCE(numero_lote, '') = $3 AND fecha_caducidad IS NOT DISTINCT FROM $4::date`,
    [idCompra, idProducto, numeroLote ?? '', fechaCaducidad || null, idExcluir],
  );
  return rows.length > 0;
}

// Otra compra recibida del mismo proveedor con ese número de factura.
export async function facturaRepetida(cliente, { idProveedor, numeroFactura, idCompra }) {
  if (!numeroFactura) return null;
  const { rows } = await cliente.query(
    `SELECT ${FOLIO('id')} AS folio FROM tbl_compras
      WHERE id_proveedor = $1 AND upper(numero_factura) = upper($2) AND estado = 'recibida' AND id <> $3 LIMIT 1`,
    [idProveedor, numeroFactura, idCompra ?? 0],
  );
  return rows[0]?.folio ?? null;
}

export async function crearCompra(cliente, { idSucursal, idProveedor, idMoneda, idUsuario }) {
  const { rows } = await cliente.query(
    `INSERT INTO tbl_compras (id_sucursal, id_proveedor, id_moneda, tasa_cambio, condicion, id_usuario)
     VALUES ($1, $2, $3, 1, 'contado', $4) RETURNING id`,
    [idSucursal, idProveedor, idMoneda, idUsuario],
  );
  return rows[0].id;
}

export async function guardarCompra(cliente, id, v) {
  await cliente.query(
    `UPDATE tbl_compras
        SET id_proveedor = $2, numero_factura = NULLIF($3, ''), cai_proveedor = NULLIF($4, ''),
            fecha = CASE WHEN $5::date = (fecha AT TIME ZONE current_setting('TimeZone'))::date THEN fecha
                         WHEN $5::date = CURRENT_DATE THEN NOW()
                         ELSE ($5::date + time '12:00') AT TIME ZONE current_setting('TimeZone') END,
            condicion = $6, fecha_vencimiento = $7::date, id_moneda = $8, tasa_cambio = $9, observacion = NULLIF($10, '')
      WHERE id = $1`,
    [id, v.idProveedor, v.numeroFactura, v.caiProveedor, v.fecha, v.condicion, v.fechaVencimiento || null, v.idMoneda, v.tasaCambio, v.observacion],
  );
}

// porcentajeImpuesto null: el del producto (lo pone el trigger)
export async function agregarLinea(cliente, idCompra, l) {
  await cliente.query(
    `INSERT INTO tbl_compras_det (id_compra, id_producto, cantidad, costo_unitario, descuento, numero_lote, fecha_caducidad, porcentaje_impuesto)
     VALUES ($1, $2, $3, $4, $5, NULLIF($6, ''), $7::date, $8)`,
    [idCompra, l.idProducto, l.cantidad, l.costoUnitario, l.descuento, l.numeroLote, l.fechaCaducidad || null, l.porcentajeImpuesto],
  );
}

export async function guardarLinea(cliente, idLinea, l) {
  await cliente.query(
    `UPDATE tbl_compras_det SET cantidad = $2, costo_unitario = $3, descuento = $4, numero_lote = NULLIF($5, ''), fecha_caducidad = $6::date,
            porcentaje_impuesto = $7
      WHERE id = $1`,
    [idLinea, l.cantidad, l.costoUnitario, l.descuento, l.numeroLote, l.fechaCaducidad || null, l.porcentajeImpuesto],
  );
}

// ISV de todas las líneas: sinIsv → exentas (la factura no trae ISV); si no, el de cada producto.
export async function cambiarIsvLineas(cliente, idCompra, sinIsv) {
  await cliente.query(
    `UPDATE tbl_compras_det d
        SET porcentaje_impuesto = CASE WHEN $2 THEN 0 ELSE (SELECT i.porcentaje FROM tbl_productos p JOIN tbl_impuestos i ON i.id = p.id_impuesto WHERE p.id = d.id_producto) END
      WHERE d.id_compra = $1`,
    [idCompra, sinIsv],
  );
}

export async function quitarLinea(cliente, idLinea) {
  await cliente.query('DELETE FROM tbl_compras_det WHERE id = $1', [idLinea]);
}

export async function recibirCompra(cliente, id) {
  await cliente.query(`UPDATE tbl_compras SET estado = 'recibida' WHERE id = $1`, [id]);
}

export async function anularCompra(cliente, id, idUsuario, motivo) {
  await cliente.query(`UPDATE tbl_compras SET estado = 'anulada', anulada_por = $2, motivo_anulacion = NULLIF($3, '') WHERE id = $1`, [id, idUsuario, motivo]);
}

export async function borrarCompra(cliente, id) {
  await cliente.query('DELETE FROM tbl_compras WHERE id = $1', [id]);
}

// ---- Pagos ------------------------------------------------------------------------

export async function pagosDeCompra(cliente, idCompra) {
  const { rows } = await cliente.query(
    `SELECT p.id, p.fecha, p.id_forma_pago AS "idFormaPago", f.nombre AS "formaPago", m.codigo AS moneda, m.simbolo AS "simboloMoneda", m.es_principal AS "monedaPrincipal",
            p.tasa_cambio::float8 AS "tasaCambio", p.monto::float8 AS monto,
            round(p.monto * p.tasa_cambio / c.tasa_cambio, 2)::float8 AS "montoCompra",
            COALESCE(p.referencia, '') AS referencia, u.nombre AS usuario, p.anulado,
            CASE WHEN p.id_caja_turno IS NOT NULL THEN 'T-' || lpad(p.id_caja_turno::text, 6, '0') END AS turno,
            an.nombre AS "anuladoPor", p.anulado_en AS "anuladoEn", COALESCE(p.motivo_anulacion, '') AS "motivoAnulacion"
       FROM tbl_proveedores_pagos p
       JOIN tbl_compras c ON c.id = p.id_compra
       JOIN tbl_formas_pago f ON f.id = p.id_forma_pago
       JOIN tbl_monedas m ON m.id = p.id_moneda
       JOIN tbl_usuarios u ON u.id = p.id_usuario
       LEFT JOIN tbl_usuarios an ON an.id = p.anulado_por
      WHERE p.id_compra = $1
      ORDER BY p.fecha, p.id`,
    [idCompra],
  );
  return rows;
}

export async function registrarPago(cliente, p) {
  const { rows } = await cliente.query(
    `INSERT INTO tbl_proveedores_pagos (id_proveedor, id_compra, id_forma_pago, id_moneda, tasa_cambio, monto, referencia, id_usuario, id_caja_turno)
     VALUES ($1, $2, $3, $4, $5, $6, NULLIF($7, ''), $8, $9) RETURNING id`,
    [p.idProveedor, p.idCompra, p.idFormaPago, p.idMoneda, p.tasaCambio, p.monto, p.referencia, p.idUsuario, p.idCajaTurno ?? null],
  );
  return rows[0].id;
}

export async function obtenerPago(cliente, idCompra, idPago) {
  const { rows } = await cliente.query(
    `SELECT id, anulado, monto::float8 AS monto FROM tbl_proveedores_pagos WHERE id_compra = $1 AND id = $2 FOR UPDATE`,
    [idCompra, idPago],
  );
  return rows[0] ?? null;
}

export async function anularPago(cliente, idPago, idUsuario, motivo) {
  await cliente.query(`UPDATE tbl_proveedores_pagos SET anulado = TRUE, anulado_por = $2, anulado_en = NOW(), motivo_anulacion = $3 WHERE id = $1`, [idPago, idUsuario, motivo]);
}

// ---- Catálogos para las pantallas -----------------------------------------------------

export async function opciones(cliente) {
  const [proveedores, monedas, formas] = await Promise.all([
    cliente.query(
      `SELECT id, codigo, nombre, COALESCE(rtn, '') AS rtn, dias_credito AS "diasCredito" FROM tbl_proveedores WHERE activo ORDER BY lower(nombre)`,
    ),
    cliente.query(`SELECT id, codigo, nombre, simbolo, es_principal AS principal FROM tbl_monedas WHERE activo ORDER BY es_principal DESC, nombre`),
    cliente.query(
      `SELECT id, nombre, es_efectivo AS "esEfectivo", requiere_referencia AS "requiereReferencia"
         FROM tbl_formas_pago WHERE activo AND NOT es_credito ORDER BY id`,
    ),
  ]);
  return { proveedores: proveedores.rows, monedas: monedas.rows, formasPago: formas.rows };
}

export async function proveedor(cliente, id) {
  const { rows } = await cliente.query(`SELECT id, nombre, activo, dias_credito AS "diasCredito" FROM tbl_proveedores WHERE id = $1`, [id]);
  return rows[0] ?? null;
}

export async function moneda(cliente, id) {
  const { rows } = await cliente.query(`SELECT id, codigo, es_principal AS principal, activo FROM tbl_monedas WHERE id = $1`, [id]);
  return rows[0] ?? null;
}

export async function monedaPrincipal(cliente) {
  const { rows } = await cliente.query(`SELECT id FROM tbl_monedas WHERE es_principal LIMIT 1`);
  return rows[0].id;
}

export async function formaPago(cliente, id) {
  const { rows } = await cliente.query(
    `SELECT id, nombre, activo, es_credito AS "esCredito", es_efectivo AS "esEfectivo", requiere_referencia AS "requiereReferencia" FROM tbl_formas_pago WHERE id = $1`,
    [id],
  );
  return rows[0] ?? null;
}

// Último costo de cada producto con este proveedor y si lo surte (para el buscador de la compra).
export async function costosDelProveedor(cliente, idProveedor, ids) {
  if (!ids.length) return new Map();
  // isvAnterior: el ISV con que vino el producto en la última compra recibida de ese proveedor
  const { rows } = await cliente.query(
    `SELECT x.id AS id_producto, pp.ultimo_costo::float8 AS "ultimoCosto", COALESCE(pp.activo, false) AS activo,
            (SELECT d.porcentaje_impuesto::float8 FROM tbl_compras_det d JOIN tbl_compras c ON c.id = d.id_compra
              WHERE c.id_proveedor = $1 AND c.estado = 'recibida' AND d.id_producto = x.id
              ORDER BY c.fecha DESC, d.id DESC LIMIT 1) AS "isvAnterior"
       FROM unnest($2::int[]) AS x(id)
       LEFT JOIN tbl_productos_proveedores pp ON pp.id_proveedor = $1 AND pp.id_producto = x.id`,
    [idProveedor, ids],
  );
  return new Map(rows.map((f) => [f.id_producto, { ultimoCosto: f.ultimoCosto, surte: f.activo, isvAnterior: f.isvAnterior }]));
}

export async function hoy(cliente) {
  const { rows } = await cliente.query(`SELECT to_char(CURRENT_DATE, 'YYYY-MM-DD') AS hoy`);
  return rows[0].hoy;
}
