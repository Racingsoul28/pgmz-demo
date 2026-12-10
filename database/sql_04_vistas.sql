-- =============================================================================
-- PGMZ · 04 · VISTAS
-- Importes "_lps" = convertidos a lempiras (importe × tasa de cambio).
-- =============================================================================

-- =============================================================================
-- PRODUCTOS E INVENTARIO
-- =============================================================================

CREATE VIEW vw_productos_catalogo AS
SELECT
  p.id               AS id_producto,
  p.codigo,
  p.nombre,
  p.descripcion,
  p.presentacion,
  c.id               AS id_categoria,
  c.nombre           AS categoria,
  m.nombre           AS marca,
  u.codigo           AS unidad,
  u.permite_decimales,
  i.codigo           AS impuesto,
  i.porcentaje       AS porcentaje_impuesto,
  cb.codigo_barras   AS codigo_barras,
  p.controla_existencia,
  p.controla_caducidad,
  p.activo
FROM tbl_productos p
JOIN tbl_productos_categorias c ON c.id = p.id_categoria
JOIN tbl_productos_unidades u   ON u.id = p.id_unidad
JOIN tbl_impuestos i            ON i.id = p.id_impuesto
LEFT JOIN tbl_productos_marcas m   ON m.id = p.id_marca
LEFT JOIN tbl_productos_codigos cb ON cb.id_producto = p.id AND cb.es_principal;

CREATE VIEW vw_productos_precios_vigentes AS
SELECT
  pp.id_sucursal,
  s.nombre                                            AS sucursal,
  p.id                                                AS id_producto,
  p.codigo,
  p.nombre                                            AS producto,
  p.presentacion,
  pp.precio,
  i.porcentaje                                        AS porcentaje_impuesto,
  round(pp.precio / (1 + i.porcentaje / 100), 2)      AS precio_sin_isv,
  inv.costo_promedio,
  CASE WHEN pp.precio > 0 THEN
    round((pp.precio / (1 + i.porcentaje / 100) - COALESCE(inv.costo_promedio, 0))
          / (pp.precio / (1 + i.porcentaje / 100)) * 100, 2)
  END                                                 AS margen_porcentaje,
  COALESCE(inv.existencia, 0)                         AS existencia,
  pp.vigente_desde
FROM tbl_productos_precios pp
JOIN tbl_productos p  ON p.id = pp.id_producto
JOIN tbl_sucursales s ON s.id = pp.id_sucursal
JOIN tbl_impuestos i  ON i.id = p.id_impuesto
LEFT JOIN tbl_inventario inv ON inv.id_sucursal = pp.id_sucursal AND inv.id_producto = pp.id_producto
WHERE pp.vigente_hasta IS NULL AND p.activo;

CREATE VIEW vw_inventario_existencias AS
SELECT
  inv.id_sucursal,
  s.nombre                                   AS sucursal,
  p.id                                       AS id_producto,
  p.codigo,
  p.nombre                                   AS producto,
  p.presentacion,
  c.nombre                                   AS categoria,
  u.codigo                                   AS unidad,
  inv.existencia,
  inv.stock_minimo,
  inv.stock_maximo,
  inv.costo_promedio,
  round(inv.existencia * inv.costo_promedio, 2) AS valor_inventario,
  CASE
    WHEN inv.existencia <= 0 THEN 'agotado'
    WHEN inv.existencia <= inv.stock_minimo THEN 'bajo'
    ELSE 'normal'
  END                                        AS estado,
  inv.ubicacion,
  p.controla_caducidad,
  inv.actualizado_en
FROM tbl_inventario inv
JOIN tbl_productos p            ON p.id = inv.id_producto
JOIN tbl_sucursales s           ON s.id = inv.id_sucursal
JOIN tbl_productos_categorias c ON c.id = p.id_categoria
JOIN tbl_productos_unidades u   ON u.id = p.id_unidad
WHERE p.activo AND p.controla_existencia;

CREATE VIEW vw_inventario_por_reponer AS
SELECT
  e.*,
  GREATEST(COALESCE(e.stock_maximo, e.stock_minimo * 2) - e.existencia, 0) AS cantidad_sugerida,
  pr.id      AS id_proveedor,
  pr.nombre  AS proveedor,
  pp.ultimo_costo
FROM vw_inventario_existencias e
LEFT JOIN tbl_productos_proveedores pp ON pp.id_producto = e.id_producto AND pp.es_preferido
LEFT JOIN tbl_proveedores pr           ON pr.id = pp.id_proveedor
WHERE e.stock_minimo > 0 AND e.existencia <= e.stock_minimo;

