// Consultas del módulo de usuarios.

// Columnas que se muestran de cada usuario (lista y respuesta al cambiar el estado).
const SELECT_USUARIO = `
  SELECT u.id, u.usuario, u.nombre, u.correo, u.activo,
         u.debe_cambiar_contrasena,
         COALESCE(u.bloqueado_hasta > NOW(), FALSE) AS bloqueado,
         u.ultimo_acceso, u.creado_en,
         ut.id AS id_tipo, ut.nombre AS tipo,
         s.id AS id_sucursal, s.codigo AS sucursal_codigo, s.nombre AS sucursal_nombre
  FROM tbl_usuarios u
  JOIN tbl_usuarios_tipos ut ON ut.id = u.id_usuario_tipo
  JOIN tbl_sucursales s      ON s.id = u.id_sucursal`;

const aUsuario = (f) => ({
  id: f.id,
  usuario: f.usuario,
  nombre: f.nombre,
  correo: f.correo,
  activo: f.activo,
  bloqueado: f.bloqueado,
  debeCambiarContrasena: f.debe_cambiar_contrasena,
  ultimoAcceso: f.ultimo_acceso,
  creadoEn: f.creado_en,
  tipo: { id: f.id_tipo, nombre: f.tipo },
  sucursal: { id: f.id_sucursal, codigo: f.sucursal_codigo, nombre: f.sucursal_nombre },
});

// Lista de usuarios ordenada: activos primero, luego por nombre.
export async function listarUsuarios(cliente) {
  const { rows } = await cliente.query(`${SELECT_USUARIO} ORDER BY u.activo DESC, u.nombre`);
  return rows.map(aUsuario);
}

export async function obtenerUsuario(cliente, id) {
  const { rows } = await cliente.query(`${SELECT_USUARIO} WHERE u.id = $1`, [id]);
  return rows[0] ? aUsuario(rows[0]) : null;
}

// Bloquea la fila del usuario y devuelve su estado actual (null si no existe).
export async function bloquearUsuario(cliente, id) {
  const { rows } = await cliente.query(`SELECT id, activo FROM tbl_usuarios WHERE id = $1 FOR UPDATE`, [id]);
  return rows[0] ?? null;
}

// Al desactivar, el trigger trg_usuarios_revocar_sesiones cierra todas sus sesiones
// (motivo 'usuario_desactivado') y el login lo rechaza.
export async function guardarEstado(cliente, { id, activo, idActor }) {
  await cliente.query(
    `UPDATE tbl_usuarios SET activo = $2, actualizado_por = $3 WHERE id = $1`,
    [id, activo, idActor],
  );
}

// Registra en la bitácora una acción de un usuario (actor) sobre otro (registro).
export async function registrarBitacora(cliente, { idActor, idSucursal, accion, idRegistro, antes, despues, ip }) {
  await cliente.query(
    `INSERT INTO tbl_bitacora (id_usuario, id_sucursal, accion, tabla, id_registro, datos_antes, datos_despues, ip)
     VALUES ($1, $2, $3, 'tbl_usuarios', $4, $5, $6, $7)`,
    [idActor, idSucursal, accion, idRegistro, antes ?? null, despues ?? null, ip],
  );
}

// ---- Alta de usuarios -------------------------------------------------------------

// Opciones del formulario: tipos de usuario y sucursales activos.
export async function listarCatalogos(cliente) {
  const [tipos, sucursales] = await Promise.all([
    cliente.query(`SELECT id, nombre, descripcion FROM tbl_usuarios_tipos WHERE activo ORDER BY id`),
    cliente.query(
      `SELECT id, codigo, nombre, es_principal AS "esPrincipal"
       FROM tbl_sucursales WHERE activo ORDER BY es_principal DESC, nombre`,
    ),
  ]);
  return { tipos: tipos.rows, sucursales: sucursales.rows };
}

// El nombre de usuario y el correo no se repiten (sin distinguir mayúsculas).
// idExcluir: al editar, el propio usuario no cuenta como repetido.
export async function existeUsuario(cliente, usuario, idExcluir = null) {
  const { rowCount } = await cliente.query(
    `SELECT 1 FROM tbl_usuarios WHERE lower(usuario) = lower($1) AND id IS DISTINCT FROM $2`,
    [usuario, idExcluir],
  );
  return rowCount > 0;
}

export async function existeCorreo(cliente, correo, idExcluir = null) {
  const { rowCount } = await cliente.query(
    `SELECT 1 FROM tbl_usuarios WHERE lower(btrim(correo)) = lower($1) AND id IS DISTINCT FROM $2`,
    [correo, idExcluir],
  );
  return rowCount > 0;
}

export async function tipoActivo(cliente, id) {
  const { rowCount } = await cliente.query(`SELECT 1 FROM tbl_usuarios_tipos WHERE id = $1 AND activo`, [id]);
  return rowCount > 0;
}

export async function sucursalActiva(cliente, id) {
  const { rowCount } = await cliente.query(`SELECT 1 FROM tbl_sucursales WHERE id = $1 AND activo`, [id]);
  return rowCount > 0;
}

