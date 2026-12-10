// Consultas de los ajustes de inventario (conteos, carga inicial, mermas, daños, caducados, correcciones).
// Flujo de la base (sql_02 + sql_11): borrador + detalle → 'aplicado' (genera el kardex) o 'anulado'.

const FOLIO = (col) => `'AJ-' || lpad(${col}::text, 6, '0')`;

const SELECT_AJUSTE = `
  SELECT a.id, ${FOLIO('a.id')} AS folio, a.id_sucursal AS "idSucursal", s.nombre AS sucursal, a.fecha, a.motivo,
         COALESCE(a.observacion, '') AS observacion, a.estado,
         a.id_usuario AS "idUsuario", u.nombre AS usuario,
         ap.nombre AS "aplicadoPor", a.aplicado_en AS "aplicadoEn",
         an.nombre AS "anuladoPor", a.anulado_en AS "anuladoEn", COALESCE(a.motivo_anulacion, '') AS "motivoAnulacion",
         (SELECT COUNT(*)::int FROM tbl_inventario_ajustes_det d WHERE d.id_inventario_ajuste = a.id) AS lineas,
         (SELECT COUNT(*)::int FROM tbl_inventario_ajustes_det d WHERE d.id_inventario_ajuste = a.id AND d.diferencia <> 0) AS "conDiferencia",
         (SELECT COALESCE(round(SUM(d.diferencia * COALESCE(d.costo_unitario, 0)), 2), 0)::float8
            FROM tbl_inventario_ajustes_det d WHERE d.id_inventario_ajuste = a.id) AS valor
    FROM tbl_inventario_ajustes a
    JOIN tbl_sucursales s ON s.id = a.id_sucursal
    JOIN tbl_usuarios u ON u.id = a.id_usuario
    LEFT JOIN tbl_usuarios ap ON ap.id = a.aplicado_por
    LEFT JOIN tbl_usuarios an ON an.id = a.anulado_por`;

// estado: 'borrador' | 'aplicado' | 'anulado' | '' (todos).  →  { ajustes, total }
export async function listarAjustes(cliente, { idSucursal, estado, limite, desplazamiento }) {
  const valores = [idSucursal];
  let filtro = '';
  if (estado) {
    valores.push(estado);
    filtro = `AND a.estado = $2`;
  }
  valores.push(limite, desplazamiento);
  const { rows } = await cliente.query(
    `SELECT *, COUNT(*) OVER ()::int AS total_filas FROM (${SELECT_AJUSTE} WHERE a.id_sucursal = $1 ${filtro}) t
      ORDER BY (t.estado = 'borrador') DESC, t.fecha DESC, t.id DESC
      LIMIT $${valores.length - 1} OFFSET $${valores.length}`,
    valores,
  );
  return { ajustes: rows.map(({ total_filas: _t, ...f }) => f), total: rows[0]?.total_filas ?? 0 };
}

export async function obtenerAjuste(cliente, id) {
  const { rows } = await cliente.query(`${SELECT_AJUSTE} WHERE a.id = $1`, [id]);
  return rows[0] ?? null;
}

export async function bloquearAjuste(cliente, id) {
  const { rowCount } = await cliente.query(`SELECT 1 FROM tbl_inventario_ajustes WHERE id = $1 FOR UPDATE`, [id]);
  return rowCount ? obtenerAjuste(cliente, id) : null;
}

export async function lineasDeAjuste(cliente, id) {
  const { rows } = await cliente.query(
    `SELECT d.id, d.id_producto AS "idProducto", p.codigo, p.nombre, COALESCE(p.presentacion, '') AS presentacion,
            un.codigo AS unidad, un.permite_decimales AS "permiteDecimales", p.controla_caducidad AS "controlaCaducidad",
            d.id_lote AS "idLote", COALESCE(d.numero_lote, l.numero_lote, '') AS "numeroLote",
            to_char(COALESCE(d.fecha_caducidad, l.fecha_caducidad), 'YYYY-MM-DD') AS "fechaCaducidad",
            d.existencia_sistema::float8 AS "existenciaSistema", d.existencia_fisica::float8 AS "existenciaFisica",
            d.diferencia::float8 AS diferencia, d.costo_unitario::float8 AS "costoUnitario",
            round(d.diferencia * COALESCE(d.costo_unitario, 0), 2)::float8 AS valor,
            COALESCE(inv.costo_promedio, 0)::float8 AS "costoPromedio"
       FROM tbl_inventario_ajustes_det d
       JOIN tbl_inventario_ajustes a ON a.id = d.id_inventario_ajuste
       JOIN tbl_productos p ON p.id = d.id_producto
       JOIN tbl_productos_unidades un ON un.id = p.id_unidad
       LEFT JOIN tbl_inventario_lotes l ON l.id = d.id_lote
       LEFT JOIN tbl_inventario inv ON inv.id_sucursal = a.id_sucursal AND inv.id_producto = d.id_producto
      WHERE d.id_inventario_ajuste = $1
      ORDER BY d.id`,
    [id],
  );
  return rows;
}

