// Consultas del aplicativo Productos: productos, códigos de barras, precios y existencias.

// Texto en minúsculas y sin tildes, para buscar sin distinguirlas (el término se normaliza igual en JS).
const sinTildes = (expr) => `translate(lower(${expr}), 'áéíóúüàèìòùñ', 'aeiouuaeioun')`;

// Datos de un producto para la lista y el detalle. $1 = sucursal de la que se muestran precio y existencia.
const SELECT_PRODUCTO = `
  SELECT p.id, p.codigo, p.nombre, p.descripcion, p.presentacion, p.activo,
         p.id_categoria, c.nombre AS categoria, c.id_categoria_padre, cp.nombre AS categoria_padre, c.activo AS categoria_activa,
         p.id_marca, m.nombre AS marca, m.activo AS marca_activa,
         p.id_unidad, un.codigo AS unidad_codigo, un.nombre AS unidad, un.permite_decimales, un.activo AS unidad_activa,
         p.id_impuesto, i.codigo AS impuesto_codigo, i.nombre AS impuesto, i.porcentaje::float8 AS porcentaje, i.activo AS impuesto_activo,
         p.controla_existencia, p.controla_caducidad, p.dias_alerta_caducidad, p.stock_minimo_base::float8 AS stock_minimo_base,
         p.creado_en, p.actualizado_en, ua.nombre AS actualizado_por,
         (SELECT x.codigo_barras FROM tbl_productos_codigos x WHERE x.id_producto = p.id
           ORDER BY x.es_principal DESC, x.id LIMIT 1) AS codigo_barras,
         (SELECT COUNT(*)::int FROM tbl_productos_codigos x WHERE x.id_producto = p.id) AS codigos,
         pr.precio::float8 AS precio,
         inv.existencia::float8 AS existencia, inv.stock_minimo::float8 AS stock_minimo
    FROM tbl_productos p
    JOIN tbl_productos_categorias c ON c.id = p.id_categoria
    LEFT JOIN tbl_productos_categorias cp ON cp.id = c.id_categoria_padre
    LEFT JOIN tbl_productos_marcas m ON m.id = p.id_marca
    JOIN tbl_productos_unidades un ON un.id = p.id_unidad
    JOIN tbl_impuestos i ON i.id = p.id_impuesto
    LEFT JOIN tbl_usuarios ua ON ua.id = p.actualizado_por
    LEFT JOIN tbl_productos_precios pr ON pr.id_producto = p.id AND pr.id_sucursal = $1 AND pr.vigente_hasta IS NULL
    LEFT JOIN tbl_inventario inv ON inv.id_producto = p.id AND inv.id_sucursal = $1`;

const aProducto = (f) => ({
  id: f.id,
  codigo: f.codigo,
  nombre: f.nombre,
  descripcion: f.descripcion ?? '',
  presentacion: f.presentacion ?? '',
  activo: f.activo,
  idCategoria: f.id_categoria,
  categoria: { id: f.id_categoria, nombre: f.categoria, padre: f.categoria_padre, activo: f.categoria_activa },
  idMarca: f.id_marca,
  marca: f.id_marca ? { id: f.id_marca, nombre: f.marca, activo: f.marca_activa } : null,
  idUnidad: f.id_unidad,
  unidad: { id: f.id_unidad, codigo: f.unidad_codigo, nombre: f.unidad, permiteDecimales: f.permite_decimales, activo: f.unidad_activa },
  idImpuesto: f.id_impuesto,
  impuesto: { id: f.id_impuesto, codigo: f.impuesto_codigo, nombre: f.impuesto, porcentaje: f.porcentaje, activo: f.impuesto_activo },
  controlaExistencia: f.controla_existencia,
  controlaCaducidad: f.controla_caducidad,
  diasAlertaCaducidad: f.dias_alerta_caducidad,
  stockMinimoBase: f.stock_minimo_base,
  creadoEn: f.creado_en,
  actualizadoEn: f.actualizado_en,
  actualizadoPor: f.actualizado_por,
  codigoBarras: f.codigo_barras,
  codigos: f.codigos,
  precio: f.precio, // vigente en la sucursal consultada (null = sin precio)
  existencia: f.existencia, // en la sucursal consultada (null = nunca ha tenido movimientos)
  stockMinimo: f.stock_minimo,
});