// Crea el usuario con la contraseña temporal (bcrypt en PostgreSQL) y lo autoriza en su sucursal.
// debe_cambiar_contrasena = TRUE: al primer ingreso se le pide cambiarla.
export async function crearUsuario(cliente, { usuario, nombre, correo, contrasena, idTipo, idSucursal, idActor }) {
  const { rows } = await cliente.query(
    `INSERT INTO tbl_usuarios
       (usuario, nombre, correo, hash_contrasena, id_usuario_tipo, id_sucursal, debe_cambiar_contrasena, creado_por)
     VALUES ($1, $2, $3, crypt($4, gen_salt('bf', 10)), $5, $6, TRUE, $7)
     RETURNING id`,
    [usuario, nombre, correo, contrasena, idTipo, idSucursal, idActor],
  );
  const id = rows[0].id;
  await cliente.query(`INSERT INTO tbl_usuarios_sucursales (id_usuario, id_sucursal) VALUES ($1, $2)`, [id, idSucursal]);
  return id;
}

// ---- Edición de usuarios ----------------------------------------------------------

// Bloquea la fila y devuelve los datos editables tal como están ahora (null si no existe).
export async function bloquearParaEditar(cliente, id) {
  const { rows } = await cliente.query(
    `SELECT id, usuario, nombre, correo, id_usuario_tipo AS "idTipo", id_sucursal AS "idSucursal", activo,
            COALESCE(bloqueado_hasta > NOW(), FALSE) AS bloqueado
     FROM tbl_usuarios WHERE id = $1 FOR UPDATE`,
    [id],
  );
  return rows[0] ?? null;
}

// Guarda los datos. Si se desactiva, el trigger trg_usuarios_revocar_sesiones cierra sus sesiones.
// actualizado_en lo llena el trigger genérico.
export async function guardarUsuario(cliente, { id, usuario, nombre, correo, idTipo, idSucursal, activo, idActor }) {
  await cliente.query(
    `UPDATE tbl_usuarios
     SET usuario = $2, nombre = $3, correo = $4, id_usuario_tipo = $5, id_sucursal = $6, activo = $7,
         actualizado_por = $8
     WHERE id = $1`,
    [id, usuario, nombre, correo, idTipo, idSucursal, activo, idActor],
  );
}

