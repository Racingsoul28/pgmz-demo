// Consultas del aplicativo Respaldos. Los respaldos en sí son archivos (utl_respaldos.js).

// Bases que deja cada restauración: <base>_anterior_<AAAAMMDD>_<HHMMSS>.
export async function listarAnteriores(cliente) {
  const { rows } = await cliente.query(
    `SELECT datname AS nombre, pg_database_size(datname)::FLOAT8 AS tamano
     FROM pg_database
     WHERE datname LIKE replace(current_database(), '_', '\\_') || '\\_anterior\\_%'
     ORDER BY datname DESC`,
  );
  return rows;
}

// Última vez que alguien descargó un respaldo (la copia fuera del servidor), según la bitácora.
//   → { fecha, usuario, archivo } | null
export async function ultimaDescarga(cliente) {
  const { rows } = await cliente.query(
    `SELECT b.fecha, u.nombre AS usuario, b.datos_despues->>'archivo' AS archivo
     FROM tbl_bitacora b
     LEFT JOIN tbl_usuarios u ON u.id = b.id_usuario
     WHERE b.accion = 'respaldo_descargado'
     ORDER BY b.fecha DESC
     LIMIT 1`,
  );
  return rows[0] ?? null;
}

export async function baseActual(cliente) {
  const { rows } = await cliente.query('SELECT current_database() AS nombre');
  return rows[0].nombre;
}

// DROP DATABASE no admite parámetros: el nombre llega ya validado con un patrón estricto
// (letras, números y guion bajo) y se comprueba que exista.
export async function borrarBase(cliente, nombre) {
  await cliente.query(`DROP DATABASE "${nombre}" WITH (FORCE)`);
}

// ¿La contraseña es la del usuario? Bloquea la fila: el contador de fallos se actualiza después.
export async function contrasenaCorrecta(cliente, idUsuario, contrasena) {
  const { rows } = await cliente.query(
    'SELECT hash_contrasena = crypt($2, hash_contrasena) AS ok FROM tbl_usuarios WHERE id = $1 FOR UPDATE',
    [idUsuario, contrasena],
  );
  return Boolean(rows[0]?.ok);
}

export async function registrarBitacora(cliente, { idUsuario, idSucursal, accion, datos, ip }) {
  await cliente.query(
    `INSERT INTO tbl_bitacora (id_usuario, id_sucursal, accion, datos_despues, ip)
     VALUES ($1, $2, $3, $4, $5)`,
    [idUsuario, idSucursal, accion, datos ?? null, ip],
  );
}
