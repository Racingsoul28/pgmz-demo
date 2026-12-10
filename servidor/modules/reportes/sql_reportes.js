// Consultas de los reportes (Administración › Reportes). Solo lectura.
//
// Criterios comunes:
//   - Montos en lempiras (cada documento por su tasa de cambio).
//   - Ventas: solo las confirmadas ('pagada' o 'pendiente'); las anuladas no cuentan.
//   - Devoluciones: solo las aplicadas, en la fecha de la devolución (no la de la venta).
//   - Venta = lo cobrado al cliente, con ISV. Utilidad = venta sin ISV - costo; margen = utilidad / venta sin ISV.
//   - Rango de fechas: desde y hasta inclusive, en la zona horaria de la base (America/Tegucigalpa).
//   - costos = false → las consultas no devuelven costo, utilidad, margen ni valor del inventario.

const RANGO_VENTA = `v.id_sucursal = $1 AND v.estado IN ('pagada', 'pendiente') AND v.fecha >= $2::date AND v.fecha < $3::date + 1`;
const RANGO_DEVOLUCION = `d.id_sucursal = $1 AND d.estado = 'aplicada' AND d.fecha >= $2::date AND d.fecha < $3::date + 1`;

// Por línea vendida: venta con ISV, venta sin ISV y costo, en lempiras.
const LINEAS_VENDIDAS = `
  SELECT v.id AS id_venta, v.fecha, v.id_usuario, v.condicion, vd.id_producto, vd.cantidad,
         round(vd.total * v.tasa_cambio, 2)                  AS venta,
         round((vd.total - vd.impuesto) * v.tasa_cambio, 2)  AS venta_sin_isv,
         round(vd.cantidad * vd.costo_unitario, 2)            AS costo
    FROM tbl_ventas v JOIN tbl_ventas_det vd ON vd.id_venta = v.id
   WHERE ${RANGO_VENTA}`;

// Por línea devuelta: lo mismo, en proporción a lo devuelto de la línea original.
const LINEAS_DEVUELTAS = `
  SELECT d.id AS id_devolucion, d.fecha, d.id_usuario, d.forma_reembolso, vd.id_producto, dd.cantidad,
         round(dd.total * v.tasa_cambio, 2)                                                            AS venta,
         round(dd.total * (vd.total - vd.impuesto) / NULLIF(vd.total, 0) * v.tasa_cambio, 2)            AS venta_sin_isv,
         round(dd.cantidad * vd.costo_unitario, 2)                                                      AS costo
    FROM tbl_ventas_devoluciones d
    JOIN tbl_ventas_devoluciones_det dd ON dd.id_venta_devolucion = d.id
    JOIN tbl_ventas_det vd ON vd.id = dd.id_venta_det
    JOIN tbl_ventas v ON v.id = d.id_venta
   WHERE ${RANGO_DEVOLUCION}`;

const sinCostos = (filas, campos) => filas.map((f) => Object.fromEntries(Object.entries(f).filter(([k]) => !campos.includes(k))));
const CAMPOS_COSTO = ['costo', 'utilidad', 'margen', 'costoPromedio', 'valor', 'ultimoCosto', 'costoUnitario'];

