-- =============================================================================
-- PGMZ · 13 · MIGRACIÓN: aplicativo Respaldos (Administración › Respaldos)
-- Se puede ejecutar varias veces sin duplicar datos.
--
-- 1. Sesiones: nuevo motivo de revocación 'restauracion'. Al restaurar un
--    respaldo, scr_respaldoRestaurar.sh revoca todas las sesiones de la base
--    restaurada con este motivo (todos vuelven a iniciar sesión).
-- 2. Permisos del aplicativo (solo el tipo Administrador, la primera vez):
--    administracion.acceso_respaldos   acceso al aplicativo
--    respaldos.ver        ver respaldos, estado del servicio y registro
--    respaldos.crear      respaldar ahora y verificar un respaldo
--    respaldos.descargar  descargar un respaldo a la computadora
--    respaldos.restaurar  restaurar un respaldo y borrar las bases anteriores
-- Los cambios de permisos quedan en tbl_bitacora con id_usuario NULL (sistema).
-- =============================================================================

BEGIN;

-- -----------------------------------------------------------------------------
-- 1. Motivo de revocación 'restauracion'
-- -----------------------------------------------------------------------------
ALTER TABLE tbl_usuarios_sesiones DROP CONSTRAINT IF EXISTS tbl_usuarios_sesiones_motivo_revocacion_check;
ALTER TABLE tbl_usuarios_sesiones ADD CONSTRAINT tbl_usuarios_sesiones_motivo_revocacion_check
  CHECK (motivo_revocacion IN ('cierre', 'expulsada', 'cambio_contrasena', 'usuario_desactivado', 'restauracion'));

-- -----------------------------------------------------------------------------
-- 2. Permisos de Respaldos
-- -----------------------------------------------------------------------------
CREATE TEMP TABLE tmp_permisos (
  codigo      VARCHAR(60) PRIMARY KEY,
  modulo      VARCHAR(40) NOT NULL,
  nombre      VARCHAR(120) NOT NULL,
  descripcion TEXT,
  tipos       TEXT[] NOT NULL  -- tipos que lo reciben si el permiso aún no tiene ninguno
) ON COMMIT DROP;

INSERT INTO tmp_permisos (codigo, modulo, nombre, descripcion, tipos) VALUES
  ('administracion.acceso_respaldos', 'administracion', 'Acceso a respaldos',
   'Acceso al aplicativo de respaldos',                                         '{Administrador}'),
  ('respaldos.ver',        'respaldos', 'Ver respaldos',
   'Consultar los respaldos, el estado del respaldo automático y su registro',  '{Administrador}'),
  ('respaldos.crear',      'respaldos', 'Crear y verificar respaldos',
   'Hacer un respaldo en el momento y comprobar que un respaldo se puede restaurar', '{Administrador}'),
  ('respaldos.descargar',  'respaldos', 'Descargar respaldos',
   'Descargar un respaldo a la computadora (contiene toda la información del sistema)', '{Administrador}'),
  ('respaldos.restaurar',  'respaldos', 'Restaurar respaldos',
   'Regresar todo el sistema al momento de un respaldo y borrar las bases anteriores', '{Administrador}');

WITH nuevos AS (
  INSERT INTO tbl_permisos (codigo, modulo, nombre, descripcion)
  SELECT codigo, modulo, nombre, descripcion FROM tmp_permisos
  ON CONFLICT (codigo) DO NOTHING
  RETURNING id, codigo, modulo, nombre, descripcion
)
INSERT INTO tbl_bitacora (accion, tabla, id_registro, datos_despues)
SELECT 'permiso_creado', 'tbl_permisos', id,
       jsonb_build_object('codigo', codigo, 'modulo', modulo, 'nombre', nombre, 'descripcion', descripcion,
                          'origen', 'sql_13_migRespaldos')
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
                          'origen', 'sql_13_migRespaldos')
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
