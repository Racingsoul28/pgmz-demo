// Consultas de precios de venta por sucursal (tbl_productos_precios, con historial).
// Un precio nuevo se registra con INSERT: el trigger cierra el anterior y lo anota en la bitácora.

const sinTildes = (expr) => `translate(lower(${expr}), 'áéíóúüàèìòùñ', 'aeiouuaeioun')`;

export async function listarSucursales(cliente) {
  const { rows } = await cliente.query(
    `SELECT id, codigo, nombre, activo, es_principal AS "esPrincipal" FROM tbl_sucursales
      ORDER BY es_principal DESC, activo DESC, nombre`,
  );
  return rows;
}

// Productos activos con su precio en la sucursal y, si se pide, en la de referencia.
//   filtros: { idSucursal, idReferencia, buscar, idCategoria, idMarca, soloSinPrecio, limite, desplazamiento }
export async function listarPrecios(cliente, f) {
  const valores = [f.idSucursal, f.idReferencia];
  const condiciones = ['p.activo'];
  const agregar = (v) => {
    valores.push(v);
    return `$${valores.length}`;
  };
  if (f.buscar) {
    const termino = agregar(f.buscar);
    const palabras = f.buscar
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 8);
    const texto = sinTildes(`p.nombre || ' ' || COALESCE(p.presentacion, '') || ' ' || COALESCE(m.nombre, '') || ' ' || p.codigo`);
    const todas = palabras.map((w) => `${texto} LIKE ${agregar(`%${w.replace(/[\\%_]/g, '\\$&')}%`)}`).join(' AND ');
    condiciones.push(`(upper(p.codigo) = upper(${termino})
      OR EXISTS (SELECT 1 FROM tbl_productos_codigos x WHERE x.id_producto = p.id AND x.codigo_barras = ${termino})
      ${todas ? `OR (${todas})` : ''})`);
  }
  if (f.idCategoria) {
    const c = agregar(f.idCategoria);
    condiciones.push(`(p.id_categoria = ${c} OR c.id_categoria_padre = ${c})`);
  }
  if (f.idMarca) condiciones.push(`p.id_marca = ${agregar(f.idMarca)}`);
  if (f.soloSinPrecio) condiciones.push('pr.id IS NULL');

  const { rows } = await cliente.query(
    `SELECT p.id, p.codigo, p.nombre, p.presentacion, m.nombre AS marca,
            c.nombre AS categoria, cp.nombre AS "categoriaPadre",
            un.codigo AS unidad, i.porcentaje::float8 AS "porcentajeImpuesto",
            pr.precio::float8 AS precio, pr.vigente_desde AS "vigenteDesde",
            rf.precio::float8 AS "precioReferencia",
            inv.costo_promedio::float8 AS "costoPromedio",
            COUNT(*) OVER ()::int AS total_filas
       FROM tbl_productos p
       JOIN tbl_productos_categorias c ON c.id = p.id_categoria
       LEFT JOIN tbl_productos_categorias cp ON cp.id = c.id_categoria_padre
       LEFT JOIN tbl_productos_marcas m ON m.id = p.id_marca
       JOIN tbl_productos_unidades un ON un.id = p.id_unidad
       JOIN tbl_impuestos i ON i.id = p.id_impuesto
       LEFT JOIN tbl_productos_precios pr ON pr.id_producto = p.id AND pr.id_sucursal = $1 AND pr.vigente_hasta IS NULL
       LEFT JOIN tbl_productos_precios rf ON rf.id_producto = p.id AND rf.id_sucursal = $2 AND rf.vigente_hasta IS NULL
       LEFT JOIN tbl_inventario inv ON inv.id_producto = p.id AND inv.id_sucursal = $1
      WHERE ${condiciones.join(' AND ')}
      ORDER BY lower(p.nombre), lower(COALESCE(p.presentacion, '')), p.id
      LIMIT ${agregar(f.limite)} OFFSET ${agregar(f.desplazamiento)}`,
    valores,
  );
  return { productos: rows.map(({ total_filas: _t, ...r }) => r), total: rows[0]?.total_filas ?? 0 };
}

export async function contarSinPrecio(cliente, idSucursal) {
  const { rows } = await cliente.query(
    `SELECT COUNT(*)::int AS n FROM tbl_productos p
      WHERE p.activo AND NOT EXISTS (SELECT 1 FROM tbl_productos_precios pr
                                      WHERE pr.id_producto = p.id AND pr.id_sucursal = $1 AND pr.vigente_hasta IS NULL)`,
    [idSucursal],
  );
  return rows[0].n;
}

// Productos y precio vigente para revisar un guardado: [{ id, nombre, activo, precio }]. Los bloquea.
export async function bloquearPrecios(cliente, idSucursal, idsProductos) {
  await cliente.query(`SELECT 1 FROM tbl_productos WHERE id = ANY ($1::int[]) ORDER BY id FOR UPDATE`, [idsProductos]);
  const { rows } = await cliente.query(
    `SELECT p.id, p.nombre, p.presentacion, p.activo, pr.precio::float8 AS precio
       FROM tbl_productos p
       LEFT JOIN tbl_productos_precios pr ON pr.id_producto = p.id AND pr.id_sucursal = $1 AND pr.vigente_hasta IS NULL
      WHERE p.id = ANY ($2::int[])`,
    [idSucursal, idsProductos],
  );
  return rows;
}

export async function registrarPrecio(cliente, { idProducto, idSucursal, precio, idActor }) {
  await cliente.query(
    `INSERT INTO tbl_productos_precios (id_producto, id_sucursal, precio, registrado_por) VALUES ($1, $2, $3, $4)`,
    [idProducto, idSucursal, precio, idActor],
  );
}

// Precios de la sucursal origen que se copiarían a la destino (productos activos):
//   [{ idProducto, precio, anterior }]. soloSinPrecio = solo donde la destino no tiene precio.
export async function preciosParaCopiar(cliente, { idOrigen, idDestino, idCategoria, soloSinPrecio }) {
  const { rows } = await cliente.query(
    `SELECT p.id AS "idProducto", o.precio::float8 AS precio, d.precio::float8 AS anterior
       FROM tbl_productos p
       JOIN tbl_productos_categorias c ON c.id = p.id_categoria
       JOIN tbl_productos_precios o ON o.id_producto = p.id AND o.id_sucursal = $1 AND o.vigente_hasta IS NULL
       LEFT JOIN tbl_productos_precios d ON d.id_producto = p.id AND d.id_sucursal = $2 AND d.vigente_hasta IS NULL
      WHERE p.activo
        AND d.precio IS DISTINCT FROM o.precio
        AND ($3::int IS NULL OR p.id_categoria = $3 OR c.id_categoria_padre = $3)
        AND (NOT $4 OR d.id IS NULL)
      ORDER BY p.id`,
    [idOrigen, idDestino, idCategoria, soloSinPrecio],
  );
  return rows;
}

export async function registrarBitacora(cliente, { idActor, idSucursal, accion, idRegistro, tabla, antes, despues, ip }) {
  await cliente.query(
    `INSERT INTO tbl_bitacora (id_usuario, id_sucursal, accion, tabla, id_registro, datos_antes, datos_despues, ip)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [idActor, idSucursal, accion, tabla, idRegistro, antes ?? null, despues ?? null, ip],
  );
}
