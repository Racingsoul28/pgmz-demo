// Consultas de cajas (puntos de emisión) y de la numeración de sus documentos.

// Cada caja con su turno abierto (si hay), cuántos documentos emitió y sus numeraciones.
const SELECT_CAJA = `
  SELECT c.id, c.id_sucursal AS "idSucursal", c.nombre, c.punto_emision AS "puntoEmision", c.activo,
         c.creado_en AS "creadoEn", c.actualizado_en AS "actualizadoEn",
         (SELECT jsonb_build_object('id', t.id, 'usuario', u.nombre, 'desde', t.fecha_apertura)
            FROM tbl_cajas_turnos t JOIN tbl_usuarios u ON u.id = t.id_usuario
           WHERE t.id_caja = c.id AND t.estado = 'abierto') AS "turnoAbierto",
         (SELECT COUNT(*)::int FROM tbl_ventas v JOIN tbl_cajas_turnos t ON t.id = v.id_caja_turno
           WHERE t.id_caja = c.id AND v.numero_documento IS NOT NULL) AS documentos,
         COALESCE((
           SELECT jsonb_agg(jsonb_build_object(
                    'id', n.id, 'idDocumentoTipo', n.id_documento_tipo, 'documento', dt.nombre, 'esFiscal', dt.es_fiscal,
                    'cai', COALESCE(n.cai, ''), 'rangoInicial', n.rango_inicial, 'rangoFinal', n.rango_final,
                    'numeroActual', n.numero_actual, 'restantes', n.rango_final - n.numero_actual,
                    'usados', n.numero_actual - n.rango_inicial + 1,
                    'fechaAutorizacion', to_char(n.fecha_autorizacion, 'YYYY-MM-DD'),
                    'fechaLimite', to_char(n.fecha_limite_emision, 'YYYY-MM-DD'),
                    'diasRestantes', n.fecha_limite_emision - CURRENT_DATE,
                    'vencida', COALESCE(n.fecha_limite_emision < CURRENT_DATE, FALSE),
                    'agotada', n.numero_actual >= n.rango_final,
                    'alerta', n.activo AND (n.rango_final - n.numero_actual <= fn_parametro_num('facturacion_alerta_numeros', 100)
                               OR COALESCE(n.fecha_limite_emision - CURRENT_DATE <= fn_parametro_num('facturacion_alerta_dias', 15), FALSE)),
                    'activo', n.activo, 'creadoEn', n.creado_en)
                  ORDER BY n.activo DESC, dt.id, n.creado_en DESC)
             FROM tbl_documentos_numeracion n JOIN tbl_documentos_tipos dt ON dt.id = n.id_documento_tipo
            WHERE n.id_caja = c.id), '[]'::jsonb) AS numeraciones
    FROM tbl_cajas c`;

export async function listarCajas(cliente, idSucursal) {
  const { rows } = await cliente.query(`${SELECT_CAJA} WHERE c.id_sucursal = $1 ORDER BY c.activo DESC, c.punto_emision`, [idSucursal]);
  return rows;
}

export async function obtenerCaja(cliente, id) {
  const { rows } = await cliente.query(`${SELECT_CAJA} WHERE c.id = $1`, [id]);
  return rows[0] ?? null;
}

// Bloquea la caja y devuelve sus datos actuales.
export async function bloquearCaja(cliente, id) {
  const { rowCount } = await cliente.query(`SELECT 1 FROM tbl_cajas WHERE id = $1 FOR UPDATE`, [id]);
  return rowCount ? obtenerCaja(cliente, id) : null;
}

export async function obtenerSucursalBasica(cliente, id) {
  const { rows } = await cliente.query(
    `SELECT id, nombre, codigo_establecimiento AS "codigoEstablecimiento", activo FROM tbl_sucursales WHERE id = $1`,
    [id],
  );
  return rows[0] ?? null;
}

// Fecha de hoy en la zona horaria de la base (America/Tegucigalpa) como «2026-12-05».
export async function hoy(cliente) {
  const { rows } = await cliente.query(`SELECT to_char(CURRENT_DATE, 'YYYY-MM-DD') AS hoy`);
  return rows[0].hoy;
}

export async function tiposDocumento(cliente) {
  const { rows } = await cliente.query(
    `SELECT id, codigo, COALESCE(codigo_sar, '') AS "codigoSar", nombre, es_fiscal AS "esFiscal" FROM tbl_documentos_tipos ORDER BY es_fiscal DESC, id`,
  );
  return rows;
}

