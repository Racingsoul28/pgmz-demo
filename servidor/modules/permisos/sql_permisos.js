// Consultas del módulo de permisos.

// Cada permiso con los tipos de usuario que lo tienen en su perfil, cuántos usuarios lo tienen
// como permiso adicional vigente y su lugar en la jerarquía (vw_permisos_jerarquia):
//   nivel 1 módulo · 2 aplicativo o permiso del módulo · 3 acción · null huérfano; idPadre el de arriba.
const SELECT_PERMISO = `
  SELECT p.id, p.codigo, p.modulo, p.nombre, p.descripcion, p.activo, j.nivel, j.id_padre,
         COALESCE(array_agg(pp.id_usuario_tipo ORDER BY pp.id_usuario_tipo)
                  FILTER (WHERE pp.id_usuario_tipo IS NOT NULL), '{}') AS tipos,
         (SELECT COUNT(*)::int
            FROM tbl_permisos_usuarios pu
           WHERE pu.id_permiso = p.id
             AND (pu.vence_en IS NULL OR pu.vence_en > NOW())) AS adicionales
  FROM tbl_permisos p
  LEFT JOIN tbl_permisos_perfiles pp ON pp.id_permiso = p.id
  LEFT JOIN vw_permisos_jerarquia j  ON j.id_permiso = p.id`;
const AGRUPAR = 'GROUP BY p.id, j.nivel, j.id_padre';

const aPermiso = (f) => ({
  id: f.id,
  codigo: f.codigo,
  modulo: f.modulo,
  nombre: f.nombre,
  descripcion: f.descripcion,
  activo: f.activo,
  nivel: f.nivel,
  idPadre: f.id_padre,
  tipos: f.tipos, // ids de tbl_usuarios_tipos
  adicionales: f.adicionales,
});

// Solo los permisos activos, ordenados por módulo (alfabético) y, dentro de cada módulo,
// en el orden en que se dieron de alta.
export async function listarPermisos(cliente) {
  const { rows } = await cliente.query(`${SELECT_PERMISO} WHERE p.activo ${AGRUPAR} ORDER BY p.modulo, p.id`);
  return rows.map(aPermiso);
}

export async function obtenerPermiso(cliente, id) {
  const { rows } = await cliente.query(`${SELECT_PERMISO} WHERE p.id = $1 ${AGRUPAR}`, [id]);
  return rows[0] ? aPermiso(rows[0]) : null;
}

// Tipos de usuario activos (columnas de la tabla de permisos).
export async function listarTipos(cliente) {
  const { rows } = await cliente.query(
    `SELECT id, nombre, descripcion FROM tbl_usuarios_tipos WHERE activo ORDER BY id`,
  );
  return rows;
}

// Cuántos de estos ids son tipos de usuario activos.
export async function contarTiposActivos(cliente, ids) {
  const { rows } = await cliente.query(
    `SELECT COUNT(*)::int AS n FROM tbl_usuarios_tipos WHERE activo AND id = ANY($1::int[])`,
    [ids],
  );
  return rows[0].n;
}

// Qué es un grupo según la jerarquía por nombre (activos o no):
//   esModulo          → existe 'modulos.acceso_<grupo>'
//   accesoAplicativo  → código '<modulo>.acceso_<grupo>' si es un aplicativo de un módulo, o null
export async function grupoDePermiso(cliente, grupo) {
  const { rows } = await cliente.query(
    `SELECT EXISTS (SELECT 1 FROM tbl_permisos WHERE codigo = 'modulos.acceso_' || $1) AS "esModulo",
            (SELECT x.codigo
               FROM tbl_permisos x
              WHERE x.modulo <> 'modulos'
                AND x.codigo = x.modulo || '.acceso_' || $1
                AND EXISTS (SELECT 1 FROM tbl_permisos y WHERE y.codigo = 'modulos.acceso_' || x.modulo)
              ORDER BY x.id
              LIMIT 1) AS "accesoAplicativo"`,
    [grupo],
  );
  return rows[0];
}