// Lista paginada con filtros. Devuelve { productos, total }.
//   buscar: palabras que deben aparecer todas (nombre, presentación, marca o código interno),
//           o un código de barras / código interno exacto (que aparece primero).
//   idCategoria: incluye sus subcategorías.   estado: 'activos' | 'inactivos' | 'todos'
export async function listarProductos(cliente, { idSucursal, buscar, idCategoria, idMarca, estado, limite, desplazamiento }) {
  const valores = [idSucursal];
  const condiciones = [];
  const agregar = (v) => {
    valores.push(v);
    return `$${valores.length}`;
  };
  let exacto = null; // con búsqueda: coincidencia exacta de código, que va primero

  if (buscar) {
    const termino = agregar(buscar);
    exacto = `(upper(p.codigo) = upper(${termino})
               OR EXISTS (SELECT 1 FROM tbl_productos_codigos x WHERE x.id_producto = p.id AND x.codigo_barras = ${termino}))`;
    const palabras = buscar
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 8);
    const texto = sinTildes(`p.nombre || ' ' || COALESCE(p.presentacion, '') || ' ' || COALESCE(m.nombre, '') || ' ' || p.codigo`);
    const todas = palabras.map((w) => `${texto} LIKE ${agregar(`%${w.replace(/[\\%_]/g, '\\$&')}%`)}`).join(' AND ');
    condiciones.push(`(${exacto}${todas ? ` OR (${todas})` : ''})`);
  }
  if (idCategoria) {
    const c = agregar(idCategoria);
    condiciones.push(`(p.id_categoria = ${c} OR c.id_categoria_padre = ${c})`);
  }
  if (idMarca) condiciones.push(`p.id_marca = ${agregar(idMarca)}`);
  if (estado === 'activos') condiciones.push('p.activo');
  if (estado === 'inactivos') condiciones.push('NOT p.activo');

  const donde = condiciones.length ? `WHERE ${condiciones.join(' AND ')}` : '';
  const { rows } = await cliente.query(
    `SELECT *, COUNT(*) OVER ()::int AS total_filas FROM (${SELECT_PRODUCTO} ${donde}
       ORDER BY ${exacto ? `${exacto} DESC, ` : ''}lower(p.nombre), lower(COALESCE(p.presentacion, '')), p.id
     ) t LIMIT ${agregar(limite)} OFFSET ${agregar(desplazamiento)}`,
    valores,
  );
  return { productos: rows.map(aProducto), total: rows[0]?.total_filas ?? 0 };
}

export async function totalProductos(cliente) {
  const { rows } = await cliente.query(
    `SELECT COUNT(*)::int AS total, COUNT(*) FILTER (WHERE activo)::int AS activos FROM tbl_productos`,
  );
  return rows[0];
}

export async function obtenerProducto(cliente, id, idSucursal) {
  const { rows } = await cliente.query(`${SELECT_PRODUCTO} WHERE p.id = $2`, [idSucursal, id]);
  return rows[0] ? aProducto(rows[0]) : null;
}

export async function codigosDeProducto(cliente, id) {
  const { rows } = await cliente.query(
    `SELECT x.id, x.codigo_barras AS "codigoBarras", x.factor::float8 AS factor, x.es_principal AS "esPrincipal"
       FROM tbl_productos_codigos x WHERE x.id_producto = $1
      ORDER BY x.es_principal DESC, x.id`,
    [id],
  );
  return rows;
}

// Precio vigente en cada sucursal activa (y en las inactivas que tengan uno).
export async function preciosDeProducto(cliente, id) {
  const { rows } = await cliente.query(
    `SELECT s.id AS "idSucursal", s.codigo, s.nombre AS sucursal, s.activo, s.es_principal AS "esPrincipal",
            pr.precio::float8 AS precio, pr.vigente_desde AS "vigenteDesde", u.nombre AS "registradoPor",
            inv.costo_promedio::float8 AS "costoPromedio"
       FROM tbl_sucursales s
       LEFT JOIN tbl_productos_precios pr ON pr.id_sucursal = s.id AND pr.id_producto = $1 AND pr.vigente_hasta IS NULL
       LEFT JOIN tbl_usuarios u ON u.id = pr.registrado_por
       LEFT JOIN tbl_inventario inv ON inv.id_sucursal = s.id AND inv.id_producto = $1
      WHERE s.activo OR pr.id IS NOT NULL
      ORDER BY s.es_principal DESC, s.nombre`,
    [id],
  );
  return rows;
}

// Últimos cambios de precio del producto (todas las sucursales).
export async function historialPrecios(cliente, id, limite = 30) {
  const { rows } = await cliente.query(
    `SELECT pr.id, pr.id_sucursal AS "idSucursal", s.nombre AS sucursal, pr.precio::float8 AS precio,
            pr.vigente_desde AS "vigenteDesde", pr.vigente_hasta AS "vigenteHasta", u.nombre AS "registradoPor"
       FROM tbl_productos_precios pr
       JOIN tbl_sucursales s ON s.id = pr.id_sucursal
       LEFT JOIN tbl_usuarios u ON u.id = pr.registrado_por
      WHERE pr.id_producto = $1
      ORDER BY pr.vigente_desde DESC, pr.id DESC
      LIMIT $2`,
    [id, limite],
  );
  return rows;
}

