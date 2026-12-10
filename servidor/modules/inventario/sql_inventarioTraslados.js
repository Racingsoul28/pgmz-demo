// Consultas de los traslados de mercadería entre sucursales.
// Flujo de la base (sql_02 + sql_11): borrador + detalle → 'enviado' (sale del origen, FEFO o del
// lote elegido) → 'recibido' (entra al destino con los mismos lotes). Uno enviado se puede anular
// antes de recibirlo: la mercadería regresa al origen.

const FOLIO = (col) => `'TR-' || lpad(${col}::text, 6, '0')`;

const SELECT_TRASLADO = `
  SELECT t.id, ${FOLIO('t.id')} AS folio, t.estado,
         t.id_sucursal_origen AS "idOrigen", so.nombre AS origen, t.id_sucursal_destino AS "idDestino", sd.nombre AS destino,
         t.creado_en AS "creadoEn", t.fecha_envio AS "fechaEnvio", t.fecha_recepcion AS "fechaRecepcion",
         COALESCE(t.observacion, '') AS observacion,
         t.id_usuario AS "idUsuario", u.nombre AS usuario, en.nombre AS "enviadoPor", re.nombre AS "recibidoPor",
         an.nombre AS "anuladoPor", t.anulado_en AS "anuladoEn", COALESCE(t.motivo_anulacion, '') AS "motivoAnulacion",
         (SELECT COUNT(*)::int FROM tbl_inventario_traslados_det d WHERE d.id_inventario_traslado = t.id) AS lineas,
         (SELECT COALESCE(round(SUM(d.cantidad_enviada * d.costo_unitario), 2), 0)::float8
            FROM tbl_inventario_traslados_det d WHERE d.id_inventario_traslado = t.id) AS valor
    FROM tbl_inventario_traslados t
    JOIN tbl_sucursales so ON so.id = t.id_sucursal_origen
    JOIN tbl_sucursales sd ON sd.id = t.id_sucursal_destino
    JOIN tbl_usuarios u ON u.id = t.id_usuario
    LEFT JOIN tbl_usuarios en ON en.id = t.enviado_por
    LEFT JOIN tbl_usuarios re ON re.id = t.recibido_por
    LEFT JOIN tbl_usuarios an ON an.id = t.anulado_por`;

// Traslados que salen de la sucursal o llegan a ella.
//   estado: '' | 'borrador' | 'enviado' | 'recibido' | 'anulado' | 'porRecibir' (enviados a esta sucursal)
//   →  { traslados, total, porRecibir }
export async function listarTraslados(cliente, { idSucursal, estado, limite, desplazamiento }) {
  const valores = [idSucursal];
  let filtro = '';
  if (estado === 'porRecibir') filtro = `AND t.estado = 'enviado' AND t.id_sucursal_destino = $1`;
  else if (estado) {
    valores.push(estado);
    filtro = `AND t.estado = $2`;
  }
  valores.push(limite, desplazamiento);
  const [lista, pendientes] = await Promise.all([
    cliente.query(
      `SELECT *, COUNT(*) OVER ()::int AS total_filas FROM (
         ${SELECT_TRASLADO}
          WHERE (t.id_sucursal_origen = $1 OR t.id_sucursal_destino = $1 AND t.estado <> 'borrador') ${filtro}) x
        ORDER BY (x.estado = 'enviado' AND x."idDestino" = $1) DESC, (x.estado = 'borrador') DESC, COALESCE(x."fechaEnvio", x."creadoEn") DESC, x.id DESC
        LIMIT $${valores.length - 1} OFFSET $${valores.length}`,
      valores,
    ),
    cliente.query(`SELECT COUNT(*)::int AS n FROM tbl_inventario_traslados WHERE id_sucursal_destino = $1 AND estado = 'enviado'`, [idSucursal]),
  ]);
  return { traslados: lista.rows.map(({ total_filas: _t, ...f }) => f), total: lista.rows[0]?.total_filas ?? 0, porRecibir: pendientes.rows[0].n };
}

export async function obtenerTraslado(cliente, id) {
  const { rows } = await cliente.query(`${SELECT_TRASLADO} WHERE t.id = $1`, [id]);
  return rows[0] ?? null;
}

export async function bloquearTraslado(cliente, id) {
  const { rowCount } = await cliente.query(`SELECT 1 FROM tbl_inventario_traslados WHERE id = $1 FOR UPDATE`, [id]);
  return rowCount ? obtenerTraslado(cliente, id) : null;
}

// Líneas con la existencia actual en el origen (del lote elegido o del producto).
export async function lineasDeTraslado(cliente, id) {
  const { rows } = await cliente.query(
    `SELECT d.id, d.id_producto AS "idProducto", p.codigo, p.nombre, COALESCE(p.presentacion, '') AS presentacion,
            un.codigo AS unidad, un.permite_decimales AS "permiteDecimales", p.controla_caducidad AS "controlaCaducidad",
            d.id_lote_origen AS "idLote", COALESCE(l.numero_lote, '') AS "numeroLote", to_char(l.fecha_caducidad, 'YYYY-MM-DD') AS "fechaCaducidad",
            d.cantidad_enviada::float8 AS cantidad, d.cantidad_recibida::float8 AS "cantidadRecibida",
            NULLIF(d.costo_unitario, 0)::float8 AS "costoUnitario",
            COALESCE(inv.costo_promedio, 0)::float8 AS "costoPromedio",
            (CASE WHEN d.id_lote_origen IS NOT NULL THEN l.existencia ELSE COALESCE(inv.existencia, 0) END)::float8 AS existencia
       FROM tbl_inventario_traslados_det d
       JOIN tbl_inventario_traslados t ON t.id = d.id_inventario_traslado
       JOIN tbl_productos p ON p.id = d.id_producto
       JOIN tbl_productos_unidades un ON un.id = p.id_unidad
       LEFT JOIN tbl_inventario_lotes l ON l.id = d.id_lote_origen
       LEFT JOIN tbl_inventario inv ON inv.id_sucursal = t.id_sucursal_origen AND inv.id_producto = d.id_producto
      WHERE d.id_inventario_traslado = $1
      ORDER BY d.id`,
    [id],
  );
  return rows;
}

