// Consultas del aplicativo Proveedores.

// Cada proveedor con totales: productos activos que surte, contactos, contacto principal,
// saldo pendiente de compras recibidas (en lempiras) y compras en borrador.
const SELECT_PROVEEDOR = `
  SELECT v.id, v.codigo, v.nombre, v.razon_social, v.rtn, v.telefono, v.correo, v.direccion,
         v.dias_credito, v.dias_visita, v.observacion, v.activo, v.creado_en, v.actualizado_en,
         u.nombre AS actualizado_por,
         (SELECT COUNT(*)::int FROM tbl_productos_proveedores pp JOIN tbl_productos p ON p.id = pp.id_producto
           WHERE pp.id_proveedor = v.id AND pp.activo AND p.activo) AS productos,
         (SELECT COUNT(*)::int FROM tbl_contactos k WHERE k.id_proveedor = v.id) AS contactos,
         (SELECT jsonb_build_object('nombre', k.nombre, 'telefono', COALESCE(k.telefono, ''), 'cargo', COALESCE(k.cargo, ''))
            FROM tbl_contactos k WHERE k.id_proveedor = v.id ORDER BY k.es_principal DESC, k.id LIMIT 1) AS contacto,
         (SELECT COALESCE(SUM(c.saldo * c.tasa_cambio), 0)::float8 FROM tbl_compras c
           WHERE c.id_proveedor = v.id AND c.estado = 'recibida' AND c.saldo > 0) AS saldo,
         (SELECT COUNT(*)::int FROM tbl_compras c WHERE c.id_proveedor = v.id AND c.estado = 'borrador') AS borradores
    FROM tbl_proveedores v
    LEFT JOIN tbl_usuarios u ON u.id = v.actualizado_por`;

const aProveedor = (f) => ({
  id: f.id,
  codigo: f.codigo,
  nombre: f.nombre,
  razonSocial: f.razon_social ?? '',
  rtn: f.rtn ?? '',
  telefono: f.telefono ?? '',
  correo: f.correo ?? '',
  direccion: f.direccion ?? '',
  diasCredito: f.dias_credito,
  diasVisita: f.dias_visita ?? '',
  observacion: f.observacion ?? '',
  activo: f.activo,
  creadoEn: f.creado_en,
  actualizadoEn: f.actualizado_en,
  actualizadoPor: f.actualizado_por,
  productos: f.productos,
  contactos: f.contactos,
  contacto: f.contacto,
  saldo: f.saldo,
  borradores: f.borradores,
});

export async function listarProveedores(cliente) {
  const { rows } = await cliente.query(`${SELECT_PROVEEDOR} ORDER BY v.activo DESC, lower(v.nombre)`);
  return rows.map(aProveedor);
}

export async function obtenerProveedor(cliente, id) {
  const { rows } = await cliente.query(`${SELECT_PROVEEDOR} WHERE v.id = $1`, [id]);
  return rows[0] ? aProveedor(rows[0]) : null;
}

export async function bloquearProveedor(cliente, id) {
  const { rowCount } = await cliente.query(`SELECT 1 FROM tbl_proveedores WHERE id = $1 FOR UPDATE`, [id]);
  return rowCount ? obtenerProveedor(cliente, id) : null;
}

// Otro proveedor con el mismo nombre o RTN: { nombre, rtn } con el nombre del otro.
export async function buscarRepetidos(cliente, { nombre, rtn }, idExcluir = null) {
  const { rows } = await cliente.query(
    `SELECT (SELECT nombre FROM tbl_proveedores WHERE lower(btrim(nombre)) = lower($1) AND id IS DISTINCT FROM $3 LIMIT 1) AS nombre,
            (SELECT nombre FROM tbl_proveedores WHERE $2 <> '' AND rtn = $2 AND id IS DISTINCT FROM $3 LIMIT 1) AS rtn`,
    [nombre, rtn, idExcluir],
  );
  return rows[0];
}

// Siguiente código: PRV0001, PRV0002…
export async function siguienteCodigo(cliente) {
  const { rows } = await cliente.query(
    `SELECT COALESCE(MAX(substring(codigo FROM 4)::bigint), 0) + 1 AS n FROM tbl_proveedores WHERE codigo ~ '^PRV[0-9]{1,12}$'`,
  );
  return `PRV${String(rows[0].n).padStart(4, '0')}`;
}

const COLUMNAS = [
  ['nombre', 'nombre'],
  ['razonSocial', 'razon_social'],
  ['rtn', 'rtn'],
  ['telefono', 'telefono'],
  ['correo', 'correo'],
  ['direccion', 'direccion'],
  ['diasCredito', 'dias_credito'],
  ['diasVisita', 'dias_visita'],
  ['observacion', 'observacion'],
  ['activo', 'activo'],
];
const valores = (v) => COLUMNAS.map(([k]) => (v[k] === '' ? null : v[k]));

export async function crearProveedor(cliente, codigo, v, idActor) {
  const { rows } = await cliente.query(
    `INSERT INTO tbl_proveedores (codigo, ${COLUMNAS.map(([, c]) => c).join(', ')}, creado_por)
     VALUES ($1, ${COLUMNAS.map((_, i) => `$${i + 2}`).join(', ')}, $${COLUMNAS.length + 2})
     RETURNING id`,
    [codigo, ...valores(v), idActor],
  );
  return rows[0].id;
}

