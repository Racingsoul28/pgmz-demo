// Consultas del panel de Inicio: cifras del día y avisos de la sucursal de la sesión.

// Ventas de hoy (no anuladas). idUsuario: solo las de ese usuario (quien vende sin ventas.ver).
export async function ventasDeHoy(cliente, idSucursal, idUsuario = null) {
  const { rows } = await cliente.query(
    `SELECT COUNT(*)::int AS tickets,
            COALESCE(SUM(v.total * v.tasa_cambio), 0)::float8 AS ventas,
            COALESCE((SELECT SUM(d.cantidad) FROM tbl_ventas_det d JOIN tbl_ventas x ON x.id = d.id_venta
                       WHERE x.id_sucursal = $1 AND x.estado IN ('pagada', 'pendiente') AND x.fecha >= CURRENT_DATE
                         AND ($2::int IS NULL OR x.id_usuario = $2)), 0)::float8 AS articulos,
            COALESCE(SUM(v.saldo * v.tasa_cambio) FILTER (WHERE v.estado = 'pendiente'), 0)::float8 AS "alCredito"
       FROM tbl_ventas v
      WHERE v.id_sucursal = $1 AND v.estado IN ('pagada', 'pendiente') AND v.fecha >= CURRENT_DATE
        AND ($2::int IS NULL OR v.id_usuario = $2)`,
    [idSucursal, idUsuario],
  );
  return rows[0];
}

// Ventas de los últimos 7 días (con hoy), por día, para la gráfica.
export async function ventasDeLaSemana(cliente, idSucursal, idUsuario = null) {
  const { rows } = await cliente.query(
    `SELECT to_char(d.dia, 'YYYY-MM-DD') AS fecha, COALESCE(SUM(v.total * v.tasa_cambio), 0)::float8 AS total, COUNT(v.id)::int AS tickets
       FROM generate_series(CURRENT_DATE - 6, CURRENT_DATE, interval '1 day') AS d(dia)
       LEFT JOIN tbl_ventas v ON v.id_sucursal = $1 AND v.estado IN ('pagada', 'pendiente')
                             AND v.fecha >= d.dia AND v.fecha < d.dia + interval '1 day'
                             AND ($2::int IS NULL OR v.id_usuario = $2)
      GROUP BY d.dia ORDER BY d.dia`,
    [idSucursal, idUsuario],
  );
  return rows;
}

// Créditos de clientes vencidos (ventas de la sucursal con saldo y fecha de vencimiento pasada).
export async function creditosVencidos(cliente, idSucursal) {
  const { rows } = await cliente.query(
    `SELECT COUNT(*)::int AS ventas, COALESCE(SUM(saldo * tasa_cambio), 0)::float8 AS monto
       FROM tbl_ventas WHERE id_sucursal = $1 AND estado = 'pendiente' AND fecha_vencimiento < CURRENT_DATE`,
    [idSucursal],
  );
  return rows[0];
}

// Compras a proveedores vencidas.
export async function comprasVencidas(cliente, idSucursal) {
  const { rows } = await cliente.query(
    `SELECT COUNT(*)::int AS compras, COALESCE(SUM(saldo * tasa_cambio), 0)::float8 AS monto
       FROM tbl_compras WHERE id_sucursal = $1 AND estado = 'recibida' AND saldo > 0 AND fecha_vencimiento < CURRENT_DATE`,
    [idSucursal],
  );
  return rows[0];
}

export async function trasladosPorRecibir(cliente, idSucursal) {
  const { rows } = await cliente.query(`SELECT COUNT(*)::int AS n FROM tbl_inventario_traslados WHERE id_sucursal_destino = $1 AND estado = 'enviado'`, [idSucursal]);
  return rows[0].n;
}

// Rangos fiscales (CAI) activos de las cajas de la sucursal que ya no sirven (vencidos o agotados) o
// están por terminarse según facturacion_alerta_dias / facturacion_alerta_numeros.
// faltaEmisor: hay rangos fiscales pero faltan la razón social o el RTN del negocio.
export async function numeracionFiscal(cliente, idSucursal) {
  const { rows } = await cliente.query(
    `SELECT cj.nombre AS caja, dt.nombre AS documento,
            (n.rango_final - n.numero_actual)::int AS restantes,
            n.fecha_limite_emision - CURRENT_DATE AS dias,
            (n.numero_actual >= n.rango_final OR n.fecha_limite_emision < CURRENT_DATE) AS "sinUso"
       FROM tbl_documentos_numeracion n
       JOIN tbl_cajas cj ON cj.id = n.id_caja
       JOIN tbl_documentos_tipos dt ON dt.id = n.id_documento_tipo
      WHERE n.activo AND dt.es_fiscal AND cj.activo AND cj.id_sucursal = $1
        AND (n.rango_final - n.numero_actual <= fn_parametro_num('facturacion_alerta_numeros', 100)
             OR n.fecha_limite_emision - CURRENT_DATE <= fn_parametro_num('facturacion_alerta_dias', 15))
      ORDER BY cj.nombre, dt.nombre`,
    [idSucursal],
  );
  const { rows: emisor } = await cliente.query(
    `SELECT EXISTS (SELECT 1 FROM tbl_documentos_numeracion n
                      JOIN tbl_cajas cj ON cj.id = n.id_caja
                      JOIN tbl_documentos_tipos dt ON dt.id = n.id_documento_tipo
                     WHERE n.activo AND dt.es_fiscal AND cj.activo AND cj.id_sucursal = $1)
            AND (COALESCE(trim(fn_parametro('negocio_razon_social')), '') = ''
                 OR COALESCE(fn_parametro('negocio_rtn'), '') !~ '^[0-9]{14}$') AS "faltaEmisor"`,
    [idSucursal],
  );
  return { rangos: rows, faltaEmisor: emisor[0].faltaEmisor };
}