// ---------------------------------------------------------------------------
// 1. Ventas por día o por cajero
//    { filas: [{ clave, nombre, facturas, bruto, devoluciones, neto, contado, credito, ticketPromedio, costo, utilidad, margen }] }
// ---------------------------------------------------------------------------
export async function ventas(cliente, { idSucursal, desde, hasta, agrupar, costos }) {
  const porCajero = agrupar === 'cajero';
  const claveVenta = porCajero ? 'v.id_usuario::text' : `to_char(v.fecha, 'YYYY-MM-DD')`;
  const claveDev = porCajero ? 'l.id_usuario::text' : `to_char(l.fecha, 'YYYY-MM-DD')`;
  const { rows } = await cliente.query(
    `WITH cab AS (
       SELECT ${claveVenta} AS clave, count(*) AS facturas,
              sum(round(v.total * v.tasa_cambio, 2)) AS bruto,
              sum(round(v.total * v.tasa_cambio, 2)) FILTER (WHERE v.condicion = 'contado') AS contado,
              sum(round(v.total * v.tasa_cambio, 2)) FILTER (WHERE v.condicion = 'credito') AS credito
         FROM tbl_ventas v WHERE ${RANGO_VENTA} GROUP BY 1
     ), lin AS (
       SELECT ${claveVenta.replace('v.', 'l.')} AS clave, sum(l.venta_sin_isv) AS sin_isv, sum(l.costo) AS costo
         FROM (${LINEAS_VENDIDAS}) l GROUP BY 1
     ), dev AS (
       SELECT ${claveDev} AS clave, sum(l.venta) AS venta, sum(l.venta_sin_isv) AS sin_isv, sum(l.costo) AS costo
         FROM (${LINEAS_DEVUELTAS}) l GROUP BY 1
     ), claves AS (SELECT clave FROM cab UNION SELECT clave FROM dev)
     SELECT k.clave,
            ${porCajero ? `u.nombre` : `k.clave`} AS nombre,
            COALESCE(cab.facturas, 0)::int AS facturas,
            COALESCE(cab.bruto, 0)::float8 AS bruto,
            COALESCE(dev.venta, 0)::float8 AS devoluciones,
            (COALESCE(cab.bruto, 0) - COALESCE(dev.venta, 0))::float8 AS neto,
            COALESCE(cab.contado, 0)::float8 AS contado,
            COALESCE(cab.credito, 0)::float8 AS credito,
            COALESCE(round(cab.bruto / NULLIF(cab.facturas, 0), 2), 0)::float8 AS "ticketPromedio",
            (COALESCE(lin.sin_isv, 0) - COALESCE(dev.sin_isv, 0))::float8 AS "ventaSinIsv",
            (COALESCE(lin.costo, 0) - COALESCE(dev.costo, 0))::float8 AS costo,
            (COALESCE(lin.sin_isv, 0) - COALESCE(dev.sin_isv, 0) - COALESCE(lin.costo, 0) + COALESCE(dev.costo, 0))::float8 AS utilidad,
            round((COALESCE(lin.sin_isv, 0) - COALESCE(dev.sin_isv, 0) - COALESCE(lin.costo, 0) + COALESCE(dev.costo, 0))
                  / NULLIF(COALESCE(lin.sin_isv, 0) - COALESCE(dev.sin_isv, 0), 0) * 100, 1)::float8 AS margen
       FROM claves k
       LEFT JOIN cab USING (clave) LEFT JOIN lin USING (clave) LEFT JOIN dev USING (clave)
       ${porCajero ? 'LEFT JOIN tbl_usuarios u ON u.id = k.clave::int' : ''}
      ORDER BY ${porCajero ? 'neto DESC, nombre' : 'k.clave'}`,
    [idSucursal, desde, hasta],
  );
  return { filas: costos ? rows : sinCostos(rows, CAMPOS_COSTO) };
}

// ---------------------------------------------------------------------------
// 1b. Ventas por forma de pago en el rango. Lo vendido al crédito aparece en la forma «Crédito»
//     (el punto de venta la registra por lo que queda pendiente). Las devoluciones restan.
//     { filas: [{ clave, nombre, operaciones, monto }] }
// ---------------------------------------------------------------------------
export async function ventasFormasPago(cliente, { idSucursal, desde, hasta }) {
  const { rows } = await cliente.query(
    `SELECT f.id::text AS clave, f.nombre, count(DISTINCT v.id)::int AS operaciones,
            sum(round(p.monto_aplicado * p.tasa_cambio, 2))::float8 AS monto
       FROM tbl_ventas v
       JOIN tbl_ventas_pagos p ON p.id_venta = v.id
       JOIN tbl_formas_pago f ON f.id = p.id_forma_pago
      WHERE ${RANGO_VENTA}
      GROUP BY f.id, f.nombre
     UNION ALL
     SELECT 'dev_' || d.forma_reembolso,
            CASE d.forma_reembolso WHEN 'efectivo' THEN 'Devoluciones en efectivo'
                                   WHEN 'abono_credito' THEN 'Devoluciones abonadas al crédito'
                                   ELSE 'Devoluciones por cambio de producto' END,
            count(*)::int, -sum(round(d.total * v.tasa_cambio, 2))::float8
       FROM tbl_ventas_devoluciones d JOIN tbl_ventas v ON v.id = d.id_venta
      WHERE ${RANGO_DEVOLUCION}
      GROUP BY d.forma_reembolso
      ORDER BY monto DESC`,
    [idSucursal, desde, hasta],
  );
  return { filas: rows };
}