CREATE VIEW vw_inventario_lotes AS
SELECT
  l.id                                    AS id_lote,
  l.id_sucursal,
  s.nombre                                AS sucursal,
  p.id                                    AS id_producto,
  p.codigo,
  p.nombre                                AS producto,
  l.numero_lote,
  l.fecha_caducidad,
  l.fecha_ingreso,
  l.existencia,
  l.costo_unitario,
  l.fecha_caducidad - CURRENT_DATE        AS dias_para_vencer,
  COALESCE(p.dias_alerta_caducidad, fn_parametro_num('inventario_dias_alerta_caducidad', 7)::INT) AS dias_alerta,
  CASE
    WHEN l.fecha_caducidad < CURRENT_DATE THEN 'vencido'
    WHEN l.fecha_caducidad - CURRENT_DATE
         <= COALESCE(p.dias_alerta_caducidad, fn_parametro_num('inventario_dias_alerta_caducidad', 7)::INT)
      THEN 'por_vencer'
    ELSE 'vigente'
  END                                     AS estado
FROM tbl_inventario_lotes l
JOIN tbl_productos p  ON p.id = l.id_producto
JOIN tbl_sucursales s ON s.id = l.id_sucursal
WHERE NOT l.agotado;

CREATE VIEW vw_inventario_por_caducar AS
SELECT * FROM vw_inventario_lotes WHERE estado <> 'vigente';

CREATE VIEW vw_inventario_kardex AS
SELECT
  m.id,
  m.fecha,
  m.id_sucursal,
  s.nombre                     AS sucursal,
  m.id_producto,
  p.codigo,
  p.nombre                     AS producto,
  m.id_lote,
  l.numero_lote,
  l.fecha_caducidad,
  t.codigo                     AS tipo_codigo,
  t.nombre                     AS tipo,
  t.efecto,
  m.cantidad * t.efecto        AS cantidad,
  m.costo_unitario,
  round(m.cantidad * m.costo_unitario, 2) AS costo_total,
  m.existencia_resultante,
  m.origen_tabla,
  m.origen_id,
  m.origen_det_id,
  u.nombre                     AS usuario,
  m.observacion
FROM tbl_inventario_movimientos m
JOIN tbl_inventario_movimientos_tipos t ON t.id = m.id_movimiento_tipo
JOIN tbl_productos p                    ON p.id = m.id_producto
JOIN tbl_sucursales s                   ON s.id = m.id_sucursal
LEFT JOIN tbl_inventario_lotes l        ON l.id = m.id_lote
LEFT JOIN tbl_usuarios u                ON u.id = m.id_usuario;

-- Últimos documentos que movieron inventario (panel de inicio)
CREATE VIEW vw_inventario_movimientos_recientes AS
SELECT v.id_sucursal, v.fecha, 'Venta'::TEXT AS tipo,
       dt.nombre || ' ' || v.numero_documento AS detalle,
       round(v.total * v.tasa_cambio, 2) AS importe_lps,
       'tbl_ventas'::TEXT AS origen_tabla, v.id AS origen_id
FROM tbl_ventas v JOIN tbl_documentos_tipos dt ON dt.id = v.id_documento_tipo
WHERE v.estado IN ('pagada', 'pendiente')
UNION ALL
SELECT c.id_sucursal, c.fecha, 'Entrada',
       'Compra a ' || pr.nombre,
       round(c.total * c.tasa_cambio, 2),
       'tbl_compras', c.id
FROM tbl_compras c JOIN tbl_proveedores pr ON pr.id = c.id_proveedor
WHERE c.estado = 'recibida'
UNION ALL
SELECT a.id_sucursal, a.aplicado_en, 'Ajuste',
       initcap(a.motivo) || COALESCE(': ' || a.observacion, ''),
       COALESCE((SELECT round(sum(d.diferencia * d.costo_unitario), 2)
                 FROM tbl_inventario_ajustes_det d WHERE d.id_inventario_ajuste = a.id), 0),
       'tbl_inventario_ajustes', a.id
FROM tbl_inventario_ajustes a
WHERE a.estado = 'aplicado';

-- =============================================================================
-- VENTAS Y COMPRAS
-- =============================================================================

