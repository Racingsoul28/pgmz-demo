// Consultas del aplicativo de sucursales.

// Cada sucursal con cuántos usuarios activos tiene asignados y cuántas cajas activas.
const SELECT_SUCURSAL = `
  SELECT s.id, s.codigo, s.nombre, s.codigo_establecimiento, s.direccion, s.municipio, s.departamento,
         s.telefono, s.correo, s.es_principal, s.activo, s.creado_en, s.actualizado_en,
         u.nombre AS actualizado_por,
         (SELECT COUNT(*)::int FROM tbl_usuarios x WHERE x.id_sucursal = s.id AND x.activo) AS usuarios,
         (SELECT COUNT(*)::int FROM tbl_cajas c WHERE c.id_sucursal = s.id AND c.activo)    AS cajas
    FROM tbl_sucursales s
    LEFT JOIN tbl_usuarios u ON u.id = s.actualizado_por`;

const aSucursal = (f) => ({
  id: f.id,
  codigo: f.codigo,
  nombre: f.nombre,
  codigoEstablecimiento: f.codigo_establecimiento,
  direccion: f.direccion ?? '',
  municipio: f.municipio ?? '',
  departamento: f.departamento ?? '',
  telefono: f.telefono ?? '',
  correo: f.correo ?? '',
  esPrincipal: f.es_principal,
  activo: f.activo,
  creadoEn: f.creado_en,
  actualizadoEn: f.actualizado_en,
  actualizadoPor: f.actualizado_por,
  usuarios: f.usuarios,
  cajas: f.cajas,
});

// La principal primero, después las activas y por nombre.
export async function listarSucursales(cliente) {
  const { rows } = await cliente.query(`${SELECT_SUCURSAL} ORDER BY s.es_principal DESC, s.activo DESC, s.nombre`);
  return rows.map(aSucursal);
}

export async function obtenerSucursal(cliente, id) {
  const { rows } = await cliente.query(`${SELECT_SUCURSAL} WHERE s.id = $1`, [id]);
  return rows[0] ? aSucursal(rows[0]) : null;
}

// Usuarios que tienen la sucursal asignada (activos primero).
export async function usuariosDeSucursal(cliente, id) {
  const { rows } = await cliente.query(
    `SELECT u.id, u.nombre, u.usuario, u.activo, t.nombre AS tipo
       FROM tbl_usuarios u
       JOIN tbl_usuarios_tipos t ON t.id = u.id_usuario_tipo
      WHERE u.id_sucursal = $1
      ORDER BY u.activo DESC, u.nombre`,
    [id],
  );
  return rows;
}

export async function cajasDeSucursal(cliente, id) {
  const { rows } = await cliente.query(
    `SELECT id, nombre, punto_emision AS "puntoEmision", activo
       FROM tbl_cajas
      WHERE id_sucursal = $1
      ORDER BY activo DESC, punto_emision`,
    [id],
  );
  return rows;
}

// Bloquea la sucursal y devuelve sus datos actuales (mismo formato que obtenerSucursal).
export async function bloquearSucursal(cliente, id) {
  const { rowCount } = await cliente.query(`SELECT 1 FROM tbl_sucursales WHERE id = $1 FOR UPDATE`, [id]);
  return rowCount ? obtenerSucursal(cliente, id) : null;
}

// Qué datos ya usa otra sucursal: { codigo, nombre, codigoEstablecimiento } con el nombre de la otra.
export async function buscarRepetidos(cliente, { codigo, nombre, codigoEstablecimiento }, idExcluir = null) {
  const { rows } = await cliente.query(
    `SELECT
       (SELECT nombre FROM tbl_sucursales WHERE upper(codigo) = upper($1) AND id IS DISTINCT FROM $4 LIMIT 1) AS codigo,
       (SELECT nombre FROM tbl_sucursales WHERE lower(btrim(nombre)) = lower($2) AND id IS DISTINCT FROM $4 LIMIT 1) AS nombre,
       (SELECT nombre FROM tbl_sucursales WHERE codigo_establecimiento = $3 AND id IS DISTINCT FROM $4 LIMIT 1)
         AS "codigoEstablecimiento"`,
    [codigo, nombre, codigoEstablecimiento, idExcluir],
  );
  return rows[0];
}

// Le quita la marca de principal a la que la tenga (antes de dársela a otra: el índice permite solo una).
// Devuelve { id, nombre } de la que la tenía, o null.
export async function quitarPrincipal(cliente, { idExcluir, idActor }) {
  const { rows } = await cliente.query(
    `UPDATE tbl_sucursales SET es_principal = FALSE, actualizado_en = NOW(), actualizado_por = $2
      WHERE es_principal AND id IS DISTINCT FROM $1
      RETURNING id, nombre`,
    [idExcluir, idActor],
  );
  return rows[0] ?? null;
}

const COLUMNAS = [
  ['codigo', 'codigo'],
  ['nombre', 'nombre'],
  ['codigoEstablecimiento', 'codigo_establecimiento'],
  ['direccion', 'direccion'],
  ['municipio', 'municipio'],
  ['departamento', 'departamento'],
  ['telefono', 'telefono'],
  ['correo', 'correo'],
  ['esPrincipal', 'es_principal'],
  ['activo', 'activo'],
];
// Los textos opcionales vacíos se guardan como NULL.
const valores = (v) => COLUMNAS.map(([k]) => (v[k] === '' ? null : v[k]));

export async function crearSucursal(cliente, v, idActor) {
  const { rows } = await cliente.query(
    `INSERT INTO tbl_sucursales (${COLUMNAS.map(([, c]) => c).join(', ')}, creado_por)
     VALUES (${COLUMNAS.map((_, i) => `$${i + 1}`).join(', ')}, $${COLUMNAS.length + 1})
     RETURNING id`,
    [...valores(v), idActor],
  );
  return rows[0].id;
}

export async function guardarSucursal(cliente, id, v, idActor) {
  await cliente.query(
    `UPDATE tbl_sucursales
        SET ${COLUMNAS.map(([, c], i) => `${c} = $${i + 2}`).join(', ')},
            actualizado_en = NOW(), actualizado_por = $${COLUMNAS.length + 2}
      WHERE id = $1`,
    [id, ...valores(v), idActor],
  );
}

// Sesiones abiertas en la sucursal (para cerrarlas al desactivarla). Devuelve cuántas se cerraron.
export async function cerrarSesionesDeSucursal(cliente, id) {
  const { rowCount } = await cliente.query(
    `UPDATE tbl_usuarios_sesiones SET revocada_en = NOW(), motivo_revocacion = 'expulsada'
      WHERE id_sucursal = $1 AND revocada_en IS NULL AND expira_en > NOW()`,
    [id],
  );
  return rowCount;
}

export async function registrarBitacora(cliente, { idActor, idSucursal, accion, idRegistro, antes, despues, ip }) {
  await cliente.query(
    `INSERT INTO tbl_bitacora (id_usuario, id_sucursal, accion, tabla, id_registro, datos_antes, datos_despues, ip)
     VALUES ($1, $2, $3, 'tbl_sucursales', $4, $5, $6, $7)`,
    [idActor, idSucursal, accion, idRegistro, antes ?? null, despues ?? null, ip],
  );
}
