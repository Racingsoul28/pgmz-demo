// Contactos (personas) de un proveedor o de un cliente: tbl_contactos tiene exactamente uno de los dos.
//   duenio: 'proveedor' | 'cliente'  →  columna id_proveedor | id_cliente

const columna = (duenio) => (duenio === 'proveedor' ? 'id_proveedor' : 'id_cliente');

export async function listarContactos(cliente, duenio, idDuenio) {
  const { rows } = await cliente.query(
    `SELECT id, nombre, COALESCE(cargo, '') AS cargo, COALESCE(telefono, '') AS telefono, COALESCE(correo, '') AS correo,
            es_principal AS "esPrincipal", COALESCE(observacion, '') AS observacion
       FROM tbl_contactos WHERE ${columna(duenio)} = $1
      ORDER BY es_principal DESC, nombre`,
    [idDuenio],
  );
  return rows;
}

export async function obtenerContacto(cliente, duenio, idDuenio, id) {
  const { rows } = await cliente.query(
    `SELECT id, nombre, COALESCE(cargo, '') AS cargo, COALESCE(telefono, '') AS telefono, COALESCE(correo, '') AS correo,
            es_principal AS "esPrincipal", COALESCE(observacion, '') AS observacion
       FROM tbl_contactos WHERE id = $1 AND ${columna(duenio)} = $2 FOR UPDATE`,
    [id, idDuenio],
  );
  return rows[0] ?? null;
}

const nulo = (v) => (v === '' ? null : v);

async function quitarPrincipal(cliente, duenio, idDuenio, idExcluir) {
  await cliente.query(
    `UPDATE tbl_contactos SET es_principal = FALSE WHERE ${columna(duenio)} = $1 AND es_principal AND id IS DISTINCT FROM $2`,
    [idDuenio, idExcluir],
  );
}

export async function crearContacto(cliente, duenio, idDuenio, v, idActor) {
  if (v.esPrincipal) await quitarPrincipal(cliente, duenio, idDuenio, null);
  const { rows } = await cliente.query(
    `INSERT INTO tbl_contactos (${columna(duenio)}, nombre, cargo, telefono, correo, es_principal, observacion, creado_por)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
    [idDuenio, v.nombre, nulo(v.cargo), nulo(v.telefono), nulo(v.correo), v.esPrincipal, nulo(v.observacion), idActor],
  );
  return rows[0].id;
}

export async function guardarContacto(cliente, duenio, idDuenio, id, v, idActor) {
  if (v.esPrincipal) await quitarPrincipal(cliente, duenio, idDuenio, id);
  await cliente.query(
    `UPDATE tbl_contactos SET nombre = $2, cargo = $3, telefono = $4, correo = $5, es_principal = $6, observacion = $7,
            actualizado_por = $8
      WHERE id = $1`,
    [id, v.nombre, nulo(v.cargo), nulo(v.telefono), nulo(v.correo), v.esPrincipal, nulo(v.observacion), idActor],
  );
}

export async function quitarContacto(cliente, id) {
  await cliente.query(`DELETE FROM tbl_contactos WHERE id = $1`, [id]);
}

// Si el dueño tiene contactos y ninguno es principal, lo pasa a ser el más antiguo.
export async function asegurarPrincipal(cliente, duenio, idDuenio) {
  await cliente.query(
    `UPDATE tbl_contactos SET es_principal = TRUE
      WHERE id = (SELECT id FROM tbl_contactos WHERE ${columna(duenio)} = $1 ORDER BY id LIMIT 1)
        AND NOT EXISTS (SELECT 1 FROM tbl_contactos WHERE ${columna(duenio)} = $1 AND es_principal)`,
    [idDuenio],
  );
}
