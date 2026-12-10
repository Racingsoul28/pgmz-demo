-- =============================================================================
-- PGMZ · 10 · MIGRACIÓN: acciones del módulo Catálogos
-- Se puede ejecutar varias veces sin duplicar datos.
--
-- Crea (o reactiva) las acciones de los aplicativos de Catálogos, que cuelgan de
-- catalogos.acceso_productos / acceso_proveedores / acceso_clientes
-- (jerarquía en sql_07_migPermisos.sql):
--   productos.ver         → consultar productos, códigos de barras y precios
--   productos.editar      → agregar y editar productos y sus códigos de barras
--   productos.precios     → cambiar precios de venta
--   productos.auxiliares  → administrar categorías, marcas y unidades
--   proveedores.ver / proveedores.editar
--   clientes.ver    / clientes.editar
--
-- Tipos que lo reciben (solo la primera vez, si el permiso no tiene ninguno):
--   Administrador → todo
--   Supervisor    → todo menos productos.auxiliares
--   Cajero        → productos.ver, clientes.ver, clientes.editar (registrar clientes al facturar)
--   Bodeguero     → productos.ver, proveedores.ver (para compras e inventario)
-- A quien recibe una acción por primera vez también se le dan el acceso al módulo
-- Catálogos y al aplicativo, sin los cuales la acción no tendría efecto.
-- Los cambios quedan en tbl_bitacora con id_usuario NULL (sistema).
-- =============================================================================

BEGIN;

CREATE TEMP TABLE tmp_permisos (
  codigo      VARCHAR(60) PRIMARY KEY,
  modulo      VARCHAR(40) NOT NULL,
  nombre      VARCHAR(120) NOT NULL,
  descripcion TEXT,
  tipos       TEXT[] NOT NULL  -- tipos que lo reciben si el permiso aún no tiene ninguno
) ON COMMIT DROP;

INSERT INTO tmp_permisos (codigo, modulo, nombre, descripcion, tipos) VALUES
  ('productos.ver',        'productos',   'Ver productos',
   'Consultar productos, sus códigos de barras, precios y proveedores',  '{Administrador,Supervisor,Cajero,Bodeguero}'),
  ('productos.editar',     'productos',   'Crear y editar productos',
   'Agregar y editar productos y sus códigos de barras, activarlos o desactivarlos', '{Administrador,Supervisor}'),
  ('productos.precios',    'productos',   'Cambiar precios',
   'Registrar el precio de venta de los productos en cada sucursal',      '{Administrador,Supervisor}'),
  ('productos.auxiliares', 'productos',   'Administrar categorías, marcas y unidades',
   'Agregar y editar las categorías, marcas y unidades de medida de los productos', '{Administrador}'),
  ('proveedores.ver',      'proveedores', 'Ver proveedores',
   'Consultar proveedores, sus contactos y los productos que surten',     '{Administrador,Supervisor,Bodeguero}'),
  ('proveedores.editar',   'proveedores', 'Crear y editar proveedores',
   'Agregar y editar proveedores, sus contactos y los productos que surten', '{Administrador,Supervisor}'),
  ('clientes.ver',         'clientes',    'Ver clientes',
   'Consultar clientes y sus contactos',                                  '{Administrador,Supervisor,Cajero}'),
  ('clientes.editar',      'clientes',    'Crear y editar clientes',
   'Agregar y editar clientes y sus contactos, activarlos o desactivarlos', '{Administrador,Supervisor,Cajero}');

WITH nuevos AS (
  INSERT INTO tbl_permisos (codigo, modulo, nombre, descripcion)
  SELECT codigo, modulo, nombre, descripcion FROM tmp_permisos
  ON CONFLICT (codigo) DO NOTHING
  RETURNING id, codigo, modulo, nombre, descripcion
)
INSERT INTO tbl_bitacora (accion, tabla, id_registro, datos_despues)
SELECT 'permiso_creado', 'tbl_permisos', id,
       jsonb_build_object('codigo', codigo, 'modulo', modulo, 'nombre', nombre, 'descripcion', descripcion,
                          'origen', 'sql_10_migCatalogos')
FROM nuevos;

WITH antes AS (
  SELECT p.id, p.modulo, p.nombre, p.descripcion, p.activo
  FROM tbl_permisos p JOIN tmp_permisos t USING (codigo)
  WHERE (p.modulo, p.nombre, p.descripcion, p.activo) IS DISTINCT FROM (t.modulo, t.nombre, t.descripcion, TRUE)
  FOR UPDATE OF p
), cambiados AS (
  UPDATE tbl_permisos p
  SET modulo = t.modulo, nombre = t.nombre, descripcion = t.descripcion, activo = TRUE
  FROM tmp_permisos t, antes a
  WHERE p.codigo = t.codigo AND p.id = a.id
  RETURNING p.id, p.modulo, p.nombre, p.descripcion, p.activo
)
INSERT INTO tbl_bitacora (accion, tabla, id_registro, datos_antes, datos_despues)
SELECT 'permiso_editado', 'tbl_permisos', c.id,
       jsonb_build_object('modulo', a.modulo, 'nombre', a.nombre, 'descripcion', a.descripcion, 'activo', a.activo),
       jsonb_build_object('modulo', c.modulo, 'nombre', c.nombre, 'descripcion', c.descripcion, 'activo', c.activo,
                          'origen', 'sql_10_migCatalogos')
FROM cambiados c JOIN antes a USING (id);

-- Tipos de usuario: solo si el permiso todavía no tiene ninguno (no deshace cambios de la interfaz).
-- Junto con cada acción asignada se aseguran sus accesos (módulo y aplicativo) en ese tipo.
WITH asignados AS (
  INSERT INTO tbl_permisos_perfiles (id_usuario_tipo, id_permiso)
  SELECT ut.id, p.id
  FROM tmp_permisos t
  JOIN tbl_permisos p USING (codigo)
  JOIN tbl_usuarios_tipos ut ON ut.nombre = ANY (t.tipos)
  WHERE NOT EXISTS (SELECT 1 FROM tbl_permisos_perfiles pp WHERE pp.id_permiso = p.id)
  RETURNING id_usuario_tipo, id_permiso
), accesos AS (
  SELECT DISTINCT a.id_usuario_tipo, x.id AS id_permiso
  FROM asignados a
  JOIN vw_permisos_jerarquia j ON j.id_permiso = a.id_permiso
  JOIN tbl_permisos x ON x.codigo IN (j.codigo_modulo, j.codigo_aplicativo)
)
INSERT INTO tbl_permisos_perfiles (id_usuario_tipo, id_permiso)
SELECT id_usuario_tipo, id_permiso FROM accesos
ON CONFLICT DO NOTHING;

COMMIT;
