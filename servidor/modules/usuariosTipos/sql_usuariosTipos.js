// Consultas del módulo de tipos de usuario.

// Cada tipo con cuántos usuarios tiene y los ids de los permisos ACTIVOS de su perfil (ordenados).
const SELECT_TIPO = `
  SELECT t.id, t.nombre, t.descripcion, t.activo,
         t.creado_en AS "creadoEn", t.actualizado_en AS "actualizadoEn",
         (SELECT COUNT(*)::int FROM tbl_usuarios u WHERE u.id_usuario_tipo = t.id)              AS usuarios,
         (SELECT COUNT(*)::int FROM tbl_usuarios u WHERE u.id_usuario_tipo = t.id AND u.activo) AS "usuariosActivos",
         COALESCE((SELECT array_agg(p.id ORDER BY p.id)
                     FROM tbl_permisos_perfiles pp
                     JOIN tbl_permisos p ON p.id = pp.id_permiso AND p.activo
                    WHERE pp.id_usuario_tipo = t.id), '{}')                                       AS permisos
  FROM tbl_usuarios_tipos t`;

// Todos los tipos, activos primero y luego en el orden en que se crearon.
export async function listarTipos(cliente) {
  const { rows } = await cliente.query(`${SELECT_TIPO} ORDER BY t.activo DESC, t.id`);
  return rows;
}

export async function obtenerTipo(cliente, id) {
  const { rows } = await cliente.query(`${SELECT_TIPO} WHERE t.id = $1`, [id]);
  return rows[0] ?? null;
}

// ¿Hay otro tipo con el mismo nombre? Sin distinguir mayúsculas ni espacios de los extremos.
export async function existeNombre(cliente, nombre, idExcluir = null) {
  const { rowCount } = await cliente.query(
    `SELECT 1 FROM tbl_usuarios_tipos WHERE lower(btrim(nombre)) = lower($1) AND id IS DISTINCT FROM $2`,
    [nombre, idExcluir],
  );
  return rowCount > 0;
}

// Cuántos de estos ids son permisos activos.
export async function contarPermisosActivos(cliente, ids) {
  const { rows } = await cliente.query(
    `SELECT COUNT(*)::int AS n FROM tbl_permisos WHERE activo AND id = ANY($1::int[])`,
    [ids],
  );
  return rows[0].n;
}

// Bloquea el tipo y devuelve sus datos editables tal como están ahora (null si no existe).
export async function bloquearTipo(cliente, id) {
  const { rows } = await cliente.query(
    `SELECT id, nombre, descripcion, activo FROM tbl_usuarios_tipos WHERE id = $1 FOR UPDATE`,
    [id],
  );
  if (!rows[0]) return null;
  const { rows: permisos } = await cliente.query(
    `SELECT p.id FROM tbl_permisos_perfiles pp
       JOIN tbl_permisos p ON p.id = pp.id_permiso AND p.activo
      WHERE pp.id_usuario_tipo = $1
      ORDER BY p.id`,
    [id],
  );
  return { ...rows[0], permisos: permisos.map((p) => p.id) };
}

export async function contarUsuariosActivos(cliente, idTipo) {
  const { rows } = await cliente.query(
    `SELECT COUNT(*)::int AS n FROM tbl_usuarios WHERE id_usuario_tipo = $1 AND activo`,
    [idTipo],
  );
  return rows[0].n;
}

export async function crearTipo(cliente, { nombre, descripcion, idActor }) {
  const { rows } = await cliente.query(
    `INSERT INTO tbl_usuarios_tipos (nombre, descripcion, creado_por) VALUES ($1, $2, $3) RETURNING id`,
    [nombre, descripcion, idActor],
  );
  return rows[0].id;
}

// actualizado_en lo llena el trigger genérico.
export async function guardarTipo(cliente, { id, nombre, descripcion, activo, idActor }) {
  await cliente.query(
    `UPDATE tbl_usuarios_tipos SET nombre = $2, descripcion = $3, activo = $4, actualizado_por = $5 WHERE id = $1`,
    [id, nombre, descripcion, activo, idActor],
  );
}

// Deja el perfil del tipo exactamente con estos permisos activos. Los permisos inactivos no se tocan.
export async function reemplazarPermisos(cliente, idTipo, idsPermisos) {
  await cliente.query(
    `DELETE FROM tbl_permisos_perfiles pp
      USING tbl_permisos p
      WHERE pp.id_usuario_tipo = $1 AND p.id = pp.id_permiso AND p.activo
        AND NOT (pp.id_permiso = ANY($2::int[]))`,
    [idTipo, idsPermisos],
  );
  await cliente.query(
    `INSERT INTO tbl_permisos_perfiles (id_usuario_tipo, id_permiso)
     SELECT $1, unnest($2::int[])
     ON CONFLICT DO NOTHING`,
    [idTipo, idsPermisos],
  );
}

// ¿El usuario tiene este permiso (heredado de su tipo o adicional vigente)?
export async function usuarioTienePermiso(cliente, idUsuario, codigo) {
  const { rowCount } = await cliente.query(
    `SELECT 1 FROM vw_usuarios_permisos WHERE id_usuario = $1 AND codigo = $2`,
    [idUsuario, codigo],
  );
  return rowCount > 0;
}

export async function registrarBitacora(cliente, { idActor, idSucursal, accion, idRegistro, antes, despues, ip }) {
  await cliente.query(
    `INSERT INTO tbl_bitacora (id_usuario, id_sucursal, accion, tabla, id_registro, datos_antes, datos_despues, ip)
     VALUES ($1, $2, $3, 'tbl_usuarios_tipos', $4, $5, $6, $7)`,
    [idActor, idSucursal, accion, idRegistro, antes ?? null, despues ?? null, ip],
  );
}
