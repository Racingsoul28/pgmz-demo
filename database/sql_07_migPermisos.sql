-- =============================================================================
-- PGMZ · 07 · MIGRACIÓN: permisos jerárquicos por nombre
-- Se puede ejecutar varias veces sin duplicar datos.
--
-- Convención (sin columnas extra: la jerarquía se lee en modulo y codigo):
--   1. Módulo      modulo = 'modulos'      codigo = 'modulos.acceso_<modulo>'
--                  Habilita el botón del módulo (operacion, catalogos, administracion).
--   2. Aplicativo  modulo = '<modulo>'     codigo = '<modulo>.acceso_<aplicativo>'
--                  Habilita el aplicativo dentro del módulo. Otros permisos del
--                  módulo que no sean de acceso: '<modulo>.<permiso>'.
--   3. Acción      modulo = '<aplicativo>' codigo = '<aplicativo>.<accion>'
--                  Lo que se puede hacer dentro del aplicativo.
-- <modulo> y <aplicativo> son las rutas de frontend/src/cfg_modulos.js.
--
-- Esta migración:
--   - Asegura los permisos de acceso a módulos y aplicativos.
--   - Crea el aplicativo Parámetros (administracion.acceso_parametros) y activa
--     sus acciones (parametros.ver, parametros.editar, parametros.facturacion).
--   - Crea la acción permisos.editar del aplicativo Permisos.
--   - Elimina las acciones de aplicativos que aún no existen (ventas, compras,
--     inventario, productos, proveedores, clientes, caja, sucursales, reportes):
--     se definirán al desarrollar cada aplicativo.
-- Los cambios quedan en tbl_bitacora con id_usuario NULL (sistema).
-- =============================================================================

BEGIN;

-- -----------------------------------------------------------------------------
-- 1. Permisos de acceso, acciones nuevas y descripciones
-- -----------------------------------------------------------------------------
CREATE TEMP TABLE tmp_permisos (
  codigo      VARCHAR(60) PRIMARY KEY,
  modulo      VARCHAR(40) NOT NULL,
  nombre      VARCHAR(120) NOT NULL,
  descripcion TEXT,
  tipos       TEXT[] NOT NULL  -- tipos que lo reciben si el permiso aún no tiene ninguno
) ON COMMIT DROP;

INSERT INTO tmp_permisos (codigo, modulo, nombre, descripcion, tipos) VALUES
  -- Nivel 1: módulos
  ('modulos.acceso_operacion',         'modulos',        'Acceso a operación',      'Acceso al módulo de operación',
   '{Administrador,Supervisor,Cajero,Bodeguero}'),
  ('modulos.acceso_catalogos',         'modulos',        'Acceso a catálogos',      'Acceso al módulo de catálogos',
   '{Administrador,Supervisor}'),
  ('modulos.acceso_administracion',    'modulos',        'Acceso a administración', 'Acceso al módulo de administración',
   '{Administrador}'),
  -- Nivel 2: aplicativos de Operación
  ('operacion.acceso_ventas',          'operacion',      'Acceso a ventas',         'Acceso al aplicativo de ventas',
   '{Administrador,Supervisor,Cajero}'),
  ('operacion.acceso_compras',         'operacion',      'Acceso a compras',        'Acceso al aplicativo de compras',
   '{Administrador,Supervisor}'),
  ('operacion.acceso_inventario',      'operacion',      'Acceso a inventario',     'Acceso al aplicativo de inventario',
   '{Administrador,Supervisor,Bodeguero}'),
  -- Nivel 2: aplicativos de Catálogos
  ('catalogos.acceso_productos',       'catalogos',      'Acceso a productos',      'Acceso al aplicativo de productos',
   '{Administrador,Supervisor}'),
  ('catalogos.acceso_proveedores',     'catalogos',      'Acceso a proveedores',    'Acceso al aplicativo de proveedores',
   '{Administrador,Supervisor}'),
  ('catalogos.acceso_clientes',        'catalogos',      'Acceso a clientes',       'Acceso al aplicativo de clientes',
   '{Administrador,Supervisor}'),
  -- Nivel 2: aplicativos de Administración
  ('administracion.acceso_sucursales', 'administracion', 'Acceso a sucursales',     'Acceso al aplicativo de sucursales',
   '{Administrador}'),
  ('administracion.acceso_usuarios',   'administracion', 'Acceso a usuarios',       'Acceso al aplicativo de usuarios',
   '{Administrador}'),
  ('administracion.acceso_permisos',   'administracion', 'Acceso a permisos',       'Acceso al aplicativo de permisos',
   '{Administrador}'),
  ('administracion.acceso_parametros', 'administracion', 'Acceso a parámetros',     'Acceso al aplicativo de parámetros',
   '{Administrador}'),
  ('administracion.acceso_reportes',   'administracion', 'Acceso a reportes',       'Acceso al aplicativo de reportes',
   '{Administrador}'),
  -- Nivel 3: acciones del aplicativo Usuarios
  ('usuarios.ver',                     'usuarios',       'Ver usuarios',
   'Consultar la lista de usuarios, sus datos y sus permisos',                  '{Administrador,Supervisor}'),
  ('usuarios.editar',                  'usuarios',       'Crear y editar usuarios',
   'Agregar usuarios, editar sus datos y activarlos o desactivarlos',           '{Administrador}'),
  ('usuarios.permisos',                'usuarios',       'Asignar tipos y permisos',
   'Administrar los tipos de usuario y los permisos adicionales de cada usuario', '{Administrador}'),
  ('usuarios.sesiones',                'usuarios',       'Ver y cerrar sesiones',
   'Consultar las sesiones abiertas y cerrarlas',                               '{Administrador}'),
  -- Nivel 3: acciones del aplicativo Permisos
  ('permisos.editar',                  'permisos',       'Crear y editar permisos',
   'Agregar permisos, editar su nombre y descripción y activarlos o desactivarlos', '{Administrador}'),
  -- Nivel 3: acciones del aplicativo Parámetros
  ('parametros.ver',                   'parametros',     'Ver parámetros',
   'Consultar los parámetros de negocio, regionales, de ventas e inventario',   '{Administrador,Supervisor}'),
  ('parametros.editar',                'parametros',     'Editar parámetros generales',
   'Modificar los parámetros generales y de seguridad',                         '{Administrador}'),
  ('parametros.facturacion',           'parametros',     'Configurar facturación (CAI)',
   'Configurar los avisos de numeración fiscal (CAI)',                          '{Administrador}');

