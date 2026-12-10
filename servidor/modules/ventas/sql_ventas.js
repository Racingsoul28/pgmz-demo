// Consultas de ventas. La venta se arma en la pantalla y se confirma de una vez: se inserta en
// proceso con su detalle y pagos y se pasa a 'pagada' (la base calcula totales, crédito, folio
// del documento y la salida de inventario FEFO en fn_ventas_estado).

const SELECT_VENTA = `
  SELECT v.id, v.id_sucursal AS "idSucursal", s.nombre AS sucursal, v.id_caja_turno AS "idTurno",
         'T-' || lpad(v.id_caja_turno::text, 6, '0') AS turno, cj.nombre AS caja,
         v.id_documento_tipo AS "idDocumentoTipo", dt.codigo AS "documentoCodigo", dt.nombre AS documento, dt.es_fiscal AS "esFiscal",
         COALESCE(v.numero_documento, 'V-' || lpad(v.id::text, 6, '0')) AS "numeroDocumento", v.correlativo, v.fecha,
         v.id_cliente AS "idCliente", cl.codigo AS "codigoCliente", COALESCE(v.nombre_cliente, cl.nombre) AS cliente, COALESCE(v.rtn_cliente, '') AS "rtnCliente",
         v.id_usuario AS "idUsuario", u.nombre AS usuario, v.condicion, to_char(v.fecha_vencimiento, 'YYYY-MM-DD') AS "fechaVencimiento",
         m.codigo AS moneda, v.tasa_cambio::float8 AS "tasaCambio", v.es_exonerada AS "esExonerada",
         COALESCE(v.orden_compra_exenta, '') AS "ordenCompraExenta", COALESCE(v.constancia_exonerado, '') AS "constanciaExonerado", COALESCE(v.registro_sag, '') AS "registroSag",
         v.importe_exento::float8 AS "importeExento", v.importe_exonerado::float8 AS "importeExonerado",
         v.importe_gravado_15::float8 AS "importeGravado15", v.importe_gravado_18::float8 AS "importeGravado18",
         v.isv_15::float8 AS isv15, v.isv_18::float8 AS isv18, v.descuento::float8 AS descuento, v.total::float8 AS total, v.saldo::float8 AS saldo,
         v.estado, an.nombre AS "anuladaPor", v.anulada_en AS "anuladaEn", COALESCE(v.motivo_anulacion, '') AS "motivoAnulacion",
         CASE WHEN v.estado = 'pendiente' AND v.fecha_vencimiento IS NOT NULL THEN v.fecha_vencimiento - CURRENT_DATE END AS "diasParaVencer",
         (dt.es_fiscal AND v.estado IN ('pagada', 'pendiente')
          AND CURRENT_DATE - v.fecha::date > fn_parametro_num('facturacion_dias_anular', 0)) AS "fueraDePlazoAnular",
         n.cai, n.rango_inicial AS "rangoInicial", n.rango_final AS "rangoFinal", to_char(n.fecha_limite_emision, 'YYYY-MM-DD') AS "fechaLimiteEmision",
         s.codigo_establecimiento AS establecimiento, cj.punto_emision AS "puntoEmision", dt.codigo_sar AS "codigoSar",
         COALESCE(s.direccion, '') AS "direccionSucursal", COALESCE(s.municipio, '') AS municipio, COALESCE(s.departamento, '') AS departamento,
         COALESCE(s.telefono, '') AS "telefonoSucursal",
         (SELECT COUNT(*)::int FROM tbl_ventas_det d WHERE d.id_venta = v.id) AS lineas
    FROM tbl_ventas v
    JOIN tbl_sucursales s ON s.id = v.id_sucursal
    JOIN tbl_cajas_turnos t ON t.id = v.id_caja_turno
    JOIN tbl_cajas cj ON cj.id = t.id_caja
    JOIN tbl_documentos_tipos dt ON dt.id = v.id_documento_tipo
    JOIN tbl_clientes cl ON cl.id = v.id_cliente
    JOIN tbl_usuarios u ON u.id = v.id_usuario
    JOIN tbl_monedas m ON m.id = v.id_moneda
    LEFT JOIN tbl_usuarios an ON an.id = v.anulada_por
    LEFT JOIN tbl_documentos_numeracion n ON n.id = v.id_documento_numeracion`;