export async function guardarProveedor(cliente, id, v, idActor) {
  await cliente.query(
    `UPDATE tbl_proveedores
        SET ${COLUMNAS.map(([, c], i) => `${c} = $${i + 2}`).join(', ')}, actualizado_por = $${COLUMNAS.length + 2}
      WHERE id = $1`,
    [id, ...valores(v), idActor],
  );
}

// ---- Productos que surte ------------------------------------------------------------
// Compras (no borradores) de un producto a un proveedor: con alguna, la relación no se quita (solo se inactiva).
const COMPRAS_DEL_PRODUCTO = `(SELECT COUNT(DISTINCT c.id)::int FROM tbl_compras_det d JOIN tbl_compras c ON c.id = d.id_compra
                                WHERE c.id_proveedor = pp.id_proveedor AND d.id_producto = pp.id_producto AND c.estado <> 'borrador')`;

// otroPreferido: proveedor preferido del producto cuando no es este.
// enLista: la relación está activa (FALSE = inactivada; las compras la vuelven a activar).
export async function productosDeProveedor(cliente, idProveedor) {
  const { rows } = await cliente.query(
    `SELECT p.id, p.codigo, p.nombre, COALESCE(p.presentacion, '') AS presentacion, p.activo,
            un.codigo AS unidad, COALESCE(pp.codigo_proveedor, '') AS "codigoProveedor",
            pp.ultimo_costo::float8 AS "ultimoCosto", to_char(pp.ultima_compra, 'YYYY-MM-DD') AS "ultimaCompra", pp.es_preferido AS "esPreferido",
            pp.activo AS "enLista", ${COMPRAS_DEL_PRODUCTO} AS compras,
            (SELECT v.nombre FROM tbl_productos_proveedores x JOIN tbl_proveedores v ON v.id = x.id_proveedor
              WHERE x.id_producto = p.id AND x.es_preferido AND x.id_proveedor <> $1) AS "otroPreferido"
       FROM tbl_productos_proveedores pp
       JOIN tbl_productos p ON p.id = pp.id_producto
       JOIN tbl_productos_unidades un ON un.id = p.id_unidad
      WHERE pp.id_proveedor = $1
      ORDER BY pp.activo AND p.activo DESC, lower(p.nombre), lower(COALESCE(p.presentacion, ''))`,
    [idProveedor],
  );
  return rows;
}

export async function obtenerProductoBasico(cliente, idProducto) {
  const { rows } = await cliente.query(`SELECT id, nombre, activo FROM tbl_productos WHERE id = $1`, [idProducto]);
  return rows[0] ?? null;
}

export async function obtenerAsignacion(cliente, idProveedor, idProducto) {
  const { rows } = await cliente.query(
    `SELECT COALESCE(pp.codigo_proveedor, '') AS "codigoProveedor", pp.es_preferido AS "esPreferido", pp.activo,
            ${COMPRAS_DEL_PRODUCTO} AS compras
       FROM tbl_productos_proveedores pp WHERE pp.id_proveedor = $1 AND pp.id_producto = $2 FOR UPDATE OF pp`,
    [idProveedor, idProducto],
  );
  return rows[0] ?? null;
}

// Si se marca como preferido, el producto deja de tener otro proveedor preferido.
// Devuelve el nombre del proveedor que dejó de ser preferido (o null).
async function quitarPreferido(cliente, idProveedor, idProducto) {
  const { rows } = await cliente.query(
    `UPDATE tbl_productos_proveedores x SET es_preferido = FALSE
       FROM tbl_proveedores v
      WHERE v.id = x.id_proveedor AND x.id_producto = $2 AND x.es_preferido AND x.id_proveedor <> $1
      RETURNING v.nombre`,
    [idProveedor, idProducto],
  );
  return rows[0]?.nombre ?? null;
}

export async function asignarProducto(cliente, idProveedor, idProducto, { codigoProveedor, esPreferido }) {
  const anterior = esPreferido ? await quitarPreferido(cliente, idProveedor, idProducto) : null;
  await cliente.query(
    `INSERT INTO tbl_productos_proveedores (id_producto, id_proveedor, codigo_proveedor, es_preferido) VALUES ($1, $2, $3, $4)`,
    [idProducto, idProveedor, codigoProveedor || null, esPreferido],
  );
  return anterior;
}

export async function guardarAsignacion(cliente, idProveedor, idProducto, { codigoProveedor, esPreferido, activo }) {
  const anterior = esPreferido ? await quitarPreferido(cliente, idProveedor, idProducto) : null;
  await cliente.query(
    `UPDATE tbl_productos_proveedores SET codigo_proveedor = $3, es_preferido = $4, activo = $5 WHERE id_proveedor = $1 AND id_producto = $2`,
    [idProveedor, idProducto, codigoProveedor || null, esPreferido, activo],
  );
  return anterior;
}

export async function quitarAsignacion(cliente, idProveedor, idProducto) {
  await cliente.query(`DELETE FROM tbl_productos_proveedores WHERE id_proveedor = $1 AND id_producto = $2`, [idProveedor, idProducto]);
}

export async function registrarBitacora(cliente, { idActor, idSucursal, accion, idRegistro, antes, despues, ip }) {
  await cliente.query(
    `INSERT INTO tbl_bitacora (id_usuario, id_sucursal, accion, tabla, id_registro, datos_antes, datos_despues, ip)
     VALUES ($1, $2, $3, 'tbl_proveedores', $4, $5, $6, $7)`,
    [idActor, idSucursal, accion, idRegistro, antes ?? null, despues ?? null, ip],
  );
}