CREATE VIEW vw_ventas_resumen AS
SELECT
  v.id                               AS id_venta,
  v.id_sucursal,
  s.nombre                           AS sucursal,
  cj.nombre                          AS caja,
  dt.nombre                          AS documento,
  v.numero_documento,
  v.fecha,
  v.id_cliente,
  COALESCE(v.nombre_cliente, cl.nombre) AS cliente,
  COALESCE(v.rtn_cliente, cl.rtn)       AS rtn_cliente,
  u.nombre                           AS cajero,
  v.condicion,
  v.fecha_vencimiento,
  mo.codigo                          AS moneda,
  v.tasa_cambio,
  v.total,
  round(v.total * v.tasa_cambio, 2)  AS total_lps,
  v.saldo,
  v.estado,
  (SELECT string_agg(DISTINCT f.nombre, ', ')
   FROM tbl_ventas_pagos p JOIN tbl_formas_pago f ON f.id = p.id_forma_pago
   WHERE p.id_venta = v.id)          AS formas_pago
FROM tbl_ventas v
JOIN tbl_sucursales s        ON s.id = v.id_sucursal
JOIN tbl_cajas_turnos ct     ON ct.id = v.id_caja_turno
JOIN tbl_cajas cj            ON cj.id = ct.id_caja
JOIN tbl_documentos_tipos dt ON dt.id = v.id_documento_tipo
JOIN tbl_clientes cl         ON cl.id = v.id_cliente
JOIN tbl_usuarios u          ON u.id = v.id_usuario
JOIN tbl_monedas mo          ON mo.id = v.id_moneda;

-- Resumen por sucursal y día (ventas confirmadas, sin restar devoluciones)
CREATE VIEW vw_ventas_diarias AS
WITH det AS (
  SELECT
    d.id_venta,
    sum(d.cantidad) AS articulos,
    sum(round((d.total - d.impuesto) * v.tasa_cambio, 2) - round(d.cantidad * d.costo_unitario, 2)) AS utilidad
  FROM tbl_ventas_det d
  JOIN tbl_ventas v ON v.id = d.id_venta
  GROUP BY d.id_venta
)
SELECT
  v.id_sucursal,
  s.nombre                                         AS sucursal,
  v.fecha::DATE                                    AS dia,
  count(*)                                         AS facturas,
  sum(round(v.total * v.tasa_cambio, 2))           AS total_lps,
  round(avg(v.total * v.tasa_cambio), 2)           AS ticket_promedio,
  sum(det.articulos)                               AS articulos,
  sum(det.utilidad)                                AS utilidad_bruta,
  sum(round(v.total * v.tasa_cambio, 2)) FILTER (WHERE v.condicion = 'credito') AS total_credito_lps
FROM tbl_ventas v
JOIN tbl_sucursales s ON s.id = v.id_sucursal
JOIN det ON det.id_venta = v.id
WHERE v.estado IN ('pagada', 'pendiente')
GROUP BY v.id_sucursal, s.nombre, v.fecha::DATE;

-- Ventas por producto y día (filtrar por rango de fechas y agrupar)
CREATE VIEW vw_ventas_productos AS
SELECT
  v.id_sucursal,
  v.fecha::DATE                                       AS dia,
  p.id                                                AS id_producto,
  p.codigo,
  p.nombre                                            AS producto,
  c.nombre                                            AS categoria,
  sum(d.cantidad)                                     AS cantidad,
  sum(round(d.total * v.tasa_cambio, 2))              AS importe_lps,
  sum(round(d.cantidad * d.costo_unitario, 2))        AS costo_lps,
  sum(round((d.total - d.impuesto) * v.tasa_cambio, 2) - round(d.cantidad * d.costo_unitario, 2)) AS utilidad_lps
FROM tbl_ventas_det d
JOIN tbl_ventas v               ON v.id = d.id_venta
JOIN tbl_productos p            ON p.id = d.id_producto
JOIN tbl_productos_categorias c ON c.id = p.id_categoria
WHERE v.estado IN ('pagada', 'pendiente')
GROUP BY v.id_sucursal, v.fecha::DATE, p.id, p.codigo, p.nombre, c.nombre;