// ---------------------------------------------------------------------------
// 2. Productos y utilidad: por producto o por categoría, más los productos con existencia
//    que no se vendieron en el rango.
//    { filas: [{ clave, codigo, nombre, categoria, cantidad, venta, costo, utilidad, margen }], sinMovimiento: [...] }
// ---------------------------------------------------------------------------
export async function productos(cliente, { idSucursal, desde, hasta, agrupar, costos }) {
  const porCategoria = agrupar === 'categoria';
  const clave = porCategoria ? `COALESCE(c.id::text, 'sin')` : 'p.id::text';
  const { rows } = await cliente.query(
    `WITH mov AS (
       SELECT id_producto, cantidad, venta, venta_sin_isv, costo FROM (${LINEAS_VENDIDAS}) l
       UNION ALL
       SELECT id_producto, -cantidad, -venta, -venta_sin_isv, -costo FROM (${LINEAS_DEVUELTAS}) l
     )
     SELECT ${clave} AS clave,
            ${porCategoria ? `NULL::text AS codigo, COALESCE(c.nombre, 'Sin categoría') AS nombre, NULL::text AS categoria, count(DISTINCT p.id)::int AS productos`
                           : `p.codigo, p.nombre || COALESCE(' ' || p.presentacion, '') AS nombre, COALESCE(c.nombre, 'Sin categoría') AS categoria`},
            sum(m.cantidad)::float8 AS cantidad,
            sum(m.venta)::float8 AS venta,
            sum(m.venta_sin_isv)::float8 AS "ventaSinIsv",
            sum(m.costo)::float8 AS costo,
            sum(m.venta_sin_isv - m.costo)::float8 AS utilidad,
            round(sum(m.venta_sin_isv - m.costo) / NULLIF(sum(m.venta_sin_isv), 0) * 100, 1)::float8 AS margen
       FROM mov m
       JOIN tbl_productos p ON p.id = m.id_producto
       LEFT JOIN tbl_productos_categorias c ON c.id = p.id_categoria
      GROUP BY ${porCategoria ? 'c.id, c.nombre' : 'p.id, p.codigo, p.nombre, p.presentacion, c.nombre'}
      ORDER BY venta DESC, nombre`,
    [idSucursal, desde, hasta],
  );

  const { rows: quietos } = await cliente.query(
    `SELECT e.id_producto::text AS clave, e.codigo, e.producto || COALESCE(' ' || e.presentacion, '') AS nombre, e.categoria,
            e.existencia::float8 AS existencia, e.costo_promedio::float8 AS "costoPromedio", e.valor_inventario::float8 AS valor,
            (SELECT max(v.fecha) FROM tbl_ventas v JOIN tbl_ventas_det vd ON vd.id_venta = v.id
              WHERE vd.id_producto = e.id_producto AND v.id_sucursal = $1 AND v.estado IN ('pagada', 'pendiente')) AS "ultimaVenta"
       FROM vw_inventario_existencias e
      WHERE e.id_sucursal = $1 AND e.existencia > 0
        AND NOT EXISTS (SELECT 1 FROM tbl_ventas v JOIN tbl_ventas_det vd ON vd.id_venta = v.id
                         WHERE vd.id_producto = e.id_producto AND ${RANGO_VENTA})
      ORDER BY e.valor_inventario DESC, e.producto`,
    [idSucursal, desde, hasta],
  );
  return {
    filas: costos ? rows : sinCostos(rows, CAMPOS_COSTO),
    sinMovimiento: costos ? quietos : sinCostos(quietos, CAMPOS_COSTO),
  };
}

