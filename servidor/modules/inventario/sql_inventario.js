// Consultas del aplicativo Inventario: existencias, lotes, kardex y configuración por sucursal.

const sinTildes = (expr) => `translate(lower(${expr}), 'áéíóúüàèìòùñ', 'aeiouuaeioun')`;

// Días de aviso de caducidad de un producto (el suyo o el general).
const DIAS_ALERTA = `COALESCE(p.dias_alerta_caducidad, fn_parametro_num('inventario_dias_alerta_caducidad', 7)::int)`;

// Productos activos que controlan existencia, con su fila de inventario en la sucursal $1
// (sin fila = nunca han tenido movimientos: existencia 0 y el mínimo base del producto).
const SELECT_EXISTENCIA = `
  SELECT p.id, p.codigo, p.nombre, COALESCE(p.presentacion, '') AS presentacion, p.activo,
         c.nombre AS categoria, un.codigo AS unidad, un.permite_decimales AS "permiteDecimales",
         p.controla_caducidad AS "controlaCaducidad",
         COALESCE(inv.existencia, 0)::float8 AS existencia,
         COALESCE(inv.stock_minimo, p.stock_minimo_base)::float8 AS "stockMinimo",
         inv.stock_maximo::float8 AS "stockMaximo",
         COALESCE(inv.costo_promedio, 0)::float8 AS "costoPromedio",
         round(COALESCE(inv.existencia, 0) * COALESCE(inv.costo_promedio, 0), 2)::float8 AS valor,
         COALESCE(inv.ubicacion, '') AS ubicacion,
         inv.actualizado_en AS "actualizadoEn",
         CASE WHEN COALESCE(inv.existencia, 0) <= 0 THEN 'agotado'
              WHEN COALESCE(inv.existencia, 0) <= COALESCE(inv.stock_minimo, p.stock_minimo_base) THEN 'bajo'
              ELSE 'normal' END AS estado,
         lt.vencidos::int, lt.por_vencer::int AS "porVencer", to_char(lt.proximo, 'YYYY-MM-DD') AS "proximoVencimiento"
    FROM tbl_productos p
    JOIN tbl_productos_categorias c ON c.id = p.id_categoria
    JOIN tbl_productos_unidades un ON un.id = p.id_unidad
    LEFT JOIN tbl_inventario inv ON inv.id_producto = p.id AND inv.id_sucursal = $1
    LEFT JOIN LATERAL (
      SELECT COUNT(*) FILTER (WHERE l.fecha_caducidad < CURRENT_DATE) AS vencidos,
             COUNT(*) FILTER (WHERE l.fecha_caducidad >= CURRENT_DATE AND l.fecha_caducidad - CURRENT_DATE <= ${DIAS_ALERTA}) AS por_vencer,
             MIN(l.fecha_caducidad) AS proximo
        FROM tbl_inventario_lotes l
       WHERE l.id_sucursal = $1 AND l.id_producto = p.id AND NOT l.agotado
    ) lt ON p.controla_caducidad
   WHERE p.controla_existencia`;

// Lista paginada. filtros: { buscar, idCategoria, estado: 'todos'|'bajo'|'agotados'|'conExistencia'|'caducidad' }
//   → { productos, total, resumen }
export async function listarExistencias(cliente, { idSucursal, buscar, idCategoria, estado, limite, desplazamiento }) {
  const valores = [idSucursal];
  const agregar = (v) => {
    valores.push(v);
    return `$${valores.length}`;
  };
  // Los inactivos solo aparecen si todavía tienen existencia (hay que sacarla con un ajuste).
  const condiciones = ['(t.activo OR t.existencia <> 0)'];
  if (buscar) {
    const termino = agregar(buscar);
    const exacto = `(upper(t.codigo) = upper(${termino}) OR EXISTS (SELECT 1 FROM tbl_productos_codigos x WHERE x.id_producto = t.id AND x.codigo_barras = ${termino}))`;
    const palabras = buscar.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().split(/\s+/).filter(Boolean).slice(0, 8);
    const texto = sinTildes(`t.nombre || ' ' || t.presentacion || ' ' || t.codigo || ' ' || t.ubicacion`);
    const todas = palabras.map((w) => `${texto} LIKE ${agregar(`%${w.replace(/[\\%_]/g, '\\$&')}%`)}`).join(' AND ');
    condiciones.push(`(${exacto}${todas ? ` OR (${todas})` : ''})`);
  }
  if (idCategoria) {
    const c = agregar(idCategoria);
    condiciones.push(`t.id IN (SELECT p.id FROM tbl_productos p JOIN tbl_productos_categorias c ON c.id = p.id_categoria
                                WHERE p.id_categoria = ${c} OR c.id_categoria_padre = ${c})`);
  }
  if (estado === 'bajo') condiciones.push(`t.estado IN ('bajo', 'agotado')`);
  if (estado === 'agotados') condiciones.push(`t.estado = 'agotado'`);
  if (estado === 'conExistencia') condiciones.push('t.existencia > 0');
  if (estado === 'caducidad') condiciones.push('(t.vencidos > 0 OR t."porVencer" > 0)');
  const donde = condiciones.join(' AND ');

  const lista = await cliente.query(
    `SELECT *, COUNT(*) OVER ()::int AS total_filas FROM (${SELECT_EXISTENCIA}) t
      WHERE ${donde}
      ORDER BY CASE t.estado WHEN 'agotado' THEN 0 WHEN 'bajo' THEN 1 ELSE 2 END, lower(t.nombre), lower(t.presentacion), t.id
      LIMIT ${agregar(limite)} OFFSET ${agregar(desplazamiento)}`,
    valores,
  );
  const resumen = await cliente.query(
    `SELECT COUNT(*) FILTER (WHERE t.activo)::int AS productos,
            COALESCE(SUM(t.valor), 0)::float8 AS valor,
            COUNT(*) FILTER (WHERE t.estado = 'bajo' AND t.activo)::int AS bajos,
            COUNT(*) FILTER (WHERE t.estado = 'agotado' AND t.activo)::int AS agotados,
            COALESCE(SUM(t.vencidos), 0)::int AS "lotesVencidos",
            COALESCE(SUM(t."porVencer"), 0)::int AS "lotesPorVencer"
       FROM (${SELECT_EXISTENCIA}) t WHERE t.activo OR t.existencia <> 0`,
    [idSucursal],
  );
  return {
    productos: lista.rows.map(({ total_filas: _t, ...f }) => f),
    total: lista.rows[0]?.total_filas ?? 0,
    resumen: resumen.rows[0],
  };
}