export async function existenciasDeProducto(cliente, id) {
  const { rows } = await cliente.query(
    `SELECT s.id AS "idSucursal", s.nombre AS sucursal, inv.existencia::float8 AS existencia,
            inv.stock_minimo::float8 AS "stockMinimo", inv.costo_promedio::float8 AS "costoPromedio",
            inv.ubicacion, inv.actualizado_en AS "actualizadoEn"
       FROM tbl_inventario inv JOIN tbl_sucursales s ON s.id = inv.id_sucursal
      WHERE inv.id_producto = $1
      ORDER BY s.es_principal DESC, s.nombre`,
    [id],
  );
  return rows;
}

export async function proveedoresDeProducto(cliente, id) {
  const { rows } = await cliente.query(
    `SELECT v.id, v.codigo, v.nombre, v.activo, pp.codigo_proveedor AS "codigoProveedor",
            pp.ultimo_costo::float8 AS "ultimoCosto", pp.ultima_compra AS "ultimaCompra", pp.es_preferido AS "esPreferido",
            pp.activo AS "enLista"
       FROM tbl_productos_proveedores pp JOIN tbl_proveedores v ON v.id = pp.id_proveedor
      WHERE pp.id_producto = $1
      ORDER BY pp.activo DESC, pp.es_preferido DESC, v.nombre`,
    [id],
  );
  return rows;
}

// Movimientos de kardex del producto: si tiene, ya no cambian su unidad ni su forma de controlar existencias.
export async function contarMovimientos(cliente, id) {
  const { rows } = await cliente.query(`SELECT COUNT(*)::int AS n FROM tbl_inventario_movimientos WHERE id_producto = $1`, [id]);
  return rows[0].n;
}

// Existencia distinta de cero en alguna sucursal: [{ sucursal, existencia }]
export async function existenciasPendientes(cliente, id) {
  const { rows } = await cliente.query(
    `SELECT s.nombre AS sucursal, inv.existencia::float8 AS existencia
       FROM tbl_inventario inv JOIN tbl_sucursales s ON s.id = inv.id_sucursal
      WHERE inv.id_producto = $1 AND inv.existencia <> 0
      ORDER BY s.nombre`,
    [id],
  );
  return rows;
}

export async function bloquearProducto(cliente, id) {
  const { rowCount } = await cliente.query(`SELECT 1 FROM tbl_productos WHERE id = $1 FOR UPDATE`, [id]);
  return rowCount > 0;
}

// Siguiente código interno: P00001, P00002… (el mayor P + número, más uno).
export async function siguienteCodigo(cliente) {
  const { rows } = await cliente.query(
    `SELECT COALESCE(MAX(substring(codigo FROM 2)::bigint), 0) + 1 AS n FROM tbl_productos WHERE codigo ~ '^P[0-9]{1,12}$'`,
  );
  return `P${String(rows[0].n).padStart(5, '0')}`;
}

// Estado de las opciones elegidas: { categoria, marca, unidad, impuesto } con { id, nombre, activo, padre? } o null.
export async function opcionesElegidas(cliente, { idCategoria, idMarca, idUnidad, idImpuesto }) {
  const { rows } = await cliente.query(
    `SELECT
       (SELECT jsonb_build_object('id', id, 'nombre', nombre, 'activo', activo, 'padre', id_categoria_padre)
          FROM tbl_productos_categorias WHERE id = $1) AS categoria,
       (SELECT jsonb_build_object('id', id, 'nombre', nombre, 'activo', activo) FROM tbl_productos_marcas WHERE id = $2) AS marca,
       (SELECT jsonb_build_object('id', id, 'nombre', nombre, 'activo', activo, 'permiteDecimales', permite_decimales)
          FROM tbl_productos_unidades WHERE id = $3) AS unidad,
       (SELECT jsonb_build_object('id', id, 'nombre', nombre, 'activo', activo) FROM tbl_impuestos WHERE id = $4) AS impuesto`,
    [idCategoria, idMarca, idUnidad, idImpuesto],
  );
  return rows[0];
}

// Producto que ya usa un código de barras: { idProducto, nombre } o null.
export async function duenoCodigoBarras(cliente, codigoBarras) {
  const { rows } = await cliente.query(
    `SELECT p.id AS "idProducto", p.nombre FROM tbl_productos_codigos x JOIN tbl_productos p ON p.id = x.id_producto
      WHERE x.codigo_barras = $1`,
    [codigoBarras],
  );
  return rows[0] ?? null;
}

