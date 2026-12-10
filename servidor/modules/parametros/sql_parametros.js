// Consultas del aplicativo de parámetros.

// Grupos (tbl_parametros_tipos) con el código del permiso que los protege, en orden de pantalla.
export async function listarGrupos(cliente) {
  const { rows } = await cliente.query(
    `SELECT t.id, t.titulo, t.descripcion, t.orden, p.codigo AS permiso
       FROM tbl_parametros_tipos t
       JOIN tbl_permisos p ON p.id = t.id_permiso
      ORDER BY t.orden, t.id`,
  );
  return rows;
}

const SELECT_PARAMETRO = `
  SELECT p.id, p.clave, p.valor, p.tipo_dato, p.id_parametro_tipo, p.nombre, p.descripcion,
         p.editable, p.actualizado_en, u.nombre AS actualizado_por
    FROM tbl_parametros p
    LEFT JOIN tbl_usuarios u ON u.id = p.actualizado_por`;

const aParametro = (f) => ({
  id: f.id,
  clave: f.clave,
  valor: f.valor ?? '',
  tipoDato: f.tipo_dato,
  idGrupo: f.id_parametro_tipo,
  nombre: f.nombre,
  descripcion: f.descripcion,
  editable: f.editable,
  actualizadoEn: f.actualizado_en,
  actualizadoPor: f.actualizado_por, // nombre del usuario o null (cambios hechos por scripts)
});

// Parámetros de los grupos indicados, en el orden en que se dieron de alta.
export async function listarParametros(cliente, idsGrupos) {
  const { rows } = await cliente.query(
    `${SELECT_PARAMETRO} WHERE p.id_parametro_tipo = ANY($1::int[]) ORDER BY p.id`,
    [idsGrupos],
  );
  return rows.map(aParametro);
}

// Valor de un parámetro por clave, o null si no existe.
export async function valorDe(cliente, clave) {
  const { rows } = await cliente.query('SELECT valor FROM tbl_parametros WHERE clave = $1', [clave]);
  return rows[0]?.valor ?? null;
}

// Bloquea los parámetros indicados y devuelve sus datos actuales con el permiso de su grupo.
export async function bloquearParametros(cliente, ids) {
  const { rows } = await cliente.query(
    `SELECT p.id, p.clave, p.valor, p.tipo_dato, p.nombre, p.editable, pe.codigo AS permiso
       FROM tbl_parametros p
       JOIN tbl_parametros_tipos t ON t.id = p.id_parametro_tipo
       JOIN tbl_permisos pe        ON pe.id = t.id_permiso
      WHERE p.id = ANY($1::int[])
      ORDER BY p.id
        FOR UPDATE OF p`,
    [ids],
  );
  return rows;
}

export async function guardarValor(cliente, { id, valor, idActor }) {
  await cliente.query(
    `UPDATE tbl_parametros SET valor = $2, actualizado_en = NOW(), actualizado_por = $3 WHERE id = $1`,
    [id, valor, idActor],
  );
}

export async function registrarBitacora(cliente, { idActor, idSucursal, idRegistro, antes, despues, ip }) {
  await cliente.query(
    `INSERT INTO tbl_bitacora (id_usuario, id_sucursal, accion, tabla, id_registro, datos_antes, datos_despues, ip)
     VALUES ($1, $2, 'parametro_editado', 'tbl_parametros', $3, $4, $5, $6)`,
    [idActor, idSucursal, idRegistro, antes, despues, ip],
  );
}