// La sucursal asignada siempre queda autorizada; la anterior deja de estarlo.
export async function cambiarSucursalAutorizada(cliente, id, anterior, nueva) {
  await cliente.query(`DELETE FROM tbl_usuarios_sucursales WHERE id_usuario = $1 AND id_sucursal = $2`, [id, anterior]);
  await cliente.query(
    `INSERT INTO tbl_usuarios_sucursales (id_usuario, id_sucursal) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
    [id, nueva],
  );
}

// Contraseña temporal nueva: debe cambiarla al ingresar y se quita cualquier bloqueo.
// El trigger trg_usuarios_revocar_sesiones cierra sus sesiones (motivo 'cambio_contrasena').
export async function restablecerContrasena(cliente, id, contrasena) {
  await cliente.query(
    `UPDATE tbl_usuarios
     SET hash_contrasena = crypt($2, gen_salt('bf', 10)), debe_cambiar_contrasena = TRUE,
         intentos_fallidos = 0, bloqueado_hasta = NULL
     WHERE id = $1`,
    [id, contrasena],
  );
}

export async function desbloquear(cliente, id) {
  await cliente.query(`UPDATE tbl_usuarios SET intentos_fallidos = 0, bloqueado_hasta = NULL WHERE id = $1`, [id]);
}

// ---- Permisos del usuario -----------------------------------------------------------

// Heredados: los permisos ACTIVOS del perfil de su tipo de usuario.
// Adicionales: los asignados directamente al usuario (tbl_permisos_usuarios), con su vigencia.
//   vigente   → no ha vencido
//   heredado  → su tipo ya lo tiene, así que el adicional no le agrega nada
// En ambos, según la jerarquía (vw_permisos_jerarquia):
//   efectivo  → tiene el acceso a su módulo y aplicativo (si además está activo y vigente, cuenta)
//   faltan    → nombres de los accesos de arriba que le faltan, p. ej. ['Acceso a administración']
//   No depende de que el usuario esté activo: muestra qué tendría al activarlo.
const CON_BASE = `
  WITH base AS (
    SELECT p.codigo
      FROM tbl_usuarios u
      JOIN tbl_permisos_perfiles pp ON pp.id_usuario_tipo = u.id_usuario_tipo
      JOIN tbl_permisos p           ON p.id = pp.id_permiso AND p.activo
     WHERE u.id = $1
    UNION
    SELECT p.codigo
      FROM tbl_permisos_usuarios pu
      JOIN tbl_permisos p ON p.id = pu.id_permiso AND p.activo
     WHERE pu.id_usuario = $1 AND (pu.vence_en IS NULL OR pu.vence_en > NOW())
  )`;
const CON_JERARQUIA = 'JOIN vw_permisos_jerarquia j ON j.id_permiso = p.id';
const JERARQUIA = `
  (j.nivel IS NOT NULL
   AND (j.codigo_modulo IS NULL OR j.codigo_modulo IN (SELECT codigo FROM base))
   AND (j.codigo_aplicativo IS NULL OR j.codigo_aplicativo IN (SELECT codigo FROM base))) AS efectivo,
  ARRAY(SELECT r.nombre
          FROM tbl_permisos r
          JOIN vw_permisos_jerarquia rj ON rj.id_permiso = r.id
         WHERE r.codigo IN (j.codigo_modulo, j.codigo_aplicativo)
           AND r.codigo NOT IN (SELECT codigo FROM base)
         ORDER BY rj.nivel) AS faltan`;

export async function listarPermisosUsuario(cliente, id) {
  const [heredados, adicionales] = await Promise.all([
    cliente.query(
      `${CON_BASE}
       SELECT p.id, p.codigo, p.modulo, p.nombre, p.descripcion, ${JERARQUIA}
         FROM tbl_usuarios u
         JOIN tbl_permisos_perfiles pp ON pp.id_usuario_tipo = u.id_usuario_tipo
         JOIN tbl_permisos p           ON p.id = pp.id_permiso AND p.activo
         ${CON_JERARQUIA}
        WHERE u.id = $1
        ORDER BY p.modulo, p.id`,
      [id],
    ),
    cliente.query(
      `${CON_BASE}
       SELECT p.id, p.codigo, p.modulo, p.nombre, p.descripcion, p.activo, ${JERARQUIA},
              pu.motivo, pu.asignado_en AS "asignadoEn", pu.vence_en AS "venceEn",
              a.nombre AS "asignadoPor",
              (pu.vence_en IS NULL OR pu.vence_en > NOW()) AS vigente,
              EXISTS (SELECT 1 FROM tbl_permisos_perfiles pp
                       WHERE pp.id_usuario_tipo = u.id_usuario_tipo AND pp.id_permiso = p.id) AS heredado
         FROM tbl_permisos_usuarios pu
         JOIN tbl_usuarios u      ON u.id = pu.id_usuario
         JOIN tbl_permisos p      ON p.id = pu.id_permiso
         LEFT JOIN tbl_usuarios a ON a.id = pu.asignado_por
         ${CON_JERARQUIA}
        WHERE pu.id_usuario = $1
        ORDER BY p.modulo, p.id`,
      [id],
    ),
  ]);
  return { heredados: heredados.rows, adicionales: adicionales.rows };
}

// Datos del permiso para asignarlo como adicional (null si no existe).
//   heredado  → el tipo del usuario ya lo tiene
//   adicional → la asignación adicional que ya tiene (vigente o vencida), o null
export async function revisarPermisoAdicional(cliente, idUsuario, idPermiso) {
  const { rows } = await cliente.query(
    `SELECT p.id, p.codigo, p.nombre, p.activo,
            EXISTS (SELECT 1 FROM tbl_usuarios u
                      JOIN tbl_permisos_perfiles pp ON pp.id_usuario_tipo = u.id_usuario_tipo
                     WHERE u.id = $1 AND pp.id_permiso = p.id) AS heredado,
            (SELECT json_build_object('vigente', pu.vence_en IS NULL OR pu.vence_en > NOW())
               FROM tbl_permisos_usuarios pu
              WHERE pu.id_usuario = $1 AND pu.id_permiso = p.id) AS adicional
       FROM tbl_permisos p
      WHERE p.id = $2`,
    [idUsuario, idPermiso],
  );
  return rows[0] ?? null;
}

// Asigna el permiso adicional. Si tenía uno vencido del mismo permiso, se reemplaza.
export async function asignarPermisoAdicional(cliente, { idUsuario, idPermiso, motivo, venceEn, idActor }) {
  await cliente.query(
    `INSERT INTO tbl_permisos_usuarios (id_usuario, id_permiso, motivo, vence_en, asignado_por)
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (id_usuario, id_permiso)
     DO UPDATE SET motivo = EXCLUDED.motivo, vence_en = EXCLUDED.vence_en,
                   asignado_por = EXCLUDED.asignado_por, asignado_en = NOW()`,
    [idUsuario, idPermiso, motivo, venceEn, idActor],
  );
}

// Quita el permiso adicional y devuelve cómo estaba (null si no lo tenía).
export async function retirarPermisoAdicional(cliente, idUsuario, idPermiso) {
  const { rows } = await cliente.query(
    `DELETE FROM tbl_permisos_usuarios pu
      USING tbl_permisos p
      WHERE pu.id_usuario = $1 AND pu.id_permiso = $2 AND p.id = pu.id_permiso
      RETURNING p.id AS "idPermiso", p.codigo, p.nombre, pu.motivo,
                pu.asignado_en AS "asignadoEn", pu.asignado_por AS "asignadoPor", pu.vence_en AS "venceEn"`,
    [idUsuario, idPermiso],
  );
  return rows[0] ?? null;
}
