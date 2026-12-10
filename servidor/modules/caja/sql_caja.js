// Consultas de los turnos de caja: apertura, movimientos de efectivo, resumen y cierre.
// La base calcula el efectivo esperado (fn_cajas_turno_efectivo) y la diferencia al cerrar
// (fn_cajas_turnos_estado). Las ventas exigen un turno abierto (tbl_ventas.id_caja_turno).

export const FOLIO = (col) => `'T-' || lpad(${col}::text, 6, '0')`;

const SELECT_TURNO = `
  SELECT t.id, ${FOLIO('t.id')} AS folio, t.id_caja AS "idCaja", c.nombre AS caja, c.punto_emision AS "puntoEmision",
         c.id_sucursal AS "idSucursal", s.nombre AS sucursal,
         t.id_usuario AS "idUsuario", u.nombre AS usuario, t.fecha_apertura AS "fechaApertura",
         t.monto_inicial::float8 AS "montoInicial", t.fecha_cierre AS "fechaCierre",
         t.monto_esperado::float8 AS "montoEsperado", t.monto_contado::float8 AS "montoContado", t.diferencia::float8 AS diferencia,
         t.estado, COALESCE(t.observacion, '') AS observacion, cp.nombre AS "cerradoPor",
         (SELECT COUNT(*)::int FROM tbl_ventas v WHERE v.id_caja_turno = t.id AND v.estado IN ('pagada', 'pendiente')) AS ventas,
         (SELECT COALESCE(SUM(round(v.total * v.tasa_cambio, 2)), 0)::float8 FROM tbl_ventas v
           WHERE v.id_caja_turno = t.id AND v.estado IN ('pagada', 'pendiente')) AS "totalVentas"
    FROM tbl_cajas_turnos t
    JOIN tbl_cajas c ON c.id = t.id_caja
    JOIN tbl_sucursales s ON s.id = c.id_sucursal
    JOIN tbl_usuarios u ON u.id = t.id_usuario
    LEFT JOIN tbl_usuarios cp ON cp.id = t.cerrado_por`;

export async function obtenerTurno(cliente, id) {
  const { rows } = await cliente.query(`${SELECT_TURNO} WHERE t.id = $1`, [id]);
  return rows[0] ?? null;
}

export async function bloquearTurno(cliente, id) {
  await cliente.query('SELECT 1 FROM tbl_cajas_turnos WHERE id = $1 FOR UPDATE', [id]);
  return obtenerTurno(cliente, id);
}

// El turno abierto del usuario (en cualquier sucursal).
export async function turnoAbiertoDeUsuario(cliente, idUsuario) {
  const { rows } = await cliente.query(`${SELECT_TURNO} WHERE t.id_usuario = $1 AND t.estado = 'abierto'`, [idUsuario]);
  return rows[0] ?? null;
}

// filtros: { idSucursal, estado: ''|'abierto'|'cerrado', idUsuario (solo los suyos), desde, hasta }
export async function listarTurnos(cliente, { idSucursal, estado, idUsuario, desde, hasta, limite, desplazamiento }) {
  const valores = [idSucursal];
  const condiciones = ['c.id_sucursal = $1'];
  const agregar = (sql, valor) => {
    valores.push(valor);
    condiciones.push(sql.replace('?', `$${valores.length}`));
  };
  if (estado) agregar('t.estado = ?', estado);
  if (idUsuario) agregar('t.id_usuario = ?', idUsuario);
  if (desde) agregar(`t.fecha_apertura >= ?::date`, desde);
  if (hasta) agregar(`t.fecha_apertura < ?::date + 1`, hasta);
  valores.push(limite, desplazamiento);
  const { rows } = await cliente.query(
    `SELECT *, COUNT(*) OVER ()::int AS total_filas FROM (${SELECT_TURNO} WHERE ${condiciones.join(' AND ')}) x
      ORDER BY (x.estado = 'abierto') DESC, x."fechaApertura" DESC, x.id DESC
      LIMIT $${valores.length - 1} OFFSET $${valores.length}`,
    valores,
  );
  return { turnos: rows.map(({ total_filas: _t, ...f }) => f), total: rows[0]?.total_filas ?? 0 };
}

// Cajas activas de la sucursal con su turno abierto (si lo hay).
export async function cajasDeSucursal(cliente, idSucursal) {
  const { rows } = await cliente.query(
    `SELECT c.id, c.nombre, c.punto_emision AS "puntoEmision", t.id AS "idTurno", u.nombre AS "usuarioTurno", t.id_usuario AS "idUsuarioTurno",
            t.fecha_apertura AS "aperturaTurno"
       FROM tbl_cajas c
       LEFT JOIN tbl_cajas_turnos t ON t.id_caja = c.id AND t.estado = 'abierto'
       LEFT JOIN tbl_usuarios u ON u.id = t.id_usuario
      WHERE c.id_sucursal = $1 AND c.activo
      ORDER BY c.punto_emision`,
    [idSucursal],
  );
  return rows;
}