export async function obtenerLinea(cliente, idAjuste, idLinea) {
  const { rows } = await cliente.query(
    `SELECT d.id, d.id_producto AS "idProducto", d.id_lote AS "idLote", d.numero_lote AS "numeroLote",
            to_char(d.fecha_caducidad, 'YYYY-MM-DD') AS "fechaCaducidad",
            d.existencia_fisica::float8 AS "existenciaFisica", d.diferencia::float8 AS diferencia, d.costo_unitario::float8 AS "costoUnitario"
       FROM tbl_inventario_ajustes_det d WHERE d.id_inventario_ajuste = $1 AND d.id = $2`,
    [idAjuste, idLinea],
  );
  return rows[0] ?? null;
}

// ¿Ya hay una línea del mismo producto (y del mismo lote, en productos con caducidad)?
export async function lineaRepetida(cliente, idAjuste, { idProducto, idLote, numeroLote, fechaCaducidad }, idExcluir = null) {
  const { rowCount } = await cliente.query(
    `SELECT 1 FROM tbl_inventario_ajustes_det d
      LEFT JOIN tbl_inventario_lotes l ON l.id = d.id_lote
      WHERE d.id_inventario_ajuste = $1 AND d.id_producto = $2 AND d.id IS DISTINCT FROM $6
        AND ($3::bigint IS NULL AND $5::date IS NULL                                    -- sin lotes: un renglón por producto
             OR $3::bigint IS NOT NULL AND d.id_lote = $3
             OR $5::date IS NOT NULL AND COALESCE(d.fecha_caducidad, l.fecha_caducidad) = $5
                AND COALESCE(d.numero_lote, l.numero_lote, '') = COALESCE($4, ''))`,
    [idAjuste, idProducto, idLote, numeroLote || null, fechaCaducidad || null, idExcluir],
  );
  return rowCount > 0;
}

// Existencia actual que el trigger tomaría como «sistema» (del lote o del producto).
export async function existenciaSistema(cliente, idSucursal, { idProducto, idLote, numeroLote, fechaCaducidad }) {
  const { rows } = await cliente.query(
    `SELECT CASE
              WHEN $3::bigint IS NOT NULL THEN (SELECT existencia FROM tbl_inventario_lotes WHERE id = $3 AND id_sucursal = $1 AND id_producto = $2)
              WHEN $5::date IS NOT NULL THEN COALESCE((SELECT existencia FROM tbl_inventario_lotes
                                                         WHERE id_sucursal = $1 AND id_producto = $2 AND fecha_caducidad = $5
                                                           AND numero_lote IS NOT DISTINCT FROM NULLIF(trim($4), '')), 0)
              ELSE COALESCE((SELECT existencia FROM tbl_inventario WHERE id_sucursal = $1 AND id_producto = $2), 0)
            END::float8 AS existencia`,
    [idSucursal, idProducto, idLote, numeroLote || '', fechaCaducidad || null],
  );
  return rows[0].existencia; // null = el lote no es del producto o de la sucursal
}

export async function crearAjuste(cliente, { idSucursal, motivo, observacion, idUsuario }) {
  const { rows } = await cliente.query(
    `INSERT INTO tbl_inventario_ajustes (id_sucursal, motivo, observacion, id_usuario) VALUES ($1, $2, $3, $4) RETURNING id`,
    [idSucursal, motivo, observacion || null, idUsuario],
  );
  return rows[0].id;
}

export async function guardarAjuste(cliente, id, { motivo, observacion }) {
  await cliente.query(`UPDATE tbl_inventario_ajustes SET motivo = $2, observacion = $3 WHERE id = $1`, [id, motivo, observacion || null]);
}