export async function obtenerVenta(cliente, id) {
  const { rows } = await cliente.query(`${SELECT_VENTA} WHERE v.id = $1`, [id]);
  return rows[0] ?? null;
}

export async function bloquearVenta(cliente, id) {
  await cliente.query('SELECT 1 FROM tbl_ventas WHERE id = $1 FOR UPDATE', [id]);
  return obtenerVenta(cliente, id);
}

export async function lineasDeVenta(cliente, id) {
  const { rows } = await cliente.query(
    `SELECT d.id, d.id_producto AS "idProducto", p.codigo, p.nombre, COALESCE(p.presentacion, '') AS presentacion, un.codigo AS unidad,
            d.cantidad::float8 AS cantidad, d.precio_unitario::float8 AS "precioUnitario", d.descuento::float8 AS descuento,
            d.porcentaje_impuesto::float8 AS "porcentajeImpuesto", d.impuesto::float8 AS impuesto, d.total::float8 AS total,
            d.costo_unitario::float8 AS "costoUnitario", un.permite_decimales AS "permiteDecimales",
            COALESCE((SELECT SUM(dd.cantidad) FROM tbl_ventas_devoluciones_det dd
                        JOIN tbl_ventas_devoluciones dv ON dv.id = dd.id_venta_devolucion
                       WHERE dd.id_venta_det = d.id AND dv.estado = 'aplicada'), 0)::float8 AS devuelto
       FROM tbl_ventas_det d JOIN tbl_productos p ON p.id = d.id_producto JOIN tbl_productos_unidades un ON un.id = p.id_unidad
      WHERE d.id_venta = $1 ORDER BY d.id`,
    [id],
  );
  return rows;
}

export async function pagosDeVenta(cliente, id) {
  const { rows } = await cliente.query(
    `SELECT p.id, f.nombre AS "formaPago", f.es_efectivo AS "esEfectivo", f.es_credito AS "esCredito",
            p.monto_recibido::float8 AS "montoRecibido", p.monto_aplicado::float8 AS "montoAplicado", p.cambio::float8 AS cambio,
            COALESCE(p.referencia, '') AS referencia
       FROM tbl_ventas_pagos p JOIN tbl_formas_pago f ON f.id = p.id_forma_pago
      WHERE p.id_venta = $1 ORDER BY p.id`,
    [id],
  );
  return rows;
}

export async function abonosDeVenta(cliente, id) {
  const { rows } = await cliente.query(
    `SELECT a.id, a.fecha, f.nombre AS "formaPago", a.monto::float8 AS monto, COALESCE(a.referencia, '') AS referencia, u.nombre AS usuario,
            CASE WHEN a.id_caja_turno IS NOT NULL THEN 'T-' || lpad(a.id_caja_turno::text, 6, '0') END AS turno,
            a.anulado, an.nombre AS "anuladoPor", a.anulado_en AS "anuladoEn", COALESCE(a.motivo_anulacion, '') AS "motivoAnulacion"
       FROM tbl_clientes_abonos a JOIN tbl_formas_pago f ON f.id = a.id_forma_pago JOIN tbl_usuarios u ON u.id = a.id_usuario
       LEFT JOIN tbl_usuarios an ON an.id = a.anulado_por
      WHERE a.id_venta = $1 ORDER BY a.fecha, a.id`,
    [id],
  );
  return rows;
}