// Otra caja de la sucursal con el mismo nombre o punto de emisión: { nombre, puntoEmision } con el nombre de la otra.
export async function buscarRepetidos(cliente, idSucursal, { nombre, puntoEmision }, idExcluir = null) {
  const { rows } = await cliente.query(
    `SELECT (SELECT nombre FROM tbl_cajas WHERE id_sucursal = $1 AND lower(btrim(nombre)) = lower($2) AND id IS DISTINCT FROM $4 LIMIT 1) AS nombre,
            (SELECT nombre FROM tbl_cajas WHERE id_sucursal = $1 AND punto_emision = $3 AND id IS DISTINCT FROM $4 LIMIT 1) AS "puntoEmision"`,
    [idSucursal, nombre, puntoEmision, idExcluir],
  );
  return rows[0];
}

export async function crearCaja(cliente, idSucursal, { nombre, puntoEmision }, idActor) {
  const { rows } = await cliente.query(
    `INSERT INTO tbl_cajas (id_sucursal, nombre, punto_emision, creado_por) VALUES ($1, $2, $3, $4) RETURNING id`,
    [idSucursal, nombre, puntoEmision, idActor],
  );
  return rows[0].id;
}

export async function guardarCaja(cliente, id, { nombre, puntoEmision, activo }, idActor) {
  await cliente.query(
    `UPDATE tbl_cajas SET nombre = $2, punto_emision = $3, activo = $4, actualizado_por = $5 WHERE id = $1`,
    [id, nombre, puntoEmision, activo, idActor],
  );
}

// ---- Numeración -------------------------------------------------------------------
export async function obtenerNumeracion(cliente, idCaja, id) {
  const { rows } = await cliente.query(
    `SELECT n.id, n.id_documento_tipo AS "idDocumentoTipo", dt.nombre AS documento, dt.es_fiscal AS "esFiscal",
            n.cai, n.rango_inicial AS "rangoInicial", n.rango_final AS "rangoFinal", n.numero_actual AS "numeroActual",
            to_char(n.fecha_limite_emision, 'YYYY-MM-DD') AS "fechaLimite", n.activo
       FROM tbl_documentos_numeracion n JOIN tbl_documentos_tipos dt ON dt.id = n.id_documento_tipo
      WHERE n.id = $2 AND n.id_caja = $1
      FOR UPDATE OF n`,
    [idCaja, id],
  );
  return rows[0] ?? null;
}

export async function numeracionActiva(cliente, idCaja, idDocumentoTipo) {
  const { rows } = await cliente.query(
    `SELECT id, rango_inicial AS "rangoInicial", rango_final AS "rangoFinal" FROM tbl_documentos_numeracion
      WHERE id_caja = $1 AND id_documento_tipo = $2 AND activo FOR UPDATE`,
    [idCaja, idDocumentoTipo],
  );
  return rows[0] ?? null;
}

// Otro rango de la misma caja y tipo de documento que comparte números con el nuevo (los números no se repiten).
export async function rangoCruzado(cliente, idCaja, idDocumentoTipo, inicial, final) {
  const { rows } = await cliente.query(
    `SELECT rango_inicial AS "rangoInicial", rango_final AS "rangoFinal" FROM tbl_documentos_numeracion
      WHERE id_caja = $1 AND id_documento_tipo = $2 AND rango_inicial <= $4 AND rango_final >= $3
      LIMIT 1`,
    [idCaja, idDocumentoTipo, inicial, final],
  );
  return rows[0] ?? null;
}

export async function crearNumeracion(cliente, idCaja, v, idActor) {
  const { rows } = await cliente.query(
    `INSERT INTO tbl_documentos_numeracion
       (id_caja, id_documento_tipo, cai, rango_inicial, rango_final, numero_actual, fecha_autorizacion, fecha_limite_emision, creado_por)
     VALUES ($1, $2, $3, $4::bigint, $5::bigint, $4::bigint - 1, $6, $7, $8) RETURNING id`,
    [idCaja, v.idDocumentoTipo, v.cai || null, v.rangoInicial, v.rangoFinal, v.fechaAutorizacion || null, v.fechaLimite || null, idActor],
  );
  return rows[0].id;
}

export async function cambiarActivoNumeracion(cliente, id, activo) {
  await cliente.query(`UPDATE tbl_documentos_numeracion SET activo = $2 WHERE id = $1`, [id, activo]);
}

export async function borrarNumeracion(cliente, id) {
  await cliente.query(`DELETE FROM tbl_documentos_numeracion WHERE id = $1`, [id]);
}

export async function registrarBitacora(cliente, { idActor, idSucursal, accion, tabla, idRegistro, antes, despues, ip }) {
  await cliente.query(
    `INSERT INTO tbl_bitacora (id_usuario, id_sucursal, accion, tabla, id_registro, datos_antes, datos_despues, ip)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [idActor, idSucursal, accion, tabla, idRegistro, antes ?? null, despues ?? null, ip],
  );
}