export async function obtenerLinea(cliente, idTraslado, idLinea) {
  const { rows } = await cliente.query(
    `SELECT d.id, d.id_producto AS "idProducto", d.id_lote_origen AS "idLote", d.cantidad_enviada::float8 AS cantidad
       FROM tbl_inventario_traslados_det d WHERE d.id_inventario_traslado = $1 AND d.id = $2`,
    [idTraslado, idLinea],
  );
  return rows[0] ?? null;
}

// ¿Ya está el producto (con el mismo lote, o los dos sin lote) en el traslado?
export async function lineaRepetida(cliente, idTraslado, idProducto, idLote) {
  const { rowCount } = await cliente.query(
    `SELECT 1 FROM tbl_inventario_traslados_det WHERE id_inventario_traslado = $1 AND id_producto = $2 AND id_lote_origen IS NOT DISTINCT FROM $3`,
    [idTraslado, idProducto, idLote],
  );
  return rowCount > 0;
}

// Existencia disponible en el origen: del lote (si se eligió) o del producto. null = el lote no es de ahí.
export async function existenciaOrigen(cliente, idSucursal, idProducto, idLote) {
  const { rows } = await cliente.query(
    `SELECT CASE WHEN $3::bigint IS NOT NULL
                 THEN (SELECT existencia FROM tbl_inventario_lotes WHERE id = $3 AND id_sucursal = $1 AND id_producto = $2)
                 ELSE COALESCE((SELECT existencia FROM tbl_inventario WHERE id_sucursal = $1 AND id_producto = $2), 0)
            END::float8 AS existencia`,
    [idSucursal, idProducto, idLote],
  );
  return rows[0].existencia;
}

// Cuánto del producto (y del lote) ya pide el traslado en otras líneas.
export async function cantidadEnOtrasLineas(cliente, idTraslado, idProducto, idLote, idExcluir = null) {
  const { rows } = await cliente.query(
    `SELECT COALESCE(SUM(cantidad_enviada), 0)::float8 AS n FROM tbl_inventario_traslados_det
      WHERE id_inventario_traslado = $1 AND id_producto = $2 AND ($3::bigint IS NULL OR id_lote_origen = $3) AND id IS DISTINCT FROM $4`,
    [idTraslado, idProducto, idLote, idExcluir],
  );
  return rows[0].n;
}

export async function crearTraslado(cliente, { idOrigen, idDestino, observacion, idUsuario }) {
  const { rows } = await cliente.query(
    `INSERT INTO tbl_inventario_traslados (id_sucursal_origen, id_sucursal_destino, observacion, id_usuario) VALUES ($1, $2, $3, $4) RETURNING id`,
    [idOrigen, idDestino, observacion || null, idUsuario],
  );
  return rows[0].id;
}

export async function guardarTraslado(cliente, id, { idDestino, observacion }) {
  await cliente.query(`UPDATE tbl_inventario_traslados SET id_sucursal_destino = $2, observacion = $3 WHERE id = $1`, [id, idDestino, observacion || null]);
}

export async function agregarLinea(cliente, idTraslado, { idProducto, idLote, cantidad }) {
  await cliente.query(`INSERT INTO tbl_inventario_traslados_det (id_inventario_traslado, id_producto, id_lote_origen, cantidad_enviada) VALUES ($1, $2, $3, $4)`, [
    idTraslado,
    idProducto,
    idLote,
    cantidad,
  ]);
}

export async function guardarLinea(cliente, idLinea, cantidad) {
  await cliente.query(`UPDATE tbl_inventario_traslados_det SET cantidad_enviada = $2 WHERE id = $1`, [idLinea, cantidad]);
}

export async function quitarLinea(cliente, idLinea) {
  await cliente.query(`DELETE FROM tbl_inventario_traslados_det WHERE id = $1`, [idLinea]);
}

export async function enviarTraslado(cliente, id, idUsuario) {
  await cliente.query(`UPDATE tbl_inventario_traslados SET estado = 'enviado', enviado_por = $2 WHERE id = $1`, [id, idUsuario]);
}

export async function recibirTraslado(cliente, id, idUsuario) {
  await cliente.query(`UPDATE tbl_inventario_traslados SET estado = 'recibido', recibido_por = $2 WHERE id = $1`, [id, idUsuario]);
}

export async function anularTraslado(cliente, id, idUsuario, motivo) {
  await cliente.query(`UPDATE tbl_inventario_traslados SET estado = 'anulado', anulado_por = $2, motivo_anulacion = $3 WHERE id = $1`, [id, idUsuario, motivo || null]);
}

export async function borrarTraslado(cliente, id) {
  await cliente.query(`DELETE FROM tbl_inventario_traslados WHERE id = $1`, [id]);
}

// Sucursales activas a las que se puede enviar (todas menos el origen).
export async function destinos(cliente, idOrigen) {
  const { rows } = await cliente.query(`SELECT id, codigo, nombre FROM tbl_sucursales WHERE activo AND id <> $1 ORDER BY es_principal DESC, lower(nombre)`, [idOrigen]);
  return rows;
}
