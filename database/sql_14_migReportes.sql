-- =============================================================================
-- PGMZ · 14 · MIGRACIÓN: aplicativo Reportes (Administración › Reportes)
-- Se puede ejecutar varias veces sin duplicar datos.
--
-- Permisos del aplicativo (sql_07 quitó los reportes.* de sql_05 hasta que existiera el
-- aplicativo; aquí se vuelven a crear). Se asignan a estos tipos solo la primera vez:
--    reportes.ver        ventas, productos, inventario, cuentas y cierres de caja
--                        (Administrador, Supervisor)
--    reportes.fiscales   libros de ventas y de compras (Administrador, Supervisor)
--    reportes.costos     ver costos, utilidad, margen y el valor del inventario
--                        (Administrador). Sin él, los reportes muestran cantidades y
--                        ventas, pero no costos.
-- El acceso al aplicativo (administracion.acceso_reportes) ya existe desde sql_07;
-- se asegura en los tipos que reciben alguno de estos permisos.
-- Los cambios de permisos quedan en tbl_bitacora con id_usuario NULL (sistema).
-- =============================================================================

BEGIN;

-- -----------------------------------------------------------------------------
-- Permisos de Reportes
-- -----------------------------------------------------------------------------
CREATE TEMP TABLE tmp_permisos (
  codigo      VARCHAR(60) PRIMARY KEY,
  modulo      VARCHAR(40) NOT NULL,
  nombre      VARCHAR(120) NOT NULL,
  descripcion TEXT,
  tipos       TEXT[] NOT NULL  -- tipos que lo reciben si el permiso aún no tiene ninguno
) ON COMMIT DROP;

INSERT INTO tmp_permisos (codigo, modulo, nombre, descripcion, tipos) VALUES
  ('reportes.ver',      'reportes', 'Ver reportes',
   'Ver los reportes de ventas, productos, inventario, cuentas y cierres de caja', '{Administrador,Supervisor}'),
  ('reportes.fiscales', 'reportes', 'Ver libros fiscales',
   'Ver el libro de ventas y el libro de compras',                               '{Administrador,Supervisor}'),
  ('reportes.costos',   'reportes', 'Ver costos y utilidad en reportes',
   'Ver en los reportes el costo, la utilidad, el margen y el valor del inventario', '{Administrador}');

WITH nuevos AS (
  INSERT INTO tbl_permisos (codigo, modulo, nombre, descripcion)
  SELECT codigo, modulo, nombre, descripcion FROM tmp_permisos
  ON CONFLICT (codigo) DO NOTHING
  RETURNING id, codigo, modulo, nombre, descripcion
)
INSERT INTO tbl_bitacora (accion, tabla, id_registro, datos_despues)
SELECT 'permiso_creado', 'tbl_permisos', id,
       jsonb_build_object('codigo', codigo, 'modulo', modulo, 'nombre', nombre, 'descripcion', descripcion,
                          'origen', 'sql_14_migReportes')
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
                          'origen', 'sql_14_migReportes')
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
