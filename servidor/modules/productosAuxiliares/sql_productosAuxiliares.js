// Consultas de los datos auxiliares de productos: categorías, marcas, unidades e impuestos.
// En cada uno: cuántos productos activos lo usan (productos) y cuántos en total, activos o no (productosTotal).

const conteo = (columna) => `
  (SELECT COUNT(*) FILTER (WHERE p.activo)::int FROM tbl_productos p WHERE p.${columna} = x.id) AS productos,
  (SELECT COUNT(*)::int FROM tbl_productos p WHERE p.${columna} = x.id) AS "productosTotal"`;

const control = `x.activo, x.creado_en AS "creadoEn", x.actualizado_en AS "actualizadoEn", u.nombre AS "actualizadoPor"`;

const SELECT_CATEGORIA = `
  SELECT x.id, x.nombre, x.id_categoria_padre AS "idCategoriaPadre", ${control}, ${conteo('id_categoria')},
         (SELECT COUNT(*)::int FROM tbl_productos_categorias h WHERE h.id_categoria_padre = x.id AND h.activo) AS subcategorias,
         (SELECT COUNT(*)::int FROM tbl_productos_categorias h WHERE h.id_categoria_padre = x.id) AS "subcategoriasTotal"
    FROM tbl_productos_categorias x
    LEFT JOIN tbl_usuarios u ON u.id = x.actualizado_por`;

const SELECT_MARCA = `
  SELECT x.id, x.nombre, ${control}, ${conteo('id_marca')}
    FROM tbl_productos_marcas x
    LEFT JOIN tbl_usuarios u ON u.id = x.actualizado_por`;

const SELECT_UNIDAD = `
  SELECT x.id, x.codigo, x.nombre, x.permite_decimales AS "permiteDecimales", ${control}, ${conteo('id_unidad')}
    FROM tbl_productos_unidades x
    LEFT JOIN tbl_usuarios u ON u.id = x.actualizado_por`;

const SELECT_IMPUESTO = `
  SELECT x.id, x.codigo, x.nombre, x.porcentaje::float AS porcentaje, ${control}, ${conteo('id_impuesto')}
    FROM tbl_impuestos x
    LEFT JOIN tbl_usuarios u ON u.id = x.actualizado_por`;

// Configuración de cada tipo editable: tabla, consulta y columnas (campo de la API → columna).
export const TIPOS = {
  categorias: {
    tabla: 'tbl_productos_categorias',
    select: SELECT_CATEGORIA,
    orden: 'x.nombre',
    columnas: [['nombre', 'nombre'], ['idCategoriaPadre', 'id_categoria_padre'], ['activo', 'activo']],
  },
  marcas: {
    tabla: 'tbl_productos_marcas',
    select: SELECT_MARCA,
    orden: 'x.nombre',
    columnas: [['nombre', 'nombre'], ['activo', 'activo']],
  },
  unidades: {
    tabla: 'tbl_productos_unidades',
    select: SELECT_UNIDAD,
    orden: 'x.nombre',
    columnas: [['codigo', 'codigo'], ['nombre', 'nombre'], ['permiteDecimales', 'permite_decimales'], ['activo', 'activo']],
  },
};

export async function listarTodo(cliente) {
  const [categorias, marcas, unidades, impuestos] = await Promise.all([
    cliente.query(`${SELECT_CATEGORIA} ORDER BY x.nombre`),
    cliente.query(`${SELECT_MARCA} ORDER BY x.nombre`),
    cliente.query(`${SELECT_UNIDAD} ORDER BY x.nombre`),
    cliente.query(`${SELECT_IMPUESTO} ORDER BY x.porcentaje, x.nombre`),
  ]);
  return { categorias: categorias.rows, marcas: marcas.rows, unidades: unidades.rows, impuestos: impuestos.rows };
}

export async function obtener(cliente, tipo, id) {
  const t = TIPOS[tipo];
  const { rows } = await cliente.query(`${t.select} WHERE x.id = $1`, [id]);
  return rows[0] ?? null;
}

// Bloquea el registro y devuelve sus datos actuales.
export async function bloquear(cliente, tipo, id) {
  const { rowCount } = await cliente.query(`SELECT 1 FROM ${TIPOS[tipo].tabla} WHERE id = $1 FOR UPDATE`, [id]);
  return rowCount ? obtener(cliente, tipo, id) : null;
}

// Otro registro con el mismo nombre (o código). Devuelve { nombre, codigo } con lo que se repite.
export async function buscarRepetidos(cliente, tipo, v, idExcluir = null) {
  if (tipo === 'categorias') {
    const { rows } = await cliente.query(
      `SELECT (SELECT nombre FROM tbl_productos_categorias
                WHERE COALESCE(id_categoria_padre, 0) = COALESCE($2::int, 0) AND lower(btrim(nombre)) = lower($1)
                  AND id IS DISTINCT FROM $3 LIMIT 1) AS nombre`,
      [v.nombre, v.idCategoriaPadre, idExcluir],
    );
    return rows[0];
  }
  if (tipo === 'marcas') {
    const { rows } = await cliente.query(
      `SELECT (SELECT nombre FROM tbl_productos_marcas WHERE lower(btrim(nombre)) = lower($1) AND id IS DISTINCT FROM $2 LIMIT 1) AS nombre`,
      [v.nombre, idExcluir],
    );
    return rows[0];
  }
  const { rows } = await cliente.query(
    `SELECT (SELECT nombre FROM tbl_productos_unidades WHERE lower(btrim(nombre)) = lower($1) AND id IS DISTINCT FROM $3 LIMIT 1) AS nombre,
            (SELECT nombre FROM tbl_productos_unidades WHERE upper(codigo) = upper($2) AND id IS DISTINCT FROM $3 LIMIT 1) AS codigo`,
    [v.nombre, v.codigo, idExcluir],
  );
  return rows[0];
}

export async function crear(cliente, tipo, v, idActor) {
  const { tabla, columnas } = TIPOS[tipo];
  const { rows } = await cliente.query(
    `INSERT INTO ${tabla} (${columnas.map(([, c]) => c).join(', ')}, creado_por)
     VALUES (${columnas.map((_, i) => `$${i + 1}`).join(', ')}, $${columnas.length + 1})
     RETURNING id`,
    [...columnas.map(([k]) => v[k]), idActor],
  );
  return rows[0].id;
}

export async function guardar(cliente, tipo, id, v, idActor) {
  const { tabla, columnas } = TIPOS[tipo];
  await cliente.query(
    `UPDATE ${tabla}
        SET ${columnas.map(([, c], i) => `${c} = $${i + 2}`).join(', ')}, actualizado_por = $${columnas.length + 2}
      WHERE id = $1`,
    [id, ...columnas.map(([k]) => v[k]), idActor],
  );
}

export async function registrarBitacora(cliente, { idActor, idSucursal, accion, tabla, idRegistro, antes, despues, ip }) {
  await cliente.query(
    `INSERT INTO tbl_bitacora (id_usuario, id_sucursal, accion, tabla, id_registro, datos_antes, datos_despues, ip)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [idActor, idSucursal, accion, tabla, idRegistro, antes ?? null, despues ?? null, ip],
  );
}
