-- =============================================================================
-- PGMZ · 06 · MIGRACIÓN: tiempos de sesión y bloqueo
-- Se puede ejecutar varias veces sin duplicar datos.
--   seguridad_minutos_inactividad: la sesión vence tras estos minutos sin actividad
--                                  (cada petición la renueva).
--   seguridad_duracion_sesion_horas: límite máximo de una sesión aunque tenga actividad.
--   seguridad_minutos_bloqueo: tiempo de bloqueo tras agotar los intentos fallidos.
-- =============================================================================
INSERT INTO tbl_parametros (clave, valor, tipo_dato, id_parametro_tipo, nombre, descripcion)
SELECT v.clave, v.valor, 'numero', t.id, v.nombre, v.descripcion
FROM (VALUES
  ('seguridad_minutos_inactividad', '5',  'Minutos de inactividad',
   'La sesión se cierra tras estos minutos sin actividad'),
  ('seguridad_minutos_bloqueo',     '15', 'Minutos de bloqueo',
   'Tiempo que el usuario queda bloqueado al agotar los intentos fallidos')
) AS v (clave, valor, nombre, descripcion)
JOIN tbl_parametros_tipos t ON t.titulo = 'Seguridad'
ON CONFLICT (clave) DO NOTHING;

UPDATE tbl_parametros
SET nombre = 'Duración máxima de la sesión (horas)',
    descripcion = 'Límite de una sesión aunque tenga actividad; después hay que volver a iniciar sesión'
WHERE clave = 'seguridad_duracion_sesion_horas';