-- Libro de ventas (documentos fiscales). Las anuladas aparecen en cero.
CREATE VIEW vw_ventas_libro_fiscal AS
SELECT
  v.fecha::DATE                                             AS fecha,
  v.id_sucursal,
  s.nombre                                                  AS sucursal,
  dt.nombre                                                 AS documento,
  v.numero_documento,
  n.cai,
  COALESCE(v.nombre_cliente, cl.nombre)                     AS cliente,
  COALESCE(v.rtn_cliente, cl.rtn)                           AS rtn_cliente,
  v.estado,
  CASE WHEN v.estado = 'anulada' THEN 0 ELSE round(v.importe_exento * v.tasa_cambio, 2) END     AS importe_exento,
  CASE WHEN v.estado = 'anulada' THEN 0 ELSE round(v.importe_exonerado * v.tasa_cambio, 2) END  AS importe_exonerado,
  CASE WHEN v.estado = 'anulada' THEN 0 ELSE round(v.importe_gravado_15 * v.tasa_cambio, 2) END AS importe_gravado_15,
  CASE WHEN v.estado = 'anulada' THEN 0 ELSE round(v.importe_gravado_18 * v.tasa_cambio, 2) END AS importe_gravado_18,
  CASE WHEN v.estado = 'anulada' THEN 0 ELSE round(v.isv_15 * v.tasa_cambio, 2) END             AS isv_15,
  CASE WHEN v.estado = 'anulada' THEN 0 ELSE round(v.isv_18 * v.tasa_cambio, 2) END             AS isv_18,
  CASE WHEN v.estado = 'anulada' THEN 0 ELSE round(v.total * v.tasa_cambio, 2) END              AS total,
  v.orden_compra_exenta,
  v.constancia_exonerado,
  v.registro_sag
FROM tbl_ventas v
JOIN tbl_documentos_tipos dt ON dt.id = v.id_documento_tipo AND dt.es_fiscal
JOIN tbl_sucursales s        ON s.id = v.id_sucursal
JOIN tbl_clientes cl         ON cl.id = v.id_cliente
LEFT JOIN tbl_documentos_numeracion n ON n.id = v.id_documento_numeracion
WHERE v.numero_documento IS NOT NULL;

CREATE VIEW vw_compras_resumen AS
SELECT
  c.id                               AS id_compra,
  c.id_sucursal,
  s.nombre                           AS sucursal,
  c.id_proveedor,
  pr.nombre                          AS proveedor,
  c.numero_factura,
  c.fecha,
  c.condicion,
  c.fecha_vencimiento,
  CASE WHEN c.saldo > 0 AND c.fecha_vencimiento < CURRENT_DATE
       THEN CURRENT_DATE - c.fecha_vencimiento END AS dias_vencida,
  mo.codigo                          AS moneda,
  c.tasa_cambio,
  c.total,
  round(c.total * c.tasa_cambio, 2)  AS total_lps,
  c.saldo,
  round(c.saldo * c.tasa_cambio, 2)  AS saldo_lps,
  c.estado,
  u.nombre                           AS registrada_por
FROM tbl_compras c
JOIN tbl_sucursales s   ON s.id = c.id_sucursal
JOIN tbl_proveedores pr ON pr.id = c.id_proveedor
JOIN tbl_monedas mo     ON mo.id = c.id_moneda
JOIN tbl_usuarios u     ON u.id = c.id_usuario;

CREATE VIEW vw_compras_libro_fiscal AS
SELECT
  c.fecha::DATE                                AS fecha,
  c.id_sucursal,
  pr.nombre                                    AS proveedor,
  pr.rtn                                       AS rtn_proveedor,
  c.numero_factura,
  c.cai_proveedor,
  round(c.importe_exento * c.tasa_cambio, 2)     AS importe_exento,
  round(c.importe_gravado_15 * c.tasa_cambio, 2) AS importe_gravado_15,
  round(c.importe_gravado_18 * c.tasa_cambio, 2) AS importe_gravado_18,
  round(c.isv_15 * c.tasa_cambio, 2)             AS isv_15,
  round(c.isv_18 * c.tasa_cambio, 2)             AS isv_18,
  round(c.total * c.tasa_cambio, 2)              AS total
FROM tbl_compras c
JOIN tbl_proveedores pr ON pr.id = c.id_proveedor
WHERE c.estado = 'recibida';

-- =============================================================================
-- SALDOS
-- =============================================================================

CREATE VIEW vw_clientes_saldos AS
SELECT
  cl.id                                    AS id_cliente,
  cl.codigo,
  cl.nombre,
  cl.telefono,
  cl.limite_credito,
  COALESCE(v.total_credito, 0)             AS total_credito,
  COALESCE(a.total_abonos, 0)              AS total_abonos,
  COALESCE(v.saldo, 0)                     AS saldo,
  COALESCE(v.saldo_vencido, 0)             AS saldo_vencido,
  cl.limite_credito - COALESCE(v.saldo, 0) AS credito_disponible,
  v.ventas_pendientes,
  v.vencimiento_mas_antiguo
