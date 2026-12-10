-- =============================================================================
-- PGMZ · 08 · MIGRACIÓN: jerarquía de permisos en los permisos efectivos
-- Se puede ejecutar varias veces.
--
-- La jerarquía se lee del nombre (ver sql_07_migPermisos.sql), sin columnas extra:
--   1. Módulo      'modulos.acceso_<modulo>'
--   2. Aplicativo  '<modulo>.acceso_<aplicativo>'  y otros permisos del módulo '<modulo>.<permiso>'
--   3. Acción      '<aplicativo>.<accion>'
--
-- Regla: un permiso solo es efectivo si el usuario también tiene (activos) los de
-- arriba en su cadena. Si se quita "Acceso a administración", se pierde todo lo de
-- ese módulo sin tocar nada más. Un permiso cuyo grupo no es módulo ni aplicativo
-- (huérfano) no da acceso a nada.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Nivel y padres de cada permiso, deducidos del nombre
--   nivel              1 módulo · 2 aplicativo o permiso del módulo · 3 acción · NULL huérfano
--   id_padre           permiso inmediatamente arriba (NULL en nivel 1 y huérfanos)
--   codigo_modulo      acceso al módulo que exige (niveles 2 y 3)
--   codigo_aplicativo  acceso al aplicativo que exige (nivel 3)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE VIEW vw_permisos_jerarquia AS
SELECT
  p.id     AS id_permiso,
  p.codigo,
  p.modulo,
  CASE WHEN p.modulo = 'modulos' THEN 1
       WHEN m.id IS NOT NULL     THEN 2
       WHEN a.id IS NOT NULL     THEN 3
  END AS nivel,
  COALESCE(m.id, a.id) AS id_padre,
  CASE WHEN m.id IS NOT NULL THEN m.codigo
       WHEN a.id IS NOT NULL THEN 'modulos.acceso_' || a.modulo
  END AS codigo_modulo,
  a.codigo AS codigo_aplicativo
FROM tbl_permisos p
-- ¿El grupo es un módulo? (existe 'modulos.acceso_<grupo>')
LEFT JOIN tbl_permisos m
       ON p.modulo <> 'modulos' AND m.codigo = 'modulos.acceso_' || p.modulo
-- Si no, ¿es un aplicativo? (existe '<modulo>.acceso_<grupo>' dentro de un módulo)
LEFT JOIN LATERAL (
  SELECT x.id, x.codigo, x.modulo
  FROM tbl_permisos x
  WHERE x.modulo <> 'modulos'
    AND x.codigo = x.modulo || '.acceso_' || p.modulo
    AND EXISTS (SELECT 1 FROM tbl_permisos y WHERE y.codigo = 'modulos.acceso_' || x.modulo)
  ORDER BY x.id
  LIMIT 1
) a ON p.modulo <> 'modulos' AND m.id IS NULL;

-- -----------------------------------------------------------------------------
-- Permisos efectivos = (heredados del tipo + adicionales vigentes), solo los que
-- tienen completa su cadena de módulo y aplicativo. Mismas columnas que antes.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE VIEW vw_usuarios_permisos AS
WITH base AS (
  SELECT u.id AS id_usuario, u.usuario, p.id AS id_permiso, p.codigo, p.modulo, p.nombre, 'heredado'::TEXT AS origen
  FROM tbl_usuarios u
  JOIN tbl_permisos_perfiles pp ON pp.id_usuario_tipo = u.id_usuario_tipo
  JOIN tbl_permisos p           ON p.id = pp.id_permiso
  WHERE u.activo AND p.activo
  UNION
  SELECT u.id, u.usuario, p.id, p.codigo, p.modulo, p.nombre, 'adicional'
  FROM tbl_usuarios u
  JOIN tbl_permisos_usuarios pu ON pu.id_usuario = u.id
  JOIN tbl_permisos p           ON p.id = pu.id_permiso
  WHERE u.activo AND p.activo AND (pu.vence_en IS NULL OR pu.vence_en > NOW())
    AND NOT EXISTS (SELECT 1 FROM tbl_permisos_perfiles pp
                    WHERE pp.id_usuario_tipo = u.id_usuario_tipo AND pp.id_permiso = p.id)
)
SELECT b.id_usuario, b.usuario, b.id_permiso, b.codigo, b.modulo, b.nombre, b.origen
FROM base b
JOIN vw_permisos_jerarquia j ON j.id_permiso = b.id_permiso
WHERE j.nivel IS NOT NULL
  AND (j.codigo_modulo IS NULL
       OR EXISTS (SELECT 1 FROM base x WHERE x.id_usuario = b.id_usuario AND x.codigo = j.codigo_modulo))
  AND (j.codigo_aplicativo IS NULL
       OR EXISTS (SELECT 1 FROM base x WHERE x.id_usuario = b.id_usuario AND x.codigo = j.codigo_aplicativo));
