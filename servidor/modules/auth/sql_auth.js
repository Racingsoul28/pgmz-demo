// Consultas del módulo de autenticación. Todas reciben el cliente de la transacción en curso.

// Usuario con su contraseña verificada dentro de PostgreSQL (pgcrypto/bcrypt).
// FOR UPDATE: dos intentos simultáneos del mismo usuario no se pisan el contador de fallos.
export async function buscarUsuarioLogin(cliente, usuario, contrasena) {
  const { rows } = await cliente.query(
    `SELECT u.id, u.id_sucursal,
            u.activo AND ut.activo                                     AS activo,
            s.activo                                                   AS sucursal_activa,
            COALESCE(u.bloqueado_hasta > NOW(), FALSE)                 AS bloqueado,
            CEIL(EXTRACT(EPOCH FROM u.bloqueado_hasta - NOW()) / 60)::INT AS minutos_bloqueo,
            u.hash_contrasena = crypt($2, u.hash_contrasena)           AS contrasena_ok
     FROM tbl_usuarios u
     JOIN tbl_usuarios_tipos ut ON ut.id = u.id_usuario_tipo
     JOIN tbl_sucursales s      ON s.id = u.id_sucursal
     WHERE u.usuario = $1
     FOR UPDATE OF u`,
    [usuario, contrasena],
  );
  return rows[0] ?? null;
}

// Si el usuario no existe se calcula igual un bcrypt para que la respuesta tarde lo mismo
// y no se pueda adivinar qué usuarios existen midiendo el tiempo.
export async function simularVerificacion(cliente, contrasena) {
  await cliente.query(`SELECT crypt($1, gen_salt('bf', 10))`, [contrasena]);
}

// Suma un intento fallido; al llegar al límite bloquea al usuario y reinicia el contador.
export async function registrarFallo(cliente, idUsuario) {
  const { rows } = await cliente.query(
    `WITH lim AS (
       SELECT fn_parametro_num('seguridad_intentos_bloqueo', 5)        AS intentos,
              fn_parametro_num('seguridad_minutos_bloqueo', 15)::INT   AS minutos
     )
     UPDATE tbl_usuarios u SET
       intentos_fallidos = CASE WHEN u.intentos_fallidos + 1 >= lim.intentos THEN 0
                                ELSE u.intentos_fallidos + 1 END,
       bloqueado_hasta   = CASE WHEN u.intentos_fallidos + 1 >= lim.intentos
                                THEN NOW() + make_interval(mins => lim.minutos)
                                ELSE u.bloqueado_hasta END
     FROM lim
     WHERE u.id = $1
     RETURNING COALESCE(u.bloqueado_hasta > NOW(), FALSE) AS bloqueado, lim.minutos`,
    [idUsuario],
  );
  return rows[0];
}

export async function registrarAcceso(cliente, idUsuario) {
  await cliente.query(
    `UPDATE tbl_usuarios
     SET intentos_fallidos = 0, bloqueado_hasta = NULL, ultimo_acceso = NOW()
     WHERE id = $1`,
    [idUsuario],
  );
}

// Vence tras los minutos de inactividad (se renueva con cada petición),
// pero nunca después de la duración máxima.
export async function crearSesion(cliente, { idUsuario, idSucursal, tokenHash, ip, dispositivo }) {
  const { rows } = await cliente.query(
    `INSERT INTO tbl_usuarios_sesiones (id_usuario, id_sucursal, token_hash, ip, dispositivo, ultimo_uso, expira_en)
     VALUES ($1, $2, $3, $4, $5, NOW(),
             LEAST(NOW() + make_interval(mins  => fn_parametro_num('seguridad_minutos_inactividad', 5)::INT),
                   NOW() + make_interval(hours => fn_parametro_num('seguridad_duracion_sesion_horas', 12)::INT)))
     RETURNING id, expira_en`,
    [idUsuario, idSucursal, tokenHash, ip, dispositivo],
  );
  return rows[0];
}

// Datos que el frontend necesita del usuario: tipo, sucursal y permisos efectivos.
export async function obtenerPerfil(cliente, idUsuario, idSucursal) {
  const { rows } = await cliente.query(
    `SELECT u.id, u.usuario, u.nombre, u.correo, u.debe_cambiar_contrasena,
            ut.id AS id_tipo, ut.nombre AS tipo,
            s.id AS id_sucursal, s.codigo AS sucursal_codigo, s.nombre AS sucursal_nombre,
            COALESCE((SELECT array_agg(p.codigo ORDER BY p.codigo)
                      FROM vw_usuarios_permisos p WHERE p.id_usuario = u.id), '{}') AS permisos
     FROM tbl_usuarios u
     JOIN tbl_usuarios_tipos ut ON ut.id = u.id_usuario_tipo
     JOIN tbl_sucursales s      ON s.id = $2
     WHERE u.id = $1`,
    [idUsuario, idSucursal],
  );
  const f = rows[0];
  if (!f) return null;
  return {
    id: f.id,
    usuario: f.usuario,
    nombre: f.nombre,
    correo: f.correo,
    debeCambiarContrasena: f.debe_cambiar_contrasena,
    tipo: { id: f.id_tipo, nombre: f.tipo },
    sucursal: { id: f.id_sucursal, codigo: f.sucursal_codigo, nombre: f.sucursal_nombre },
    permisos: f.permisos,
  };
}