export async function existeCodigo(cliente, codigo) {
  const { rowCount } = await cliente.query(`SELECT 1 FROM tbl_permisos WHERE codigo = $1`, [codigo]);
  return rowCount > 0;
}

// ¿Hay otro permiso con el mismo nombre? Sin distinguir mayúsculas ni espacios de los extremos.
export async function existeNombre(cliente, nombre, idExcluir = null) {
  const { rowCount } = await cliente.query(
    `SELECT 1 FROM tbl_permisos WHERE lower(btrim(nombre)) = lower($1) AND id IS DISTINCT FROM $2`,
    [nombre, idExcluir],
  );
  return rowCount > 0;
}

// Bloquea el permiso y devuelve sus datos actuales; tipos = tipos ACTIVOS que lo tienen (ordenados).
export async function bloquearPermiso(cliente, id) {
  const { rows } = await cliente.query(
    `SELECT id, codigo, nombre, descripcion FROM tbl_permisos WHERE id = $1 FOR UPDATE`,
    [id],
  );
  if (!rows[0]) return null;
  const { rows: tipos } = await cliente.query(
    `SELECT pp.id_usuario_tipo AS id
       FROM tbl_permisos_perfiles pp
       JOIN tbl_usuarios_tipos t ON t.id = pp.id_usuario_tipo AND t.activo
      WHERE pp.id_permiso = $1
      ORDER BY 1`,
    [id],
  );
  return { ...rows[0], tipos: tipos.map((t) => t.id) };
}

export async function guardarPermiso(cliente, { id, nombre, descripcion }) {
  await cliente.query(`UPDATE tbl_permisos SET nombre = $2, descripcion = $3 WHERE id = $1`, [id, nombre, descripcion]);
}

// Deja el permiso exactamente en los tipos activos indicados. Los tipos inactivos no se tocan.
export async function reemplazarTipos(cliente, idPermiso, idsTipos) {
  await cliente.query(
    `DELETE FROM tbl_permisos_perfiles pp
      USING tbl_usuarios_tipos t
      WHERE pp.id_permiso = $1 AND t.id = pp.id_usuario_tipo AND t.activo
        AND NOT (pp.id_usuario_tipo = ANY($2::int[]))`,
    [idPermiso, idsTipos],
  );
  await cliente.query(
    `INSERT INTO tbl_permisos_perfiles (id_usuario_tipo, id_permiso)
     SELECT unnest($2::int[]), $1
     ON CONFLICT DO NOTHING`,
    [idPermiso, idsTipos],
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

// Crea el permiso y devuelve su id.
export async function crearPermiso(cliente, { codigo, modulo, nombre, descripcion }) {
  const { rows } = await cliente.query(
    `INSERT INTO tbl_permisos (codigo, modulo, nombre, descripcion) VALUES ($1, $2, $3, $4) RETURNING id`,
    [codigo, modulo, nombre, descripcion],
  );
  return rows[0].id;
}

// Agrega el permiso al perfil de los tipos de usuario indicados.
export async function asignarATipos(cliente, idPermiso, idsTipos) {
  if (idsTipos.length === 0) return;
  await cliente.query(
    `INSERT INTO tbl_permisos_perfiles (id_usuario_tipo, id_permiso)
     SELECT unnest($2::int[]), $1`,
    [idPermiso, idsTipos],
  );
}

export async function registrarBitacora(cliente, { idActor, idSucursal, accion, idRegistro, antes, despues, ip }) {
  await cliente.query(
    `INSERT INTO tbl_bitacora (id_usuario, id_sucursal, accion, tabla, id_registro, datos_antes, datos_despues, ip)
     VALUES ($1, $2, $3, 'tbl_permisos', $4, $5, $6, $7)`,
    [idActor, idSucursal, accion, idRegistro, antes ?? null, despues ?? null, ip],
  );
}
