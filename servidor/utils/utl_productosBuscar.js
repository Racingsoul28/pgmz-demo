// Búsqueda de productos para las pantallas de Operación (ajustes, compras, ventas, traslados).
// Encuentra por código de barras (exacto, con su factor: una caja puede valer 12 unidades),
// por código interno exacto, o por palabras del nombre, presentación o marca.
// Devuelve los datos que necesitan esas pantallas en la sucursal indicada.

const sinTildes = (expr) => `translate(lower(${expr}), 'áéíóúüàèìòùñ', 'aeiouuaeioun')`;

export const aProductoOperacion = (f) => ({
  id: f.id,
  codigo: f.codigo,
  nombre: f.nombre,
  presentacion: f.presentacion ?? '',
  marca: f.marca ?? '',
  activo: f.activo,
  unidad: { codigo: f.unidad_codigo, nombre: f.unidad, permiteDecimales: f.permite_decimales },
  impuesto: { codigo: f.impuesto_codigo, porcentaje: f.porcentaje },
  controlaExistencia: f.controla_existencia,
  controlaCaducidad: f.controla_caducidad,
  precio: f.precio, // vigente en la sucursal (null = no se puede vender ahí)
  existencia: f.existencia ?? 0,
  costoPromedio: f.costo_promedio ?? 0,
  codigoBarras: f.codigo_barras ?? '',
  factor: f.factor ?? 1, // del código de barras leído (1 si se encontró por nombre o código interno)
});

// $1 = sucursal. Las condiciones se agregan después.
export const SELECT_PRODUCTO_OPERACION = `
  SELECT p.id, p.codigo, p.nombre, p.presentacion, p.activo, m.nombre AS marca,
         un.codigo AS unidad_codigo, un.nombre AS unidad, un.permite_decimales,
         i.codigo AS impuesto_codigo, i.porcentaje::float8 AS porcentaje,
         p.controla_existencia, p.controla_caducidad,
         pr.precio::float8 AS precio,
         inv.existencia::float8 AS existencia, inv.costo_promedio::float8 AS costo_promedio,
         (SELECT x.codigo_barras FROM tbl_productos_codigos x WHERE x.id_producto = p.id ORDER BY x.es_principal DESC, x.id LIMIT 1) AS codigo_barras
    FROM tbl_productos p
    LEFT JOIN tbl_productos_marcas m ON m.id = p.id_marca
    JOIN tbl_productos_unidades un ON un.id = p.id_unidad
    JOIN tbl_impuestos i ON i.id = p.id_impuesto
    LEFT JOIN tbl_productos_precios pr ON pr.id_producto = p.id AND pr.id_sucursal = $1 AND pr.vigente_hasta IS NULL
    LEFT JOIN tbl_inventario inv ON inv.id_producto = p.id AND inv.id_sucursal = $1`;

// Productos activos que coinciden con el término. Un código de barras o código interno exacto
// devuelve solo ese producto (con el factor del código de barras), para que el lector agregue al momento.
//   soloExistencia: solo productos que controlan existencia (ajustes, traslados)
export async function buscarProductosOperacion(cliente, { idSucursal, buscar, limite = 10, soloExistencia = false }) {
  const termino = String(buscar ?? '').trim().slice(0, 80);
  if (!termino) return [];
  const filtro = soloExistencia ? 'AND p.controla_existencia' : '';

  const exacto = await cliente.query(
    `SELECT t.*, x.factor::float8 AS factor FROM (${SELECT_PRODUCTO_OPERACION} WHERE p.activo ${filtro}) t
       JOIN tbl_productos_codigos x ON x.id_producto = t.id AND x.codigo_barras = $2
     UNION ALL
     SELECT t.*, 1::float8 AS factor FROM (${SELECT_PRODUCTO_OPERACION} WHERE p.activo ${filtro}) t
      WHERE upper(t.codigo) = upper($2)
     LIMIT 1`,
    [idSucursal, termino],
  );
  if (exacto.rows.length) return exacto.rows.map((f) => ({ ...aProductoOperacion(f), exacto: true }));

  const palabras = termino.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().split(/\s+/).filter(Boolean).slice(0, 8);
  const valores = [idSucursal];
  const texto = sinTildes(`p.nombre || ' ' || COALESCE(p.presentacion, '') || ' ' || COALESCE(m.nombre, '') || ' ' || p.codigo`);
  const condiciones = palabras.map((w) => {
    valores.push(`%${w.replace(/[\\%_]/g, '\\$&')}%`);
    return `${texto} LIKE $${valores.length}`;
  });
  valores.push(Math.min(Math.max(Number(limite) || 10, 1), 30));
  const { rows } = await cliente.query(
    `${SELECT_PRODUCTO_OPERACION}
      WHERE p.activo ${filtro} AND ${condiciones.join(' AND ')}
      ORDER BY lower(p.nombre), lower(COALESCE(p.presentacion, '')), p.id
      LIMIT $${valores.length}`,
    valores,
  );
  return rows.map(aProductoOperacion);
}

// Un producto por id con los mismos datos (para validar una línea antes de guardarla).
export async function productoOperacion(cliente, idSucursal, idProducto) {
  const { rows } = await cliente.query(`${SELECT_PRODUCTO_OPERACION} WHERE p.id = $2`, [idSucursal, idProducto]);
  return rows[0] ? aProductoOperacion(rows[0]) : null;
}

// ¿La cantidad respeta la unidad? (las unidades sin decimales solo aceptan enteros)
export const cantidadValida = (cantidad, producto, { permitirCero = false } = {}) =>
  Number.isFinite(cantidad) &&
  (permitirCero ? cantidad >= 0 : cantidad > 0) &&
  cantidad < 1e9 &&
  Math.abs(Math.round(cantidad * 1000) - cantidad * 1000) < 1e-6 && // hasta 3 decimales
  (producto.unidad.permiteDecimales || Number.isInteger(cantidad));