// Últimos documentos de hoy en la sucursal, de los tipos que el usuario puede ver.
//   tipos: { ventas, compras, inventario }  →  [{ fecha, tipo, detalle, importe, ruta }]
export async function movimientosDeHoy(cliente, idSucursal, tipos, limite = 8) {
  const partes = [];
  if (tipos.ventas) {
    partes.push(`SELECT v.fecha, 'Venta' AS tipo, COALESCE(v.numero_documento, 'V-' || lpad(v.id::text, 6, '0')) || ' · ' || COALESCE(v.nombre_cliente, cl.nombre) AS detalle,
                        (v.total * v.tasa_cambio)::float8 AS importe, 'ventas/' || v.id AS ruta
                   FROM tbl_ventas v JOIN tbl_clientes cl ON cl.id = v.id_cliente
                  WHERE v.id_sucursal = $1 AND v.estado IN ('pagada', 'pendiente') AND v.fecha >= CURRENT_DATE`);
    partes.push(`SELECT d.fecha, 'Devolución' AS tipo, 'DV-' || lpad(d.id::text, 6, '0') || ' de ' || COALESCE(v.numero_documento, 'V-' || lpad(v.id::text, 6, '0')) AS detalle,
                        (-d.total * v.tasa_cambio)::float8 AS importe, 'ventas/' || v.id AS ruta
                   FROM tbl_ventas_devoluciones d JOIN tbl_ventas v ON v.id = d.id_venta
                  WHERE d.id_sucursal = $1 AND d.estado = 'aplicada' AND d.fecha >= CURRENT_DATE`);
  }
  if (tipos.compras) {
    partes.push(`SELECT c.fecha, 'Compra' AS tipo, 'CO-' || lpad(c.id::text, 6, '0') || ' · ' || p.nombre AS detalle, (c.total * c.tasa_cambio)::float8 AS importe, 'compras/' || c.id AS ruta
                   FROM tbl_compras c JOIN tbl_proveedores p ON p.id = c.id_proveedor
                  WHERE c.id_sucursal = $1 AND c.estado = 'recibida' AND c.fecha >= CURRENT_DATE`);
  }
  if (tipos.inventario) {
    partes.push(`SELECT a.aplicado_en AS fecha, 'Ajuste' AS tipo, 'AJ-' || lpad(a.id::text, 6, '0') || ' · ' || a.motivo AS detalle,
                        (SELECT COALESCE(round(SUM(d.diferencia * COALESCE(d.costo_unitario, 0)), 2), 0) FROM tbl_inventario_ajustes_det d WHERE d.id_inventario_ajuste = a.id)::float8 AS importe,
                        'inventario/ajustes/' || a.id AS ruta
                   FROM tbl_inventario_ajustes a
                  WHERE a.id_sucursal = $1 AND a.estado = 'aplicado' AND a.aplicado_en >= CURRENT_DATE`);
    partes.push(`SELECT CASE WHEN t.id_sucursal_destino = $1 THEN t.fecha_recepcion ELSE t.fecha_envio END AS fecha, 'Traslado' AS tipo,
                        'TR-' || lpad(t.id::text, 6, '0') || CASE WHEN t.id_sucursal_destino = $1 THEN ' desde ' || so.nombre ELSE ' hacia ' || sd.nombre END AS detalle,
                        (SELECT COALESCE(round(SUM(d.cantidad_enviada * d.costo_unitario), 2), 0) FROM tbl_inventario_traslados_det d WHERE d.id_inventario_traslado = t.id)::float8
                          * CASE WHEN t.id_sucursal_destino = $1 THEN 1 ELSE -1 END AS importe,
                        'inventario/traslados/' || t.id AS ruta
                   FROM tbl_inventario_traslados t
                   JOIN tbl_sucursales so ON so.id = t.id_sucursal_origen JOIN tbl_sucursales sd ON sd.id = t.id_sucursal_destino
                  WHERE (t.id_sucursal_origen = $1 AND t.estado IN ('enviado', 'recibido') AND t.fecha_envio >= CURRENT_DATE)
                     OR (t.id_sucursal_destino = $1 AND t.estado = 'recibido' AND t.fecha_recepcion >= CURRENT_DATE)`);
  }
  if (partes.length === 0) return [];
  const { rows } = await cliente.query(`SELECT * FROM (${partes.join(' UNION ALL ')}) m ORDER BY m.fecha DESC LIMIT $2`, [idSucursal, limite]);
  return rows;
}
