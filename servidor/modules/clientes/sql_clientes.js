// Consultas del aplicativo Clientes.

// Código del cliente fijo para ventas sin cliente (sql_05_datos.sql). No se edita ni se desactiva.
export const CODIGO_CONSUMIDOR_FINAL = 'CF';

// Cada cliente con su cuenta (vw_clientes_saldos, en lempiras), contacto principal y última compra.
const SELECT_CLIENTE = `
  SELECT c.id, c.codigo, c.nombre, c.rtn, c.identidad, c.telefono, c.correo, c.direccion,
         c.permite_credito, c.limite_credito::float8 AS limite_credito, c.dias_credito, c.es_exonerado,
         c.observacion, c.activo, c.creado_en, c.actualizado_en, u.nombre AS actualizado_por,
         COALESCE(s.saldo, 0)::float8 AS saldo, COALESCE(s.saldo_vencido, 0)::float8 AS saldo_vencido,
         COALESCE(s.ventas_pendientes, 0)::int AS ventas_pendientes,
         to_char(s.vencimiento_mas_antiguo, 'YYYY-MM-DD') AS vencimiento_mas_antiguo,
         (SELECT COUNT(*)::int FROM tbl_contactos k WHERE k.id_cliente = c.id) AS contactos,
         (SELECT jsonb_build_object('nombre', k.nombre, 'telefono', COALESCE(k.telefono, ''), 'cargo', COALESCE(k.cargo, ''))
            FROM tbl_contactos k WHERE k.id_cliente = c.id ORDER BY k.es_principal DESC, k.id LIMIT 1) AS contacto,
         (SELECT max(v.fecha) FROM tbl_ventas v WHERE v.id_cliente = c.id AND v.estado IN ('pagada', 'pendiente')) AS ultima_compra
    FROM tbl_clientes c
    LEFT JOIN vw_clientes_saldos s ON s.id_cliente = c.id
    LEFT JOIN tbl_usuarios u ON u.id = c.actualizado_por`;

const aCliente = (f) => ({
  id: f.id,
  codigo: f.codigo,
  nombre: f.nombre,
  rtn: f.rtn ?? '',
  identidad: f.identidad ?? '',
  telefono: f.telefono ?? '',
  correo: f.correo ?? '',
  direccion: f.direccion ?? '',
  permiteCredito: f.permite_credito,
  limiteCredito: f.limite_credito,
  diasCredito: f.dias_credito,
  esExonerado: f.es_exonerado,
  observacion: f.observacion ?? '',
  activo: f.activo,
  esFijo: f.codigo === CODIGO_CONSUMIDOR_FINAL,
  creadoEn: f.creado_en,
  actualizadoEn: f.actualizado_en,
  actualizadoPor: f.actualizado_por,
  saldo: f.saldo,
  saldoVencido: f.saldo_vencido,
  ventasPendientes: f.ventas_pendientes,
  vencimientoMasAntiguo: f.vencimiento_mas_antiguo,
  contactos: f.contactos,
  contacto: f.contacto,
  ultimaCompra: f.ultima_compra,
});

// El cliente fijo primero; luego activos y por nombre.
export async function listarClientes(cliente) {
  const { rows } = await cliente.query(
    `${SELECT_CLIENTE} ORDER BY (c.codigo = '${CODIGO_CONSUMIDOR_FINAL}') DESC, c.activo DESC, lower(c.nombre)`,
  );
  return rows.map(aCliente);
}

export async function obtenerCliente(cliente, id) {
  const { rows } = await cliente.query(`${SELECT_CLIENTE} WHERE c.id = $1`, [id]);
  return rows[0] ? aCliente(rows[0]) : null;
}

export async function bloquearCliente(cliente, id) {
  const { rowCount } = await cliente.query(`SELECT 1 FROM tbl_clientes WHERE id = $1 FOR UPDATE`, [id]);
  return rowCount ? obtenerCliente(cliente, id) : null;
}

// Otro cliente con el mismo RTN o identidad: { rtn, identidad } con el nombre del otro.
export async function buscarRepetidos(cliente, { rtn, identidad }, idExcluir = null) {
  const { rows } = await cliente.query(
    `SELECT (SELECT nombre FROM tbl_clientes WHERE $1 <> '' AND rtn = $1 AND id IS DISTINCT FROM $3 LIMIT 1) AS rtn,
            (SELECT nombre FROM tbl_clientes WHERE $2 <> '' AND identidad = $2 AND id IS DISTINCT FROM $3 LIMIT 1) AS identidad`,
    [rtn, identidad, idExcluir],
  );
  return rows[0];
}

// Siguiente código: CLI00001, CLI00002…
export async function siguienteCodigo(cliente) {
  const { rows } = await cliente.query(
    `SELECT COALESCE(MAX(substring(codigo FROM 4)::bigint), 0) + 1 AS n FROM tbl_clientes WHERE codigo ~ '^CLI[0-9]{1,12}$'`,
  );
  return `CLI${String(rows[0].n).padStart(5, '0')}`;
}

const COLUMNAS = [
  ['nombre', 'nombre'],
  ['rtn', 'rtn'],
  ['identidad', 'identidad'],
  ['telefono', 'telefono'],
  ['correo', 'correo'],
  ['direccion', 'direccion'],
  ['permiteCredito', 'permite_credito'],
  ['limiteCredito', 'limite_credito'],
  ['diasCredito', 'dias_credito'],
  ['esExonerado', 'es_exonerado'],
  ['observacion', 'observacion'],
  ['activo', 'activo'],
];
const valores = (v) => COLUMNAS.map(([k]) => (v[k] === '' ? null : v[k]));

export async function crearCliente(cliente, codigo, v, idActor) {
  const { rows } = await cliente.query(
    `INSERT INTO tbl_clientes (codigo, ${COLUMNAS.map(([, c]) => c).join(', ')}, creado_por)
     VALUES ($1, ${COLUMNAS.map((_, i) => `$${i + 2}`).join(', ')}, $${COLUMNAS.length + 2})
     RETURNING id`,
    [codigo, ...valores(v), idActor],
  );
  return rows[0].id;
}

export async function guardarCliente(cliente, id, v, idActor) {
  await cliente.query(
    `UPDATE tbl_clientes
        SET ${COLUMNAS.map(([, c], i) => `${c} = $${i + 2}`).join(', ')}, actualizado_por = $${COLUMNAS.length + 2}
      WHERE id = $1`,
    [id, ...valores(v), idActor],
  );
}

export async function registrarBitacora(cliente, { idActor, idSucursal, accion, idRegistro, antes, despues, ip }) {
  await cliente.query(
    `INSERT INTO tbl_bitacora (id_usuario, id_sucursal, accion, tabla, id_registro, datos_antes, datos_despues, ip)
     VALUES ($1, $2, $3, 'tbl_clientes', $4, $5, $6, $7)`,
    [idActor, idSucursal, accion, idRegistro, antes ?? null, despues ?? null, ip],
  );
}