// filtros: { idSucursal, desde, hasta, estado: ''|'pagada'|'pendiente'|'anulada', idDocumentoTipo, idCliente, idTurno, buscar }
export async function listarVentas(cliente, f) {
  const valores = [f.idSucursal];
  const condiciones = [`v.id_sucursal = $1`, `v.estado <> 'en_proceso'`];
  const agregar = (sql, valor) => {
    valores.push(valor);
    condiciones.push(sql.replaceAll('?', `$${valores.length}`));
  };
  if (f.desde) agregar(`v.fecha >= ?::date`, f.desde);
  if (f.hasta) agregar(`v.fecha < ?::date + 1`, f.hasta);
  if (f.estado) agregar(`v.estado = ?`, f.estado);
  if (f.idDocumentoTipo) agregar(`v.id_documento_tipo = ?`, f.idDocumentoTipo);
  if (f.idCliente) agregar(`v.id_cliente = ?`, f.idCliente);
  if (f.idTurno) agregar(`v.id_caja_turno = ?`, f.idTurno);
  if (f.buscar) agregar(`(v.numero_documento ILIKE ? OR COALESCE(v.nombre_cliente, cl.nombre) ILIKE ? OR cl.nombre ILIKE ? OR cl.codigo ILIKE ? OR COALESCE(v.rtn_cliente, '') ILIKE ?)`, `%${f.buscar.replace(/[\\%_]/g, '\\$&')}%`);
  const donde = condiciones.join(' AND ');
  valores.push(f.limite, f.desplazamiento);
  const [lista, resumen] = await Promise.all([
    cliente.query(
      `SELECT *, COUNT(*) OVER ()::int AS total_filas FROM (${SELECT_VENTA} WHERE ${donde}) x
        ORDER BY x.fecha DESC, x.id DESC LIMIT $${valores.length - 1} OFFSET $${valores.length}`,
      valores,
    ),
    cliente.query(
      `SELECT COUNT(*) FILTER (WHERE v.estado <> 'anulada')::int AS ventas,
              COALESCE(SUM(v.total * v.tasa_cambio) FILTER (WHERE v.estado <> 'anulada'), 0)::float8 AS total,
              COALESCE(SUM(v.saldo * v.tasa_cambio) FILTER (WHERE v.estado = 'pendiente'), 0)::float8 AS "alCredito",
              COUNT(*) FILTER (WHERE v.estado = 'anulada')::int AS anuladas
         FROM tbl_ventas v JOIN tbl_clientes cl ON cl.id = v.id_cliente WHERE ${donde}`,
      valores.slice(0, -2),
    ),
  ]);
  return { ventas: lista.rows.map(({ total_filas: _t, ...x }) => x), total: lista.rows[0]?.total_filas ?? 0, resumen: resumen.rows[0] };
}

// ---- Confirmación ------------------------------------------------------------------

export async function crearVenta(cliente, v) {
  const { rows } = await cliente.query(
    `INSERT INTO tbl_ventas (id_sucursal, id_caja_turno, id_documento_tipo, id_cliente, nombre_cliente, rtn_cliente, id_usuario,
                             id_moneda, tasa_cambio, es_exonerada, orden_compra_exenta, constancia_exonerado, registro_sag)
     VALUES ($1, $2, $3, $4, NULLIF($5, ''), NULLIF($6, ''), $7, $8, 1, $9, NULLIF($10, ''), NULLIF($11, ''), NULLIF($12, ''))
     RETURNING id`,
    [v.idSucursal, v.idTurno, v.idDocumentoTipo, v.idCliente, v.nombreCliente, v.rtnCliente, v.idUsuario, v.idMoneda, v.esExonerada, v.ordenCompraExenta, v.constanciaExonerado, v.registroSag],
  );
  return rows[0].id;
}

// precio_unitario NULL: el trigger toma el precio vigente de la sucursal.
export async function agregarLinea(cliente, idVenta, { idProducto, cantidad, descuento }) {
  await cliente.query(`INSERT INTO tbl_ventas_det (id_venta, id_producto, cantidad, precio_unitario, descuento) VALUES ($1, $2, $3, NULL, $4)`, [idVenta, idProducto, cantidad, descuento]);
}

export async function totalDetalle(cliente, idVenta) {
  const { rows } = await cliente.query(`SELECT COALESCE(SUM(total), 0)::float8 AS total FROM tbl_ventas_det WHERE id_venta = $1`, [idVenta]);
  return rows[0].total;
}

export async function agregarPago(cliente, idVenta, p) {
  await cliente.query(
    `INSERT INTO tbl_ventas_pagos (id_venta, id_forma_pago, id_moneda, tasa_cambio, monto_recibido, monto_aplicado, referencia)
     VALUES ($1, $2, $3, 1, $4, $5, NULLIF($6, ''))`,
    [idVenta, p.idFormaPago, p.idMoneda, p.montoRecibido, p.montoAplicado, p.referencia],
  );
}

export async function confirmarVenta(cliente, idVenta) {
  await cliente.query(`UPDATE tbl_ventas SET estado = 'pagada' WHERE id = $1`, [idVenta]);
}

