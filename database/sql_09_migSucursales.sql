-- =============================================================================
-- PGMZ · 09 · MIGRACIÓN: acciones del aplicativo Sucursales
-- Se puede ejecutar varias veces sin duplicar datos.
--
-- Crea (o reactiva) las acciones del aplicativo Sucursales, que cuelgan de
-- administracion.acceso_sucursales (jerarquía en sql_07_migPermisos.sql):
--   sucursales.ver     → consultar sucursales, sus usuarios y sus cajas
--   sucursales.editar  → agregar y editar sucursales, elegir la principal y
--                        activarlas o desactivarlas
-- Las cajas se administrarán en el aplicativo de Caja (módulo Operación).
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
  ('sucursales.ver',    'sucursales', 'Ver sucursales',
   'Consultar las sucursales, sus datos fiscales, sus usuarios y sus cajas',     '{Administrador,Supervisor}'),
  ('sucursales.editar', 'sucursales', 'Crear y editar sucursales',
   'Agregar y editar sucursales, elegir la principal y activarlas o desactivarlas', '{Administrador}');

WITH nuevos AS (
  INSERT INTO tbl_permisos (codigo, modulo, nombre, descripcion)
  SELECT codigo, modulo, nombre, descripcion FROM tmp_permisos
  ON CONFLICT (codigo) DO NOTHING
  RETURNING id, codigo, modulo, nombre, descripcion
)
INSERT INTO tbl_bitacora (accion, tabla, id_registro, datos_despues)
SELECT 'permiso_creado', 'tbl_permisos', id,
       jsonb_build_object('codigo', codigo, 'modulo', modulo, 'nombre', nombre, 'descripcion', descripcion,
                          'origen', 'sql_09_migSucursales')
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
                          'origen', 'sql_09_migSucursales')
FROM cambiados c JOIN antes a USING (id);

-- Tipos de usuario: solo si el permiso todavía no tiene ninguno (no deshace cambios de la interfaz).
INSERT INTO tbl_permisos_perfiles (id_usuario_tipo, id_permiso)
SELECT ut.id, p.id
FROM tmp_permisos t
JOIN tbl_permisos p USING (codigo)
JOIN tbl_usuarios_tipos ut ON ut.nombre = ANY (t.tipos)
WHERE NOT EXISTS (SELECT 1 FROM tbl_permisos_perfiles pp WHERE pp.id_permiso = p.id);

COMMIT;