// ---------------------------------------------------------------------------
// 3. Inventario (al momento): valorizado, por categoría, por reponer y por caducar.
// ---------------------------------------------------------------------------
export async function inventario(cliente, { idSucursal, costos }) {
  const [existencias, categorias, reponer, caducar] = await Promise.all([
    cliente.query(
      `SELECT id_producto::text AS clave, codigo, producto || COALESCE(' ' || presentacion, '') AS nombre, categoria, unidad,
              existencia::float8 AS existencia, stock_minimo::float8 AS "stockMinimo", estado,
              costo_promedio::float8 AS "costoPromedio", valor_inventario::float8 AS valor
         FROM vw_inventario_existencias WHERE id_sucursal = $1
        ORDER BY categoria NULLS LAST, producto`,
      [idSucursal],
    ),
    cliente.query(
      `SELECT COALESCE(categoria, 'Sin categoría') AS clave, COALESCE(categoria, 'Sin categoría') AS nombre,
              count(*)::int AS productos,
              count(*) FILTER (WHERE existencia > 0)::int AS "conExistencia",
              count(*) FILTER (WHERE estado <> 'normal')::int AS "bajoMinimo",
              sum(GREATEST(valor_inventario, 0))::float8 AS valor
         FROM vw_inventario_existencias WHERE id_sucursal = $1
        GROUP BY categoria ORDER BY valor DESC NULLS LAST, nombre`,
      [idSucursal],
    ),
    cliente.query(
      `SELECT id_producto::text AS clave, codigo, producto || COALESCE(' ' || presentacion, '') AS nombre, categoria, unidad,
              existencia::float8 AS existencia, stock_minimo::float8 AS "stockMinimo", stock_maximo::float8 AS "stockMaximo",
              cantidad_sugerida::float8 AS "cantidadSugerida", proveedor, ultimo_costo::float8 AS "ultimoCosto",
              round(cantidad_sugerida * COALESCE(ultimo_costo, costo_promedio), 2)::float8 AS costo
         FROM vw_inventario_por_reponer WHERE id_sucursal = $1
        ORDER BY proveedor NULLS LAST, producto`,
      [idSucursal],
    ),
    cliente.query(
      `SELECT id_lote::text AS clave, codigo, producto AS nombre, numero_lote AS lote, to_char(fecha_caducidad, 'YYYY-MM-DD') AS caducidad,
              dias_para_vencer AS dias, estado, existencia::float8 AS existencia, costo_unitario::float8 AS "costoUnitario",
              round(existencia * costo_unitario, 2)::float8 AS valor
         FROM vw_inventario_por_caducar WHERE id_sucursal = $1
        ORDER BY fecha_caducidad, producto`,
      [idSucursal],
    ),
  ]);
  const limpiar = (filas) => (costos ? filas : sinCostos(filas, CAMPOS_COSTO));
  return {
    existencias: limpiar(existencias.rows),
    categorias: limpiar(categorias.rows),
    reponer: limpiar(reponer.rows),
    caducar: limpiar(caducar.rows),
  };
}

// ---------------------------------------------------------------------------
// 4. Cuentas por cobrar (clientes) o por pagar (proveedores) con antigüedad, al día de hoy.
//    Antigüedad = días desde el vencimiento; sin fecha de vencimiento cuenta como al día.
//    { filas: [{ clave, nombre, telefono, documentos, alDia, d1a30, d31a60, d61a90, mas90, total, vencimientoMasAntiguo }] }
// ---------------------------------------------------------------------------
export async function cuentas(cliente, { idSucursal, tipo }) {
  const deClientes = tipo === 'cobrar';
  const origen = deClientes
    ? `SELECT x.id_cliente AS id_tercero, x.fecha_vencimiento, round(x.saldo * x.tasa_cambio, 2) AS saldo
         FROM tbl_ventas x WHERE x.id_sucursal = $1 AND x.estado = 'pendiente' AND x.saldo > 0`
    : `SELECT x.id_proveedor AS id_tercero, x.fecha_vencimiento, round(x.saldo * x.tasa_cambio, 2) AS saldo
         FROM tbl_compras x WHERE x.id_sucursal = $1 AND x.estado = 'recibida' AND x.saldo > 0`;
  const tercero = deClientes ? 'tbl_clientes' : 'tbl_proveedores';
  const { rows } = await cliente.query(
    `WITH docs AS (SELECT *, GREATEST(CURRENT_DATE - fecha_vencimiento, 0) AS dias FROM (${origen}) o)
     SELECT t.id::text AS clave, t.nombre, t.telefono, count(*)::int AS documentos,
            COALESCE(sum(saldo) FILTER (WHERE fecha_vencimiento IS NULL OR dias = 0), 0)::float8 AS "alDia",
            COALESCE(sum(saldo) FILTER (WHERE dias BETWEEN 1 AND 30), 0)::float8 AS d1a30,
            COALESCE(sum(saldo) FILTER (WHERE dias BETWEEN 31 AND 60), 0)::float8 AS d31a60,
            COALESCE(sum(saldo) FILTER (WHERE dias BETWEEN 61 AND 90), 0)::float8 AS d61a90,
            COALESCE(sum(saldo) FILTER (WHERE dias > 90), 0)::float8 AS mas90,
            sum(saldo)::float8 AS total,
            to_char(min(fecha_vencimiento), 'YYYY-MM-DD') AS "vencimientoMasAntiguo"
       FROM docs d JOIN ${tercero} t ON t.id = d.id_tercero
      GROUP BY t.id, t.nombre, t.telefono
      ORDER BY (sum(saldo) FILTER (WHERE dias > 0)) DESC NULLS LAST, total DESC, t.nombre`,
    [idSucursal],
  );
  return { filas: rows };
}