export async function caja(cliente, id) {
  const { rows } = await cliente.query(`SELECT id, id_sucursal AS "idSucursal", nombre, activo FROM tbl_cajas WHERE id = $1 FOR UPDATE`, [id]);
  return rows[0] ?? null;
}

export async function abrirTurno(cliente, { idCaja, idUsuario, montoInicial, observacion }) {
  const { rows } = await cliente.query(
    `INSERT INTO tbl_cajas_turnos (id_caja, id_usuario, monto_inicial, observacion) VALUES ($1, $2, $3, NULLIF($4, '')) RETURNING id`,
    [idCaja, idUsuario, montoInicial, observacion],
  );
  return rows[0].id;
}

// Efectivo esperado y sus componentes (en lempiras).
export async function efectivo(cliente, idTurno) {
  const { rows } = await cliente.query(
    `SELECT monto_inicial::float8 AS "montoInicial", ventas_efectivo::float8 AS "ventasEfectivo", abonos_efectivo::float8 AS "abonosEfectivo",
            entradas::float8 AS entradas, salidas::float8 AS salidas, devoluciones::float8 AS devoluciones,
            pagos_proveedores::float8 AS "pagosProveedores", monto_esperado::float8 AS "montoEsperado"
       FROM fn_cajas_turno_efectivo($1)`,
    [idTurno],
  );
  return rows[0];
}

// Lo cobrado en el turno por forma de pago (ventas y abonos), en lempiras.
export async function cobrosPorForma(cliente, idTurno) {
  const { rows } = await cliente.query(
    `SELECT f.nombre AS "formaPago", f.es_efectivo AS "esEfectivo", f.es_credito AS "esCredito", SUM(x.monto)::float8 AS monto, SUM(x.n)::int AS cantidad
       FROM (
         SELECT p.id_forma_pago, round(p.monto_aplicado * v.tasa_cambio, 2) AS monto, 1 AS n
           FROM tbl_ventas_pagos p JOIN tbl_ventas v ON v.id = p.id_venta
          WHERE v.id_caja_turno = $1 AND v.estado IN ('pagada', 'pendiente')
         UNION ALL
         SELECT a.id_forma_pago, round(a.monto * a.tasa_cambio, 2), 1
           FROM tbl_clientes_abonos a WHERE a.id_caja_turno = $1 AND NOT a.anulado
       ) x JOIN tbl_formas_pago f ON f.id = x.id_forma_pago
      GROUP BY f.id, f.nombre, f.es_efectivo, f.es_credito
      ORDER BY f.id`,
    [idTurno],
  );
  return rows;
}

export async function movimientos(cliente, idTurno) {
  const { rows } = await cliente.query(
    `SELECT m.id, m.fecha, m.tipo, m.concepto, m.monto::float8 AS monto, u.nombre AS usuario, 'movimiento' AS origen
       FROM tbl_cajas_movimientos m JOIN tbl_usuarios u ON u.id = m.id_usuario
      WHERE m.id_caja_turno = $1
     UNION ALL
     SELECT p.id, p.fecha, 'salida', 'Pago a ' || pr.nombre || ' · compra CO-' || lpad(p.id_compra::text, 6, '0')
              || CASE WHEN p.anulado THEN ' (anulado)' ELSE '' END,
            round(p.monto * p.tasa_cambio, 2)::float8, u.nombre, CASE WHEN p.anulado THEN 'pagoAnulado' ELSE 'pago' END
       FROM tbl_proveedores_pagos p
       JOIN tbl_proveedores pr ON pr.id = p.id_proveedor
       JOIN tbl_formas_pago f ON f.id = p.id_forma_pago AND f.es_efectivo
       JOIN tbl_usuarios u ON u.id = p.id_usuario
      WHERE p.id_caja_turno = $1
      ORDER BY fecha, id`,
    [idTurno],
  );
  return rows;
}

export async function registrarMovimiento(cliente, { idTurno, tipo, concepto, monto, idUsuario }) {
  const { rows } = await cliente.query(
    `INSERT INTO tbl_cajas_movimientos (id_caja_turno, tipo, concepto, monto, id_usuario) VALUES ($1, $2, $3, $4, $5) RETURNING id`,
    [idTurno, tipo, concepto, monto, idUsuario],
  );
  return rows[0].id;
}

export async function ventasEnProceso(cliente, idTurno) {
  const { rows } = await cliente.query(`SELECT COUNT(*)::int AS n FROM tbl_ventas WHERE id_caja_turno = $1 AND estado = 'en_proceso'`, [idTurno]);
  return rows[0].n;
}

export async function cerrarTurno(cliente, id, { montoContado, observacion, idUsuario }) {
  await cliente.query(
    `UPDATE tbl_cajas_turnos SET estado = 'cerrado', monto_contado = $2, cerrado_por = $3,
            observacion = CASE WHEN $4 = '' THEN observacion ELSE concat_ws(' · ', observacion, $4) END
      WHERE id = $1`,
    [id, montoContado, idUsuario, observacion],
  );
}