FROM tbl_clientes cl
LEFT JOIN (
  SELECT id_cliente,
         sum(round(total * tasa_cambio, 2)) AS total_credito,
         sum(round(saldo * tasa_cambio, 2)) AS saldo,
         sum(round(saldo * tasa_cambio, 2)) FILTER (WHERE fecha_vencimiento < CURRENT_DATE) AS saldo_vencido,
         count(*) FILTER (WHERE saldo > 0)  AS ventas_pendientes,
         min(fecha_vencimiento) FILTER (WHERE saldo > 0) AS vencimiento_mas_antiguo
  FROM tbl_ventas
  WHERE condicion = 'credito' AND estado IN ('pagada', 'pendiente')
  GROUP BY id_cliente
) v ON v.id_cliente = cl.id
LEFT JOIN (
  SELECT id_cliente, sum(round(monto * tasa_cambio, 2)) AS total_abonos
  FROM tbl_clientes_abonos WHERE NOT anulado
  GROUP BY id_cliente
) a ON a.id_cliente = cl.id
WHERE cl.permite_credito OR v.id_cliente IS NOT NULL;

CREATE VIEW vw_proveedores_saldos AS
SELECT
  pr.id                         AS id_proveedor,
  pr.codigo,
  pr.nombre,
  pr.telefono,
  COALESCE(c.total_credito, 0)  AS total_credito,
  COALESCE(p.total_pagos, 0)    AS total_pagos,
  COALESCE(c.saldo, 0)          AS saldo,
  COALESCE(c.saldo_vencido, 0)  AS saldo_vencido,
  c.compras_pendientes,
  c.vencimiento_mas_antiguo
FROM tbl_proveedores pr
LEFT JOIN (
  SELECT id_proveedor,
         sum(round(total * tasa_cambio, 2)) AS total_credito,
         sum(round(saldo * tasa_cambio, 2)) AS saldo,
         sum(round(saldo * tasa_cambio, 2)) FILTER (WHERE fecha_vencimiento < CURRENT_DATE) AS saldo_vencido,
         count(*) FILTER (WHERE saldo > 0)  AS compras_pendientes,
         min(fecha_vencimiento) FILTER (WHERE saldo > 0) AS vencimiento_mas_antiguo
  FROM tbl_compras
  WHERE condicion = 'credito' AND estado = 'recibida'
  GROUP BY id_proveedor
) c ON c.id_proveedor = pr.id
LEFT JOIN (
  SELECT id_proveedor, sum(round(monto * tasa_cambio, 2)) AS total_pagos
  FROM tbl_proveedores_pagos WHERE NOT anulado
  GROUP BY id_proveedor
) p ON p.id_proveedor = pr.id
WHERE c.id_proveedor IS NOT NULL;

-- =============================================================================
-- CAJA Y DOCUMENTOS
-- =============================================================================

CREATE VIEW vw_cajas_turnos_resumen AS
SELECT
  t.id                 AS id_turno,
  cj.id_sucursal,
  s.nombre             AS sucursal,
  cj.nombre            AS caja,
  u.nombre             AS cajero,
  t.fecha_apertura,
  t.fecha_cierre,
  t.estado,
  e.monto_inicial,
  e.ventas_efectivo,
  e.abonos_efectivo,
  e.entradas,
  e.salidas,
  e.devoluciones,
  e.pagos_proveedores,
  e.monto_esperado,
  t.monto_contado,
  t.diferencia
FROM tbl_cajas_turnos t
JOIN tbl_cajas cj     ON cj.id = t.id_caja
JOIN tbl_sucursales s ON s.id = cj.id_sucursal
JOIN tbl_usuarios u   ON u.id = t.id_usuario
CROSS JOIN LATERAL fn_cajas_turno_efectivo(t.id) e;

CREATE VIEW vw_documentos_numeracion_estado AS
SELECT
  n.id                                   AS id_numeracion,
  cj.id_sucursal,
  s.nombre                               AS sucursal,
  cj.nombre                              AS caja,
  dt.nombre                              AS documento,
  n.cai,
  n.rango_inicial,
  n.rango_final,
  n.numero_actual,
  n.rango_final - n.numero_actual        AS numeros_restantes,
  n.fecha_limite_emision,
  n.fecha_limite_emision - CURRENT_DATE  AS dias_restantes,
  (n.rango_final - n.numero_actual <= fn_parametro_num('facturacion_alerta_numeros', 100)
   OR n.fecha_limite_emision - CURRENT_DATE <= fn_parametro_num('facturacion_alerta_dias', 15)) AS alerta,
  n.activo