// ---------------------------------------------------------------------------
// 5. Cierres de caja: turnos abiertos en el rango y resumen por cajero.
// ---------------------------------------------------------------------------
export async function caja(cliente, { idSucursal, desde, hasta }) {
  const { rows } = await cliente.query(
    `SELECT id_turno::text AS clave, caja, cajero, fecha_apertura AS apertura, fecha_cierre AS cierre, estado,
            monto_inicial::float8 AS inicial, ventas_efectivo::float8 AS "ventasEfectivo", abonos_efectivo::float8 AS abonos,
            entradas::float8 AS entradas, salidas::float8 AS salidas, devoluciones::float8 AS devoluciones,
            pagos_proveedores::float8 AS "pagosProveedores", monto_esperado::float8 AS esperado,
            monto_contado::float8 AS contado, diferencia::float8 AS diferencia
       FROM vw_cajas_turnos_resumen
      WHERE id_sucursal = $1 AND fecha_apertura >= $2::date AND fecha_apertura < $3::date + 1
      ORDER BY fecha_apertura DESC`,
    [idSucursal, desde, hasta],
  );
  const porCajero = new Map();
  for (const t of rows) {
    const c = porCajero.get(t.cajero) ?? { clave: t.cajero, nombre: t.cajero, turnos: 0, abiertos: 0, faltantes: 0, sobrantes: 0, diferencia: 0 };
    c.turnos += 1;
    if (t.estado !== 'cerrado') c.abiertos += 1;
    else {
      const d = t.diferencia ?? 0;
      if (d < 0) c.faltantes += d;
      if (d > 0) c.sobrantes += d;
      c.diferencia += d;
    }
    porCajero.set(t.cajero, c);
  }
  const redondear = (n) => Math.round(n * 100) / 100;
  const cajeros = [...porCajero.values()]
    .map((c) => ({ ...c, faltantes: redondear(c.faltantes), sobrantes: redondear(c.sobrantes), diferencia: redondear(c.diferencia) }))
    .sort((a, b) => a.diferencia - b.diferencia || a.nombre.localeCompare(b.nombre));
  return { turnos: rows, cajeros };
}

// ---------------------------------------------------------------------------
// 6. Libros fiscales (reportes.fiscales): ventas con documento fiscal y compras recibidas.
//    Las anuladas aparecen en el libro de ventas con importes en cero y las notas de crédito
//    restando, con la factura que modifican (lo hace la vista, sql_16).
// ---------------------------------------------------------------------------
export async function libroVentas(cliente, { idSucursal, desde, hasta }) {
  const { rows } = await cliente.query(
    `SELECT numero_documento AS clave, to_char(fecha, 'YYYY-MM-DD') AS fecha, documento, numero_documento AS numero, cai,
            cliente, rtn_cliente AS rtn, estado,
            importe_exento::float8 AS exento, importe_exonerado::float8 AS exonerado,
            importe_gravado_15::float8 AS gravado15, importe_gravado_18::float8 AS gravado18,
            isv_15::float8 AS isv15, isv_18::float8 AS isv18, total::float8 AS total,
            orden_compra_exenta AS "ordenExenta", constancia_exonerado AS "constanciaExonerado", registro_sag AS "registroSag",
            documento_modificado AS modifica
       FROM vw_ventas_libro_fiscal
      WHERE id_sucursal = $1 AND fecha BETWEEN $2::date AND $3::date
      ORDER BY fecha, numero_documento`,
    [idSucursal, desde, hasta],
  );
  return { filas: rows };
}

export async function libroCompras(cliente, { idSucursal, desde, hasta }) {
  const { rows } = await cliente.query(
    `SELECT row_number() OVER (ORDER BY fecha, proveedor, numero_factura)::text AS clave,
            to_char(fecha, 'YYYY-MM-DD') AS fecha, proveedor, rtn_proveedor AS rtn, numero_factura AS numero, cai_proveedor AS cai,
            importe_exento::float8 AS exento, importe_gravado_15::float8 AS gravado15, importe_gravado_18::float8 AS gravado18,
            isv_15::float8 AS isv15, isv_18::float8 AS isv18, total::float8 AS total
       FROM vw_compras_libro_fiscal
      WHERE id_sucursal = $1 AND fecha::date BETWEEN $2::date AND $3::date
      ORDER BY fecha, proveedor, numero_factura`,
    [idSucursal, desde, hasta],
  );
  return { filas: rows };
}