const COLUMNAS = [
  ['nombre', 'nombre'],
  ['descripcion', 'descripcion'],
  ['presentacion', 'presentacion'],
  ['idCategoria', 'id_categoria'],
  ['idMarca', 'id_marca'],
  ['idUnidad', 'id_unidad'],
  ['idImpuesto', 'id_impuesto'],
  ['controlaExistencia', 'controla_existencia'],
  ['controlaCaducidad', 'controla_caducidad'],
  ['diasAlertaCaducidad', 'dias_alerta_caducidad'],
  ['stockMinimoBase', 'stock_minimo_base'],
  ['activo', 'activo'],
];
const valores = (v) => COLUMNAS.map(([k]) => (v[k] === '' ? null : v[k]));

export async function crearProducto(cliente, codigo, v, idActor) {
  const { rows } = await cliente.query(
    `INSERT INTO tbl_productos (codigo, ${COLUMNAS.map(([, c]) => c).join(', ')}, creado_por)
     VALUES ($1, ${COLUMNAS.map((_, i) => `$${i + 2}`).join(', ')}, $${COLUMNAS.length + 2})
     RETURNING id`,
    [codigo, ...valores(v), idActor],
  );
  return rows[0].id;
}

export async function guardarProducto(cliente, id, v, idActor) {
  await cliente.query(
    `UPDATE tbl_productos
        SET ${COLUMNAS.map(([, c], i) => `${c} = $${i + 2}`).join(', ')}, actualizado_por = $${COLUMNAS.length + 2}
      WHERE id = $1`,
    [id, ...valores(v), idActor],
  );
}

// ---- Códigos de barras ----------------------------------------------------------
export async function agregarCodigo(cliente, idProducto, { codigoBarras, factor, esPrincipal }) {
  if (esPrincipal) await cliente.query(`UPDATE tbl_productos_codigos SET es_principal = FALSE WHERE id_producto = $1 AND es_principal`, [idProducto]);
  const { rows } = await cliente.query(
    `INSERT INTO tbl_productos_codigos (id_producto, codigo_barras, factor, es_principal) VALUES ($1, $2, $3, $4) RETURNING id`,
    [idProducto, codigoBarras, factor, esPrincipal],
  );
  return rows[0].id;
}

export async function obtenerCodigo(cliente, idProducto, idCodigo) {
  const { rows } = await cliente.query(
    `SELECT id, codigo_barras AS "codigoBarras", factor::float8 AS factor, es_principal AS "esPrincipal"
       FROM tbl_productos_codigos WHERE id = $1 AND id_producto = $2 FOR UPDATE`,
    [idCodigo, idProducto],
  );
  return rows[0] ?? null;
}

export async function guardarCodigo(cliente, idProducto, idCodigo, { factor, esPrincipal }) {
  if (esPrincipal) {
    await cliente.query(`UPDATE tbl_productos_codigos SET es_principal = FALSE WHERE id_producto = $1 AND es_principal AND id <> $2`, [idProducto, idCodigo]);
  }
  await cliente.query(`UPDATE tbl_productos_codigos SET factor = $2, es_principal = $3 WHERE id = $1`, [idCodigo, factor, esPrincipal]);
}

// Quita un código; si era el principal, el más antiguo de los que quedan pasa a serlo.
export async function quitarCodigo(cliente, idProducto, idCodigo) {
  await cliente.query(`DELETE FROM tbl_productos_codigos WHERE id = $1`, [idCodigo]);
  await cliente.query(
    `UPDATE tbl_productos_codigos SET es_principal = TRUE
      WHERE id = (SELECT id FROM tbl_productos_codigos WHERE id_producto = $1 ORDER BY id LIMIT 1)
        AND NOT EXISTS (SELECT 1 FROM tbl_productos_codigos WHERE id_producto = $1 AND es_principal)`,
    [idProducto],
  );
}

// ---- Precios ---------------------------------------------------------------------
// Registra un precio nuevo: el trigger cierra el anterior y lo anota en la bitácora (cambiar_precio).
export async function registrarPrecio(cliente, { idProducto, idSucursal, precio, idActor }) {
  await cliente.query(
    `INSERT INTO tbl_productos_precios (id_producto, id_sucursal, precio, registrado_por) VALUES ($1, $2, $3, $4)`,
    [idProducto, idSucursal, precio, idActor],
  );
}

export async function registrarBitacora(cliente, { idActor, idSucursal, accion, idRegistro, antes, despues, ip }) {
  await cliente.query(
    `INSERT INTO tbl_bitacora (id_usuario, id_sucursal, accion, tabla, id_registro, datos_antes, datos_despues, ip)
     VALUES ($1, $2, $3, 'tbl_productos', $4, $5, $6, $7)`,
    [idActor, idSucursal, accion, idRegistro, antes ?? null, despues ?? null, ip],
  );
}
