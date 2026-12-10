// Sucursales en las que un usuario puede operar o consultar (tbl_usuarios_sucursales).
// Las operaciones (ajustes, compras, ventas) se registran en la sucursal de la sesión;
// las consultas pueden ver cualquier sucursal asignada al usuario.
import { ErrorApi } from './utl_errores.js';

export async function sucursalesDelUsuario(cliente, idUsuario) {
  const { rows } = await cliente.query(
    `SELECT s.id, s.codigo, s.nombre, s.es_principal AS "esPrincipal"
       FROM tbl_usuarios_sucursales us JOIN tbl_sucursales s ON s.id = us.id_sucursal
      WHERE us.id_usuario = $1 AND s.activo
      ORDER BY s.es_principal DESC, s.nombre`,
    [idUsuario],
  );
  return rows;
}

// Sucursal pedida en ?idSucursal= (o la de la sesión), si el usuario la tiene asignada.
// Devuelve { idSucursal, sucursales }.
export async function sucursalDeConsulta(cliente, req) {
  const sucursales = await sucursalesDelUsuario(cliente, req.usuario.id);
  const pedida = req.query.idSucursal === undefined || req.query.idSucursal === '' ? req.sesion.idSucursal : Number(req.query.idSucursal);
  if (!sucursales.some((s) => s.id === pedida)) throw new ErrorApi(403, 'No tienes asignada esa sucursal.', { codigo: 'sucursal_no_asignada' });
  return { idSucursal: pedida, sucursales };
}