-- Los que faltan se crean (y se registran en la bitácora).
WITH nuevos AS (
  INSERT INTO tbl_permisos (codigo, modulo, nombre, descripcion)
  SELECT codigo, modulo, nombre, descripcion FROM tmp_permisos
  ON CONFLICT (codigo) DO NOTHING
  RETURNING id, codigo, modulo, nombre, descripcion
)
INSERT INTO tbl_bitacora (accion, tabla, id_registro, datos_despues)
SELECT 'permiso_creado', 'tbl_permisos', id,
       jsonb_build_object('codigo', codigo, 'modulo', modulo, 'nombre', nombre, 'descripcion', descripcion,
                          'origen', 'sql_07_migPermisos')
FROM nuevos;

-- Los que ya existían: mismo nombre, descripción y grupo; quedan activos.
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
                          'origen', 'sql_07_migPermisos')
FROM cambiados c JOIN antes a USING (id);

-- Tipos de usuario: solo para los permisos que todavía no tienen ninguno asignado
-- (así no se deshace lo que se haya cambiado desde la interfaz).
INSERT INTO tbl_permisos_perfiles (id_usuario_tipo, id_permiso)
SELECT ut.id, p.id
FROM tmp_permisos t
JOIN tbl_permisos p USING (codigo)
JOIN tbl_usuarios_tipos ut ON ut.nombre = ANY (t.tipos)
WHERE NOT EXISTS (SELECT 1 FROM tbl_permisos_perfiles pp WHERE pp.id_permiso = p.id);

-- -----------------------------------------------------------------------------
-- 2. Acciones de aplicativos que aún no existen y el registro sobrante 'modulos.acceso'
-- -----------------------------------------------------------------------------
CREATE TEMP TABLE tmp_eliminar ON COMMIT DROP AS
SELECT p.*
FROM tbl_permisos p
WHERE (p.modulo IN ('ventas', 'compras', 'inventario', 'productos', 'proveedores',
                    'clientes', 'caja', 'sucursales', 'reportes')
       OR p.codigo = 'modulos.acceso')
  AND NOT EXISTS (SELECT 1 FROM tbl_parametros_tipos x WHERE x.id_permiso = p.id);

INSERT INTO tbl_bitacora (accion, tabla, id_registro, datos_antes, datos_despues)
SELECT 'permiso_eliminado', 'tbl_permisos', e.id,
       jsonb_build_object('codigo', e.codigo, 'modulo', e.modulo, 'nombre', e.nombre,
                          'descripcion', e.descripcion, 'activo', e.activo,
                          'tipos', (SELECT jsonb_agg(ut.nombre ORDER BY ut.id)
                                    FROM tbl_permisos_perfiles pp
                                    JOIN tbl_usuarios_tipos ut ON ut.id = pp.id_usuario_tipo
                                    WHERE pp.id_permiso = e.id)),
       jsonb_build_object('origen', 'sql_07_migPermisos')
FROM tmp_eliminar e;

DELETE FROM tbl_permisos_perfiles WHERE id_permiso IN (SELECT id FROM tmp_eliminar);
DELETE FROM tbl_permisos_usuarios WHERE id_permiso IN (SELECT id FROM tmp_eliminar);
DELETE FROM tbl_permisos          WHERE id         IN (SELECT id FROM tmp_eliminar);

COMMIT;