export async function anularVenta(cliente, id, idUsuario, motivo) {
  await cliente.query(`UPDATE tbl_ventas SET estado = 'anulada', anulada_por = $2, motivo_anulacion = $3 WHERE id = $1`, [id, idUsuario, motivo]);
}

// ---- Datos para el punto de venta ----------------------------------------------------

// Tipos de documento que puede emitir la caja: factura (si tiene un rango del SAR vigente y están
// la razón social y el RTN del negocio) y ticket. faltaEmisor: la factura no se ofrece por eso.
export async function documentosDeCaja(cliente, idCaja) {
  const { rows } = await cliente.query(
    `SELECT x.*, (x."numeracionVigente" AND NOT x."faltaEmisor") AS disponible
       FROM (SELECT dt.id, dt.codigo, dt.nombre, dt.es_fiscal AS "esFiscal",
                    n.id AS "idNumeracion", n.cai, (n.rango_final - n.numero_actual)::int AS restantes,
                    to_char(n.fecha_limite_emision, 'YYYY-MM-DD') AS "fechaLimiteEmision",
                    (n.id IS NOT NULL AND (n.fecha_limite_emision IS NULL OR n.fecha_limite_emision >= CURRENT_DATE)
                     AND n.numero_actual < n.rango_final) AS "numeracionVigente",
                    (dt.es_fiscal AND (COALESCE(trim(fn_parametro('negocio_razon_social')), '') = ''
                                       OR COALESCE(fn_parametro('negocio_rtn'), '') !~ '^[0-9]{14}$')) AS "faltaEmisor"
               FROM tbl_documentos_tipos dt
               LEFT JOIN tbl_documentos_numeracion n ON n.id_documento_tipo = dt.id AND n.id_caja = $1 AND n.activo
              WHERE dt.codigo IN ('FACTURA', 'TICKET')) x
      ORDER BY x."esFiscal" DESC, x.id`,
    [idCaja],
  );
  return rows;
}

export async function formasPago(cliente) {
  const { rows } = await cliente.query(
    `SELECT id, nombre, es_efectivo AS "esEfectivo", es_credito AS "esCredito", requiere_referencia AS "requiereReferencia" FROM tbl_formas_pago WHERE activo ORDER BY id`,
  );
  return rows;
}

export async function formaPago(cliente, id) {
  const { rows } = await cliente.query(
    `SELECT id, nombre, activo, es_efectivo AS "esEfectivo", es_credito AS "esCredito", requiere_referencia AS "requiereReferencia" FROM tbl_formas_pago WHERE id = $1`,
    [id],
  );
  return rows[0] ?? null;
}

export async function parametros(cliente) {
  const { rows } = await cliente.query(
    `SELECT clave, valor FROM tbl_parametros WHERE clave IN ('ventas_precio_incluye_isv', 'ventas_permitir_sin_existencia', 'ventas_mensaje_factura',
            'negocio_nombre', 'negocio_razon_social', 'negocio_rtn', 'negocio_telefono', 'negocio_correo')`,
  );
  const p = Object.fromEntries(rows.map((f) => [f.clave, f.valor ?? '']));
  const bool = (v) => ['true', '1', 'si', 'sí'].includes(String(v).toLowerCase());
  return {
    precioIncluyeIsv: bool(p.ventas_precio_incluye_isv),
    permitirSinExistencia: bool(p.ventas_permitir_sin_existencia),
    mensajeFactura: p.ventas_mensaje_factura,
    negocio: { nombre: p.negocio_nombre, razonSocial: p.negocio_razon_social, rtn: p.negocio_rtn, telefono: p.negocio_telefono, correo: p.negocio_correo },
  };
}

export async function monedaPrincipal(cliente) {
  const { rows } = await cliente.query(`SELECT id FROM tbl_monedas WHERE es_principal LIMIT 1`);
  return rows[0].id;
}

export async function documentoTipo(cliente, id) {
  const { rows } = await cliente.query(`SELECT id, codigo, nombre, es_fiscal AS "esFiscal" FROM tbl_documentos_tipos WHERE id = $1`, [id]);
  return rows[0] ?? null;
}

// ---- Clientes -----------------------------------------------------------------------

