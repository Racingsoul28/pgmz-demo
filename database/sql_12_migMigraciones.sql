-- =============================================================================
-- PGMZ · 12 · MIGRACIÓN: registro de migraciones aplicadas
-- Se puede ejecutar varias veces.
--
-- tbl_migraciones guarda qué scripts sql_NN_mig*.sql ya se aplicaron a la base,
-- para que database/scripts/scr_migrar.sh aplique solo los que faltan.
--   archivo      nombre del script (sql_11_migOperacion.sql)
--   sha256       huella del archivo al aplicarlo: si después cambia, el
--                migrador avisa (una migración aplicada no se debe editar)
--   origen       'instalacion' = la ejecutó Docker al crear la base
--                (lo registra sql_99_registrarMigraciones.sh)
--                'migrador'    = la aplicó scr_migrar.sh en una base existente
-- =============================================================================

BEGIN;

CREATE TABLE IF NOT EXISTS tbl_migraciones (
  archivo      VARCHAR(120) PRIMARY KEY,
  sha256       CHAR(64),
  origen       VARCHAR(12) NOT NULL DEFAULT 'migrador'
               CHECK (origen IN ('instalacion', 'migrador')),
  aplicado_en  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE tbl_migraciones IS
  'Scripts de migración (database/init/sql_NN_mig*.sql) ya aplicados a esta base';

COMMIT;