export async function agregarLinea(cliente, idAjuste, l) {
  const { rows } = await cliente.query(
    `INSERT INTO tbl_inventario_ajustes_det (id_inventario_ajuste, id_producto, id_lote, numero_lote, fecha_caducidad, existencia_fisica, costo_unitario)
     VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
    [idAjuste, l.idProducto, l.idLote, l.idLote ? null : l.numeroLote || null, l.idLote ? null : l.fechaCaducidad || null, l.existenciaFisica, l.costoUnitario],
  );
  return rows[0].id;
}

export async function guardarLinea(cliente, idLinea, { existenciaFisica, costoUnitario }) {
  await cliente.query(`UPDATE tbl_inventario_ajustes_det SET existencia_fisica = $2, costo_unitario = $3 WHERE id = $1`, [
    idLinea,
    existenciaFisica,
    costoUnitario,
  ]);
}

export async function quitarLinea(cliente, idLinea) {
  await cliente.query(`DELETE FROM tbl_inventario_ajustes_det WHERE id = $1`, [idLinea]);
}

// Agrega de una vez los productos sin lotes (de una categoría o todos) que no estén en el ajuste,
// con la existencia física igual a la del sistema (diferencia 0 hasta que se cuenten).
// Para la carga inicial (sinExistencia) solo los que no tienen existencia. Devuelve cuántos se agregaron.
export async function agregarProductos(cliente, idAjuste, idSucursal, { idCategoria, sinExistencia }) {
  const { rowCount } = await cliente.query(
    `INSERT INTO tbl_inventario_ajustes_det (id_inventario_ajuste, id_producto, existencia_fisica)
     SELECT $1, p.id, COALESCE(inv.existencia, 0)
       FROM tbl_productos p
       JOIN tbl_productos_categorias c ON c.id = p.id_categoria
       LEFT JOIN tbl_inventario inv ON inv.id_producto = p.id AND inv.id_sucursal = $2
      WHERE p.activo AND p.controla_existencia AND NOT p.controla_caducidad
        AND ($3::int IS NULL OR p.id_categoria = $3 OR c.id_categoria_padre = $3)
        AND (NOT $4 OR COALESCE(inv.existencia, 0) = 0)
        AND COALESCE(inv.existencia, 0) >= 0
        AND NOT EXISTS (SELECT 1 FROM tbl_inventario_ajustes_det d WHERE d.id_inventario_ajuste = $1 AND d.id_producto = p.id)
      ORDER BY lower(p.nombre), p.id`,
    [idAjuste, idSucursal, idCategoria, Boolean(sinExistencia)],
  );
  return rowCount;
}

// Quita las líneas sin diferencia (después de un conteo con productos agregados de una vez).
export async function quitarSinDiferencia(cliente, idAjuste) {
  const { rowCount } = await cliente.query(`DELETE FROM tbl_inventario_ajustes_det WHERE id_inventario_ajuste = $1 AND diferencia = 0`, [idAjuste]);
  return rowCount;
}

export async function aplicarAjuste(cliente, id, idUsuario) {
  await cliente.query(`UPDATE tbl_inventario_ajustes SET estado = 'aplicado', aplicado_por = $2 WHERE id = $1`, [id, idUsuario]);
}

export async function anularAjuste(cliente, id, idUsuario, motivo) {
  await cliente.query(`UPDATE tbl_inventario_ajustes SET estado = 'anulado', anulado_por = $2, motivo_anulacion = $3 WHERE id = $1`, [
    id,
    idUsuario,
    motivo || null,
  ]);
}

export async function borrarAjuste(cliente, id) {
  await cliente.query(`DELETE FROM tbl_inventario_ajustes WHERE id = $1`, [id]);
}

// Líneas que entran sin costo (no hay costo promedio ni se indicó): el kardex las valoraría en 0.
export async function entradasSinCosto(cliente, id) {
  const { rows } = await cliente.query(
    `SELECT p.nombre FROM tbl_inventario_ajustes_det d JOIN tbl_productos p ON p.id = d.id_producto
      WHERE d.id_inventario_ajuste = $1 AND d.diferencia > 0 AND COALESCE(d.costo_unitario, 0) = 0
      ORDER BY d.id LIMIT 5`,
    [id],
  );
  return rows.map((r) => r.nombre);
}