const SELECT_CLIENTE = `
  SELECT c.id, c.codigo, c.nombre, COALESCE(c.rtn, '') AS rtn, c.permite_credito AS "permiteCredito",
         c.limite_credito::float8 AS "limiteCredito", c.dias_credito AS "diasCredito", c.es_exonerado AS "esExonerado", c.activo,
         COALESCE((SELECT SUM(v.saldo * v.tasa_cambio) FROM tbl_ventas v WHERE v.id_cliente = c.id AND v.estado = 'pendiente'), 0)::float8 AS deuda,
         COALESCE((SELECT COUNT(*) FROM tbl_ventas v WHERE v.id_cliente = c.id AND v.estado = 'pendiente' AND v.fecha_vencimiento < CURRENT_DATE), 0)::int AS vencidas
    FROM tbl_clientes c`;

export async function buscarClientes(cliente, termino, { conDeuda = false } = {}) {
  const t = `%${termino.replace(/[\\%_]/g, '\\$&')}%`;
  const { rows } = await cliente.query(
    `SELECT * FROM (${SELECT_CLIENTE} WHERE c.activo AND (c.nombre ILIKE $1 OR c.codigo ILIKE $1 OR c.rtn ILIKE $1 OR c.identidad ILIKE $1)) x
      ${conDeuda ? 'WHERE x.deuda > 0' : ''}
      ORDER BY x.codigo = 'CF' DESC, lower(x.nombre) LIMIT 15`,
    [t],
  );
  return rows;
}

export async function obtenerCliente(cliente, id) {
  const { rows } = await cliente.query(`${SELECT_CLIENTE} WHERE c.id = $1`, [id]);
  return rows[0] ?? null;
}

export async function consumidorFinal(cliente) {
  const { rows } = await cliente.query(`${SELECT_CLIENTE} WHERE c.codigo = 'CF'`);
  return rows[0] ?? null;
}

// Ventas con saldo de un cliente (para cobrar abonos).
export async function ventasPendientes(cliente, idCliente) {
  const { rows } = await cliente.query(
    `${SELECT_VENTA} WHERE v.id_cliente = $1 AND v.estado = 'pendiente' ORDER BY v.fecha_vencimiento NULLS LAST, v.fecha`,
    [idCliente],
  );
  return rows;
}

// ---- Abonos -------------------------------------------------------------------------

export async function registrarAbono(cliente, a) {
  const { rows } = await cliente.query(
    `INSERT INTO tbl_clientes_abonos (id_cliente, id_venta, id_forma_pago, id_moneda, tasa_cambio, monto, referencia, id_caja_turno, id_usuario)
     VALUES ($1, $2, $3, $4, 1, $5, NULLIF($6, ''), $7, $8) RETURNING id`,
    [a.idCliente, a.idVenta, a.idFormaPago, a.idMoneda, a.monto, a.referencia, a.idTurno, a.idUsuario],
  );
  return rows[0].id;
}

export async function obtenerAbono(cliente, id) {
  const { rows } = await cliente.query(
    `SELECT a.id, a.id_venta AS "idVenta", a.anulado, a.monto::float8 AS monto, v.id_sucursal AS "idSucursal", a.id_caja_turno AS "idTurno",
            t.estado AS "estadoTurno"
       FROM tbl_clientes_abonos a JOIN tbl_ventas v ON v.id = a.id_venta LEFT JOIN tbl_cajas_turnos t ON t.id = a.id_caja_turno
      WHERE a.id = $1 FOR UPDATE OF a`,
    [id],
  );
  return rows[0] ?? null;
}

export async function anularAbono(cliente, id, idUsuario, motivo) {
  await cliente.query(`UPDATE tbl_clientes_abonos SET anulado = TRUE, anulado_por = $2, anulado_en = NOW(), motivo_anulacion = $3 WHERE id = $1`, [id, idUsuario, motivo]);
}

// ---- Devoluciones -------------------------------------------------------------------
// Flujo de la base: borrador + detalle (el trigger calcula el total de cada línea con el precio
// de la venta) → 'aplicada' (regresa la mercadería a sus lotes si regresa_inventario; si es
// abono al crédito baja el saldo; si es en efectivo sale del turno).