export async function registrarBitacora(cliente, { idUsuario = null, idSucursal = null, accion, datos, ip }) {
  await cliente.query(
    `INSERT INTO tbl_bitacora (id_usuario, id_sucursal, accion, tabla, id_registro, datos_despues, ip)
     VALUES ($1::INT, $2, $3, 'tbl_usuarios', $1::INT, $4, $5)`,
    [idUsuario, idSucursal, accion, datos ?? null, ip],
  );
}

// Valida y renueva la sesión en una sola operación: si está vigente y el usuario sigue activo,
// actualiza ultimo_uso y corre el vencimiento por inactividad (sin pasar la duración máxima).
// No usa transacción: es una sola sentencia.
export async function renovarSesion(cliente, tokenHash) {
  const { rows } = await cliente.query(
    `UPDATE tbl_usuarios_sesiones se SET
       ultimo_uso = NOW(),
       expira_en  = LEAST(NOW() + make_interval(mins => fn_parametro_num('seguridad_minutos_inactividad', 5)::INT),
                          se.creada_en + make_interval(hours => fn_parametro_num('seguridad_duracion_sesion_horas', 12)::INT))
     FROM tbl_usuarios u
     JOIN tbl_usuarios_tipos ut ON ut.id = u.id_usuario_tipo
     WHERE se.token_hash = $1
       AND se.revocada_en IS NULL
       AND se.expira_en > NOW()
       AND se.creada_en + make_interval(hours => fn_parametro_num('seguridad_duracion_sesion_horas', 12)::INT) > NOW()
       AND u.id = se.id_usuario AND u.activo AND ut.activo
     RETURNING se.id, se.id_sucursal, se.expira_en,
               u.id AS id_usuario, u.usuario, u.nombre, u.debe_cambiar_contrasena,
               COALESCE((SELECT array_agg(p.codigo ORDER BY p.codigo)
                         FROM vw_usuarios_permisos p WHERE p.id_usuario = u.id), '{}') AS permisos`,
    [tokenHash],
  );
  return rows[0] ?? null;
}

// Cuando renovarSesion no devuelve nada: averigua por qué, para dar un mensaje claro.
export async function motivoSesionInvalida(cliente, tokenHash) {
  const { rows } = await cliente.query(
    `SELECT se.revocada_en IS NOT NULL AS revocada, se.motivo_revocacion,
            se.creada_en + make_interval(hours => fn_parametro_num('seguridad_duracion_sesion_horas', 12)::INT) <= NOW()
                                       AS vencida_maximo,
            se.expira_en <= NOW()      AS vencida,
            NOT (u.activo AND ut.activo) AS usuario_inactivo
     FROM tbl_usuarios_sesiones se
     JOIN tbl_usuarios u        ON u.id = se.id_usuario
     JOIN tbl_usuarios_tipos ut ON ut.id = u.id_usuario_tipo
     WHERE se.token_hash = $1`,
    [tokenHash],
  );
  return rows[0] ?? null;
}

export async function cerrarSesion(cliente, idSesion) {
  await cliente.query(
    `UPDATE tbl_usuarios_sesiones SET revocada_en = NOW(), motivo_revocacion = 'cierre'
     WHERE id = $1 AND revocada_en IS NULL`,
    [idSesion],
  );
}

// Verifica la contraseña actual y si la nueva es igual a la actual (ambas con bcrypt en PostgreSQL).
export async function verificarContrasenas(cliente, idUsuario, actual, nueva) {
  const { rows } = await cliente.query(
    `SELECT hash_contrasena = crypt($2, hash_contrasena) AS actual_ok,
            hash_contrasena = crypt($3, hash_contrasena) AS nueva_igual
     FROM tbl_usuarios WHERE id = $1
     FOR UPDATE`,
    [idUsuario, actual, nueva],
  );
  return rows[0];
}

// Guarda la contraseña nueva. El trigger trg_usuarios_revocar_sesiones revoca TODAS
// las sesiones del usuario (motivo 'cambio_contrasena'), incluida la actual.
export async function guardarContrasena(cliente, idUsuario, nueva) {
  await cliente.query(
    `UPDATE tbl_usuarios
     SET hash_contrasena = crypt($2, gen_salt('bf', 10)),
         debe_cambiar_contrasena = FALSE,
         intentos_fallidos = 0, bloqueado_hasta = NULL,
         actualizado_por = $1
     WHERE id = $1`,
    [idUsuario, nueva],
  );
}
