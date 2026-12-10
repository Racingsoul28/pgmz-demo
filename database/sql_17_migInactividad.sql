-- =============================================================================
-- PGMZ · 17 · MIGRACIÓN: 60 minutos de inactividad por omisión
-- Se puede ejecutar varias veces sin duplicar datos.
--
-- sql_06 creó seguridad_minutos_inactividad con 5 minutos: muy poco para un
-- cajero que atiende sin tocar el sistema. Se decidió 60 para todos. Solo se
-- cambia si sigue en el valor de fábrica (5): si el negocio ya eligió otro
-- valor desde Configuración, se respeta.
-- =============================================================================

BEGIN;

UPDATE tbl_parametros
SET valor = '60'
WHERE clave = 'seguridad_minutos_inactividad'
  AND valor = '5';

COMMIT;
