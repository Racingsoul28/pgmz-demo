-- =============================================================================
-- PGMZ · 18 · MIGRACIÓN: nombre del sistema
-- Se puede ejecutar varias veces sin duplicar datos.
--
-- El nombre que aparece en el login, el menú, la pestaña del navegador y el
-- encabezado de los reportes era fijo en el frontend. Ahora es un parámetro
-- (grupo Negocio) que se cambia desde Configuración → Parámetros. Es distinto
-- del nombre del negocio (negocio_nombre), que va en las facturas.
-- Arranca con el nombre que se mostraba hasta ahora.
-- =============================================================================

BEGIN;

INSERT INTO tbl_parametros (clave, valor, tipo_dato, id_parametro_tipo, nombre, descripcion)
SELECT 'sistema_nombre', 'Pulpería Gomez', 'texto', t.id, 'Nombre del sistema',
       'Nombre que aparece en el inicio de sesión, el menú, la pestaña del navegador y los reportes'
FROM tbl_parametros_tipos t
WHERE t.titulo = 'Negocio'
ON CONFLICT (clave) DO NOTHING;

COMMIT;