export async function obtenerExistencia(cliente, idSucursal, idProducto) {
  const { rows } = await cliente.query(`SELECT * FROM (${SELECT_EXISTENCIA}) t WHERE t.id = $2`, [idSucursal, idProducto]);
  if (!rows[0]) return null;
  const { rows: extra } = await cliente.query(
    `SELECT COALESCE(m.nombre, '') AS marca, COALESCE(x.codigo_barras, '') AS "codigoBarras",
            ${DIAS_ALERTA} AS "diasAlerta"
       FROM tbl_productos p LEFT JOIN tbl_productos_marcas m ON m.id = p.id_marca
       LEFT JOIN LATERAL (SELECT codigo_barras FROM tbl_productos_codigos WHERE id_producto = p.id ORDER BY es_principal DESC, id LIMIT 1) x ON TRUE
      WHERE p.id = $1`,
    [idProducto],
  );
  return { ...rows[0], ...extra[0] };
}

// Existencia del producto en cada sucursal activa asignada al usuario.
export async function existenciasPorSucursal(cliente, idProducto, idUsuario) {
  const { rows } = await cliente.query(
    `SELECT s.id AS "idSucursal", s.nombre AS sucursal, COALESCE(inv.existencia, 0)::float8 AS existencia,
            COALESCE(inv.costo_promedio, 0)::float8 AS "costoPromedio"
       FROM tbl_usuarios_sucursales us
       JOIN tbl_sucursales s ON s.id = us.id_sucursal AND s.activo
       LEFT JOIN tbl_inventario inv ON inv.id_sucursal = s.id AND inv.id_producto = $1
      WHERE us.id_usuario = $2
      ORDER BY s.es_principal DESC, s.nombre`,
    [idProducto, idUsuario],
  );
  return rows;
}

// Lotes con existencia (o todos con conAgotados) del producto en la sucursal.
export async function lotesDeProducto(cliente, idSucursal, idProducto, { conAgotados = false } = {}) {
  const { rows } = await cliente.query(
    `SELECT l.id, COALESCE(l.numero_lote, '') AS "numeroLote", to_char(l.fecha_caducidad, 'YYYY-MM-DD') AS "fechaCaducidad",
            l.fecha_ingreso AS "fechaIngreso", l.existencia::float8 AS existencia, l.costo_unitario::float8 AS "costoUnitario",
            l.agotado, l.fecha_caducidad - CURRENT_DATE AS "diasParaVencer",
            CASE WHEN l.fecha_caducidad < CURRENT_DATE THEN 'vencido'
                 WHEN l.fecha_caducidad - CURRENT_DATE <= ${DIAS_ALERTA} THEN 'por_vencer'
                 ELSE 'vigente' END AS estado
       FROM tbl_inventario_lotes l JOIN tbl_productos p ON p.id = l.id_producto
      WHERE l.id_sucursal = $1 AND l.id_producto = $2 ${conAgotados ? '' : 'AND NOT l.agotado'}
      ORDER BY l.agotado, l.fecha_caducidad, l.id`,
    [idSucursal, idProducto],
  );
  return rows;
}