// Una devolución de una factura es también NOTA DE CRÉDITO (sql_16): numeroDocumento, CAI, rango
// y desglose fiscal; la de un ticket solo tiene el folio interno DV-000000 (numeroDocumento null).
export async function devolucionesDeVenta(cliente, idVenta) {
  const { rows } = await cliente.query(
    `SELECT dv.id, 'DV-' || lpad(dv.id::text, 6, '0') AS folio, dv.fecha, COALESCE(dv.motivo, '') AS motivo, dv.regresa_inventario AS "regresaInventario",
            dv.forma_reembolso AS "formaReembolso", dv.total::float8 AS total, dv.estado, u.nombre AS usuario,
            CASE WHEN dv.id_caja_turno IS NOT NULL THEN 'T-' || lpad(dv.id_caja_turno::text, 6, '0') END AS turno,
            dv.numero_documento AS "numeroDocumento", n.cai, n.rango_inicial AS "rangoInicial", n.rango_final AS "rangoFinal",
            to_char(n.fecha_limite_emision, 'YYYY-MM-DD') AS "fechaLimiteEmision", s.codigo_establecimiento AS establecimiento,
            cj.punto_emision AS "puntoEmision", dt.codigo_sar AS "codigoSar", cj.nombre AS caja,
            dv.importe_exento::float8 AS "importeExento", dv.importe_exonerado::float8 AS "importeExonerado",
            dv.importe_gravado_15::float8 AS "importeGravado15", dv.importe_gravado_18::float8 AS "importeGravado18",
            dv.isv_15::float8 AS isv15, dv.isv_18::float8 AS isv18,
            COALESCE((SELECT json_agg(json_build_object('idVentaDet', dd.id_venta_det, 'nombre', p.nombre, 'presentacion', COALESCE(p.presentacion, ''),
                                                        'unidad', un.codigo, 'cantidad', dd.cantidad::float8, 'total', dd.total::float8,
                                                        'exento', vd.porcentaje_impuesto = 0) ORDER BY dd.id)
                        FROM tbl_ventas_devoluciones_det dd
                        JOIN tbl_ventas_det vd ON vd.id = dd.id_venta_det
                        JOIN tbl_productos p ON p.id = vd.id_producto
                        JOIN tbl_productos_unidades un ON un.id = p.id_unidad
                       WHERE dd.id_venta_devolucion = dv.id), '[]') AS lineas
       FROM tbl_ventas_devoluciones dv
       JOIN tbl_usuarios u ON u.id = dv.id_usuario
       JOIN tbl_sucursales s ON s.id = dv.id_sucursal
       LEFT JOIN tbl_documentos_numeracion n ON n.id = dv.id_documento_numeracion
       LEFT JOIN tbl_documentos_tipos dt ON dt.id = n.id_documento_tipo
       LEFT JOIN tbl_cajas cj ON cj.id = n.id_caja
      WHERE dv.id_venta = $1 AND dv.estado = 'aplicada'
      ORDER BY dv.fecha, dv.id`,
    [idVenta],
  );
  return rows;
}

export async function crearDevolucion(cliente, d) {
  const { rows } = await cliente.query(
    `INSERT INTO tbl_ventas_devoluciones (id_venta, id_sucursal, motivo, regresa_inventario, forma_reembolso, id_usuario, id_caja_turno)
     VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
    [d.idVenta, d.idSucursal, d.motivo, d.regresaInventario, d.formaReembolso, d.idUsuario, d.idTurno],
  );
  return rows[0].id;
}

export async function agregarLineaDevolucion(cliente, idDevolucion, idVentaDet, cantidad) {
  await cliente.query(`INSERT INTO tbl_ventas_devoluciones_det (id_venta_devolucion, id_venta_det, cantidad) VALUES ($1, $2, $3)`, [idDevolucion, idVentaDet, cantidad]);
}

// Aplica la devolución y devuelve su total (lo calcula el trigger).
export async function aplicarDevolucion(cliente, id) {
  const { rows } = await cliente.query(`UPDATE tbl_ventas_devoluciones SET estado = 'aplicada' WHERE id = $1 RETURNING total::float8 AS total`, [id]);
  return rows[0].total;
}

// Total que tendría la devolución (mismo cálculo que el trigger, antes de aplicarla).
export async function totalDevolucion(cliente, id) {
  const { rows } = await cliente.query(`SELECT COALESCE(SUM(total), 0)::float8 AS total FROM tbl_ventas_devoluciones_det WHERE id_venta_devolucion = $1`, [id]);
  return rows[0].total;
}