FROM tbl_documentos_numeracion n
JOIN tbl_cajas cj            ON cj.id = n.id_caja
JOIN tbl_sucursales s        ON s.id = cj.id_sucursal
JOIN tbl_documentos_tipos dt ON dt.id = n.id_documento_tipo;

-- =============================================================================
-- ADMINISTRACIÓN
-- =============================================================================

-- Permisos efectivos = heredados del tipo + adicionales vigentes
CREATE VIEW vw_usuarios_permisos AS
SELECT u.id AS id_usuario, u.usuario, p.id AS id_permiso, p.codigo, p.modulo, p.nombre, 'heredado'::TEXT AS origen
FROM tbl_usuarios u
JOIN tbl_permisos_perfiles pp ON pp.id_usuario_tipo = u.id_usuario_tipo
JOIN tbl_permisos p           ON p.id = pp.id_permiso
WHERE u.activo AND p.activo
UNION
SELECT u.id, u.usuario, p.id, p.codigo, p.modulo, p.nombre, 'adicional'
FROM tbl_usuarios u
JOIN tbl_permisos_usuarios pu ON pu.id_usuario = u.id
JOIN tbl_permisos p           ON p.id = pu.id_permiso
WHERE u.activo AND p.activo AND (pu.vence_en IS NULL OR pu.vence_en > NOW())
  AND NOT EXISTS (SELECT 1 FROM tbl_permisos_perfiles pp
                  WHERE pp.id_usuario_tipo = u.id_usuario_tipo AND pp.id_permiso = p.id);

CREATE VIEW vw_usuarios_sesiones_activas AS
SELECT
  se.id           AS id_sesion,
  u.id            AS id_usuario,
  u.usuario,
  u.nombre,
  s.nombre        AS sucursal,
  se.creada_en,
  se.ultimo_uso,
  se.expira_en,
  se.ip,
  se.dispositivo
FROM tbl_usuarios_sesiones se
JOIN tbl_usuarios u        ON u.id = se.id_usuario
LEFT JOIN tbl_sucursales s ON s.id = se.id_sucursal
WHERE se.revocada_en IS NULL AND se.expira_en > NOW();

-- Última tasa usada en cada moneda (para sugerirla en compras y ventas)
CREATE VIEW vw_monedas_ultima_tasa AS
WITH tasas AS (
  SELECT id_moneda, tasa_cambio, fecha FROM tbl_ventas WHERE estado <> 'en_proceso'
  UNION ALL SELECT id_moneda, tasa_cambio, fecha FROM tbl_compras WHERE estado <> 'borrador'
  UNION ALL SELECT p.id_moneda, p.tasa_cambio, v.fecha FROM tbl_ventas_pagos p JOIN tbl_ventas v ON v.id = p.id_venta
  UNION ALL SELECT id_moneda, tasa_cambio, fecha FROM tbl_clientes_abonos
  UNION ALL SELECT id_moneda, tasa_cambio, fecha FROM tbl_proveedores_pagos
),
ultima AS (
  SELECT DISTINCT ON (id_moneda) id_moneda, tasa_cambio, fecha
  FROM tasas
  ORDER BY id_moneda, fecha DESC
)
SELECT
  m.id                                                       AS id_moneda,
  m.codigo,
  m.simbolo,
  m.es_principal,
  CASE WHEN m.es_principal THEN 1 ELSE u.tasa_cambio END     AS ultima_tasa,
  u.fecha                                                    AS fecha_ultima_tasa
FROM tbl_monedas m
LEFT JOIN ultima u ON u.id_moneda = m.id
WHERE m.activo;

CREATE VIEW vw_parametros AS
SELECT
  p.id,
  p.clave,
  p.valor,
  p.tipo_dato,
  p.nombre,
  p.descripcion,
  p.editable,
  t.id         AS id_parametro_tipo,
  t.titulo     AS grupo,
  t.orden      AS orden_grupo,
  pe.codigo    AS permiso_requerido,
  p.actualizado_en
FROM tbl_parametros p
JOIN tbl_parametros_tipos t ON t.id = p.id_parametro_tipo
JOIN tbl_permisos pe        ON pe.id = t.id_permiso;