// Texto del documento que generó un movimiento (compra, venta, ajuste, traslado, devolución).
const DOCUMENTO = `
  CASE m.origen_tabla
    WHEN 'tbl_compras' THEN (SELECT 'Compra CO-' || lpad(c.id::text, 6, '0') || COALESCE(' · factura ' || c.numero_factura, '') || ' · ' || pr.nombre
                               FROM tbl_compras c JOIN tbl_proveedores pr ON pr.id = c.id_proveedor WHERE c.id = m.origen_id)
    WHEN 'tbl_ventas' THEN (SELECT COALESCE(v.numero_documento, 'Venta #' || v.id) FROM tbl_ventas v WHERE v.id = m.origen_id)
    WHEN 'tbl_inventario_ajustes' THEN 'Ajuste AJ-' || lpad(m.origen_id::text, 6, '0')
    WHEN 'tbl_inventario_traslados' THEN 'Traslado TR-' || lpad(m.origen_id::text, 6, '0')
    WHEN 'tbl_ventas_devoluciones' THEN 'Devolución DV-' || lpad(m.origen_id::text, 6, '0')
    ELSE NULL END`;

// Kardex del producto en la sucursal, del más reciente al más antiguo. desde/hasta: 'YYYY-MM-DD' (opcionales).
export async function kardex(cliente, { idSucursal, idProducto, desde, hasta, limite, desplazamiento }) {
  const valores = [idSucursal, idProducto];
  const condiciones = ['m.id_sucursal = $1', 'm.id_producto = $2'];
  if (desde) {
    valores.push(desde);
    condiciones.push(`m.fecha >= $${valores.length}::date`);
  }
  if (hasta) {
    valores.push(hasta);
    condiciones.push(`m.fecha < $${valores.length}::date + 1`);
  }
  valores.push(limite, desplazamiento);
  const { rows } = await cliente.query(
    `SELECT m.id, m.fecha, t.codigo AS "tipoCodigo", t.nombre AS tipo, t.efecto,
            (m.cantidad * t.efecto)::float8 AS cantidad, m.costo_unitario::float8 AS "costoUnitario",
            m.existencia_resultante::float8 AS "existenciaResultante",
            COALESCE(l.numero_lote, '') AS "numeroLote", to_char(l.fecha_caducidad, 'YYYY-MM-DD') AS "fechaCaducidad",
            m.origen_tabla AS "origenTabla", m.origen_id AS "origenId", ${DOCUMENTO} AS documento,
            u.nombre AS usuario, COALESCE(m.observacion, '') AS observacion,
            COUNT(*) OVER ()::int AS total_filas
       FROM tbl_inventario_movimientos m
       JOIN tbl_inventario_movimientos_tipos t ON t.id = m.id_movimiento_tipo
       LEFT JOIN tbl_inventario_lotes l ON l.id = m.id_lote
       LEFT JOIN tbl_usuarios u ON u.id = m.id_usuario
      WHERE ${condiciones.join(' AND ')}
      ORDER BY m.fecha DESC, m.id DESC
      LIMIT $${valores.length - 1} OFFSET $${valores.length}`,
    valores,
  );
  return { movimientos: rows.map(({ total_filas: _t, ...f }) => f), total: rows[0]?.total_filas ?? 0 };
}

export async function categorias(cliente) {
  const { rows } = await cliente.query(
    `SELECT c.id, c.nombre, cp.nombre AS padre FROM tbl_productos_categorias c
       LEFT JOIN tbl_productos_categorias cp ON cp.id = c.id_categoria_padre
      WHERE c.activo ORDER BY COALESCE(cp.nombre, c.nombre), cp.nombre IS NOT NULL, c.nombre`,
  );
  return rows;
}

// Mínimo, máximo y ubicación del producto en la sucursal (crea la fila si no tenía movimientos).
export async function guardarConfiguracion(cliente, idSucursal, idProducto, { stockMinimo, stockMaximo, ubicacion }) {
  await cliente.query(
    `INSERT INTO tbl_inventario (id_sucursal, id_producto, stock_minimo, stock_maximo, ubicacion)
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (id_sucursal, id_producto)
     DO UPDATE SET stock_minimo = EXCLUDED.stock_minimo, stock_maximo = EXCLUDED.stock_maximo, ubicacion = EXCLUDED.ubicacion`,
    [idSucursal, idProducto, stockMinimo, stockMaximo, ubicacion || null],
  );
}

export async function registrarBitacora(cliente, { idActor, idSucursal, accion, tabla, idRegistro, antes, despues, ip }) {
  await cliente.query(
    `INSERT INTO tbl_bitacora (id_usuario, id_sucursal, accion, tabla, id_registro, datos_antes, datos_despues, ip)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [idActor, idSucursal, accion, tabla, idRegistro, antes ?? null, despues ?? null, ip],
  );
}
