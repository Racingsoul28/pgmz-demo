-- =============================================================================
-- PGMZ · 11 · MIGRACIÓN: módulo Operación (inventario, compras, caja y ventas)
-- Se puede ejecutar varias veces sin duplicar datos.
--
-- 1. Productos que surte cada proveedor (tbl_productos_proveedores):
--    - Columna activo. Un producto con compras a ese proveedor no se quita de su
--      lista: solo se inactiva (así no se pierde su último costo). Uno sin compras
--      sí se puede quitar.
--    - Una relación inactiva no puede ser la del proveedor preferido.
--    - Recibir una compra vuelve a activar la relación (trigger: cuando cambia
--      ultima_compra o ultimo_costo).
--
-- 1c. Ajustes de inventario: anulación con motivo; las bajas no se recalculan.
-- 1d. Pagos a proveedores: quién anuló, cuándo y por qué.
-- 1e. Turnos de caja: un turno abierto por usuario y quién lo cerró.
-- 1f. Abonos de clientes: quién anuló, cuándo y por qué.
-- 1g. Traslados: fecha de creación y quién anuló, cuándo y por qué.
--
-- 2. Aplicativo Caja (operacion.acceso_caja) y las acciones de Operación, que
--    cuelgan de su aplicativo (jerarquía en sql_07_migPermisos.sql):
--    inventario.ver / kardex / ajustes / aplicar / configurar / traslados
--    compras.ver / crear / anular / pagos
--    caja.operar / movimientos / abonos / supervisar
--    ventas.ver / crear / credito / descuento / anular / devoluciones
--    sucursales.numeracion  (rangos de facturación del SAR)
--    Tipos que lo reciben (solo la primera vez, si el permiso no tiene ninguno),
--    junto con el acceso a su módulo y aplicativo.
--
-- No se permite vender sin un turno de caja abierto: lo exigen tbl_ventas
-- (id_caja_turno NOT NULL) y fn_ventas_estado (turno abierto al confirmar).
-- Los cambios de permisos quedan en tbl_bitacora con id_usuario NULL (sistema).
-- =============================================================================

BEGIN;

-- -----------------------------------------------------------------------------
-- 1. Productos que surte cada proveedor
-- -----------------------------------------------------------------------------
ALTER TABLE tbl_productos_proveedores ADD COLUMN IF NOT EXISTS activo BOOLEAN NOT NULL DEFAULT TRUE;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ck_productos_proveedores_preferido_activo') THEN
    ALTER TABLE tbl_productos_proveedores
      ADD CONSTRAINT ck_productos_proveedores_preferido_activo CHECK (activo OR NOT es_preferido);
  END IF;
END $$;

-- Una compra recibida (cambia el último costo o la fecha de la última compra) reactiva la relación.
CREATE OR REPLACE FUNCTION fn_productos_proveedores_reactivar()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF NOT NEW.activo
     AND (NEW.ultima_compra IS DISTINCT FROM OLD.ultima_compra OR NEW.ultimo_costo IS DISTINCT FROM OLD.ultimo_costo) THEN
    NEW.activo := TRUE;
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_productos_proveedores_reactivar ON tbl_productos_proveedores;
CREATE TRIGGER trg_productos_proveedores_reactivar
  BEFORE UPDATE ON tbl_productos_proveedores
  FOR EACH ROW EXECUTE FUNCTION fn_productos_proveedores_reactivar();

-- -----------------------------------------------------------------------------
-- 1b. Numeración: el mensaje apunta a donde se registra ahora (pantalla de la sucursal)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION fn_documentos_siguiente_numero(
  p_id_caja INT, p_id_documento_tipo INT,
  OUT id_numeracion INT, OUT correlativo BIGINT, OUT numero_documento TEXT)
LANGUAGE plpgsql AS $$
DECLARE
  v_num    tbl_documentos_numeracion%ROWTYPE;
  v_tipo   tbl_documentos_tipos%ROWTYPE;
  v_caja   tbl_cajas%ROWTYPE;
  v_estab  CHAR(3);
BEGIN
  SELECT * INTO v_num FROM tbl_documentos_numeracion
  WHERE id_caja = p_id_caja AND id_documento_tipo = p_id_documento_tipo AND activo
  FOR UPDATE;

  SELECT * INTO v_tipo FROM tbl_documentos_tipos WHERE id = p_id_documento_tipo;

  IF v_num.id IS NULL THEN
    RAISE EXCEPTION 'La caja no tiene numeración activa para "%". Regístrela en Sucursales → la sucursal → Cajas.', v_tipo.nombre;
  END IF;
  IF v_num.fecha_limite_emision IS NOT NULL AND v_num.fecha_limite_emision < CURRENT_DATE THEN
    RAISE EXCEPTION 'El CAI de "%" venció el %. Registre un nuevo rango autorizado.', v_tipo.nombre, to_char(v_num.fecha_limite_emision, 'DD/MM/YYYY');
  END IF;
  IF v_num.numero_actual >= v_num.rango_final THEN
    RAISE EXCEPTION 'Se agotó el rango autorizado de "%" (hasta %). Registre un nuevo rango.', v_tipo.nombre, v_num.rango_final;
  END IF;

  UPDATE tbl_documentos_numeracion SET numero_actual = numero_actual + 1 WHERE id = v_num.id;

  SELECT * INTO v_caja FROM tbl_cajas WHERE id = p_id_caja;
  SELECT codigo_establecimiento INTO v_estab FROM tbl_sucursales WHERE id = v_caja.id_sucursal;

  id_numeracion := v_num.id;
  correlativo   := v_num.numero_actual + 1;
  IF v_tipo.es_fiscal THEN
    numero_documento := v_estab || '-' || v_caja.punto_emision || '-' || v_tipo.codigo_sar || '-' || lpad(correlativo::TEXT, 8, '0');
  ELSE
    numero_documento := v_tipo.codigo || '-' || v_caja.punto_emision || '-' || lpad(correlativo::TEXT, 8, '0');
  END IF;
END $$;

-- -----------------------------------------------------------------------------
-- 1c. Ajustes de inventario
--   - Quién anuló, cuándo y por qué (como en compras y ventas).
--   - Mermas, daños y caducados dan de baja una CANTIDAD fija: al aplicar no se
--     recalcula la diferencia con la existencia del momento (en conteos, cargas
--     iniciales y correcciones sí, porque lo capturado es lo que hay).
--   - La reversa de un ajuste anulado la registra quien lo anula.
-- -----------------------------------------------------------------------------
ALTER TABLE tbl_inventario_ajustes ADD COLUMN IF NOT EXISTS anulado_por INT REFERENCES tbl_usuarios;
ALTER TABLE tbl_inventario_ajustes ADD COLUMN IF NOT EXISTS anulado_en TIMESTAMPTZ;
ALTER TABLE tbl_inventario_ajustes ADD COLUMN IF NOT EXISTS motivo_anulacion TEXT;
CREATE INDEX IF NOT EXISTS ix_inventario_ajustes_sucursal ON tbl_inventario_ajustes (id_sucursal, estado, fecha DESC);

CREATE OR REPLACE FUNCTION fn_inventario_ajustes_estado()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE
  v_det       RECORD;
  v_id_lote   BIGINT;
  v_codigo    TEXT;
BEGIN
  IF OLD.estado = NEW.estado THEN
    RETURN NEW;
  END IF;

  IF OLD.estado = 'borrador' AND NEW.estado = 'anulado' THEN
    NEW.anulado_en := NOW();
    RETURN NEW;
  END IF;

  IF OLD.estado = 'borrador' AND NEW.estado = 'aplicado' THEN
    IF NOT EXISTS (SELECT 1 FROM tbl_inventario_ajustes_det WHERE id_inventario_ajuste = NEW.id) THEN
      RAISE EXCEPTION 'El ajuste no tiene productos.';
    END IF;
    -- Conteos: se recalcula la diferencia con la existencia actual (pudo haber ventas
    -- entre la captura y la aplicación). Bajas (merma, daño, caducado): cantidad fija.
    IF NEW.motivo NOT IN ('merma', 'danado', 'caducado') THEN
      UPDATE tbl_inventario_ajustes_det SET existencia_fisica = existencia_fisica WHERE id_inventario_ajuste = NEW.id;
    END IF;

    FOR v_det IN
      SELECT * FROM tbl_inventario_ajustes_det
      WHERE id_inventario_ajuste = NEW.id AND diferencia <> 0 ORDER BY id
    LOOP
      v_id_lote := v_det.id_lote;
      IF v_id_lote IS NULL AND v_det.fecha_caducidad IS NOT NULL THEN
        v_id_lote := fn_inventario_lote_obtener(NEW.id_sucursal, v_det.id_producto, v_det.numero_lote,
                                                v_det.fecha_caducidad, v_det.costo_unitario);
      END IF;

      IF v_det.diferencia > 0 THEN
        v_codigo := CASE NEW.motivo WHEN 'inicial' THEN 'INICIAL' ELSE 'AJUSTE_ENT' END;
      ELSE
        v_codigo := CASE NEW.motivo WHEN 'caducado' THEN 'CADUCADO'
                                    WHEN 'merma'    THEN 'MERMA'
                                    WHEN 'danado'   THEN 'MERMA'
                                    ELSE 'AJUSTE_SAL' END;
      END IF;

      PERFORM fn_inventario_registrar(NEW.id_sucursal, v_det.id_producto, v_codigo, abs(v_det.diferencia),
                                      v_det.costo_unitario, v_id_lote, 'tbl_inventario_ajustes', NEW.id,
                                      v_det.id, NEW.aplicado_por, NEW.observacion);
    END LOOP;
    NEW.aplicado_en := NOW();
    RETURN NEW;
  END IF;

  IF OLD.estado = 'aplicado' AND NEW.estado = 'anulado' THEN
    IF NEW.motivo_anulacion IS NULL OR trim(NEW.motivo_anulacion) = '' THEN
      RAISE EXCEPTION 'Indique el motivo de la anulación.';
    END IF;
    PERFORM fn_inventario_revertir('tbl_inventario_ajustes', NEW.id, 'AJUSTE_ENT', 'AJUSTE_SAL',
                                   COALESCE(NEW.anulado_por, NEW.aplicado_por), 'Anulación del ajuste: ' || NEW.motivo_anulacion);
    NEW.anulado_en := NOW();
    RETURN NEW;
  END IF;

  RAISE EXCEPTION 'No se puede cambiar un ajuste de "%" a "%".', OLD.estado, NEW.estado;
END $$;

-- -----------------------------------------------------------------------------
-- 1d. Pagos a proveedores: quién anuló un pago, cuándo y por qué.
-- -----------------------------------------------------------------------------
ALTER TABLE tbl_proveedores_pagos
  ADD COLUMN IF NOT EXISTS anulado_por      INT REFERENCES tbl_usuarios(id),
  ADD COLUMN IF NOT EXISTS anulado_en       TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS motivo_anulacion TEXT;

CREATE INDEX IF NOT EXISTS ix_proveedores_pagos_proveedor ON tbl_proveedores_pagos (id_proveedor, fecha);

-- -----------------------------------------------------------------------------
-- 1e. Turnos de caja
--   - Un usuario atiende una sola caja a la vez (un turno abierto por usuario;
--     el de un turno abierto por caja ya existía).
--   - Quién cerró el turno (puede ser un supervisor que cierra el de otro).
-- -----------------------------------------------------------------------------
ALTER TABLE tbl_cajas_turnos ADD COLUMN IF NOT EXISTS cerrado_por INT REFERENCES tbl_usuarios(id);

CREATE UNIQUE INDEX IF NOT EXISTS ux_cajas_turnos_usuario_abierto ON tbl_cajas_turnos (id_usuario) WHERE estado = 'abierto';
CREATE INDEX IF NOT EXISTS ix_cajas_turnos_caja_fecha ON tbl_cajas_turnos (id_caja, fecha_apertura);
CREATE INDEX IF NOT EXISTS ix_cajas_movimientos_turno ON tbl_cajas_movimientos (id_caja_turno);
CREATE INDEX IF NOT EXISTS ix_proveedores_pagos_turno ON tbl_proveedores_pagos (id_caja_turno) WHERE id_caja_turno IS NOT NULL;

-- -----------------------------------------------------------------------------
-- 1f. Abonos de clientes: quién anuló un abono, cuándo y por qué.
-- -----------------------------------------------------------------------------
ALTER TABLE tbl_clientes_abonos
  ADD COLUMN IF NOT EXISTS anulado_por      INT REFERENCES tbl_usuarios(id),
  ADD COLUMN IF NOT EXISTS anulado_en       TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS motivo_anulacion TEXT;

CREATE INDEX IF NOT EXISTS ix_clientes_abonos_turno ON tbl_clientes_abonos (id_caja_turno) WHERE id_caja_turno IS NOT NULL;
CREATE INDEX IF NOT EXISTS ix_clientes_abonos_cliente ON tbl_clientes_abonos (id_cliente, fecha);

-- -----------------------------------------------------------------------------
-- 1g. Traslados entre sucursales: cuándo se creó el borrador y quién anuló,
--     cuándo y por qué. Anular uno enviado (antes de recibirlo) regresa la
--     mercadería al origen; el kardex queda a nombre de quien anuló.
-- -----------------------------------------------------------------------------
ALTER TABLE tbl_inventario_traslados
  ADD COLUMN IF NOT EXISTS creado_en        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  ADD COLUMN IF NOT EXISTS anulado_por      INT REFERENCES tbl_usuarios(id),
  ADD COLUMN IF NOT EXISTS anulado_en       TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS motivo_anulacion TEXT;

CREATE INDEX IF NOT EXISTS ix_traslados_origen ON tbl_inventario_traslados (id_sucursal_origen, estado);
CREATE INDEX IF NOT EXISTS ix_traslados_destino ON tbl_inventario_traslados (id_sucursal_destino, estado);

CREATE OR REPLACE FUNCTION fn_inventario_traslados_estado()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE
  v_det    RECORD;
  v_mov    RECORD;
  v_costo  NUMERIC(14,4);
  v_lote   tbl_inventario_lotes%ROWTYPE;
  v_id_lote BIGINT;
BEGIN
  IF OLD.estado = NEW.estado THEN
    RETURN NEW;
  END IF;

  IF OLD.estado = 'borrador' AND NEW.estado = 'anulado' THEN
    NEW.anulado_en := NOW();
    RETURN NEW;
  END IF;

  -- borrador → enviado: sale de la sucursal origen
  IF OLD.estado = 'borrador' AND NEW.estado = 'enviado' THEN
    IF NOT EXISTS (SELECT 1 FROM tbl_inventario_traslados_det WHERE id_inventario_traslado = NEW.id) THEN
      RAISE EXCEPTION 'El traslado no tiene productos.';
    END IF;
    FOR v_det IN SELECT * FROM tbl_inventario_traslados_det WHERE id_inventario_traslado = NEW.id ORDER BY id LOOP
      v_costo := fn_inventario_salida_fefo(NEW.id_sucursal_origen, v_det.id_producto, v_det.cantidad_enviada,
                                           'TRASLADO_SAL', 'tbl_inventario_traslados', NEW.id, v_det.id,
                                           NEW.enviado_por, v_det.id_lote_origen);
      UPDATE tbl_inventario_traslados_det SET costo_unitario = v_costo WHERE id = v_det.id;
    END LOOP;
    NEW.fecha_envio := NOW();
    RETURN NEW;
  END IF;

  -- enviado → recibido: entra a la sucursal destino, con los mismos lotes
  IF OLD.estado = 'enviado' AND NEW.estado = 'recibido' THEN
    IF EXISTS (SELECT 1 FROM tbl_inventario_traslados_det
               WHERE id_inventario_traslado = NEW.id
                 AND COALESCE(cantidad_recibida, cantidad_enviada) <> cantidad_enviada) THEN
      RAISE EXCEPTION 'Hay diferencias entre lo enviado y lo recibido: reciba lo enviado y registre la diferencia con un ajuste.';
    END IF;
    UPDATE tbl_inventario_traslados_det SET cantidad_recibida = cantidad_enviada
    WHERE id_inventario_traslado = NEW.id AND cantidad_recibida IS NULL;

    FOR v_mov IN
      SELECT m.* FROM tbl_inventario_movimientos m
      WHERE m.origen_tabla = 'tbl_inventario_traslados' AND m.origen_id = NEW.id
        AND m.id_movimiento_tipo = fn_inventario_tipo('TRASLADO_SAL')
      ORDER BY m.id
    LOOP
      v_id_lote := NULL;
      IF v_mov.id_lote IS NOT NULL THEN
        SELECT * INTO v_lote FROM tbl_inventario_lotes WHERE id = v_mov.id_lote;
        v_id_lote := fn_inventario_lote_obtener(NEW.id_sucursal_destino, v_mov.id_producto, v_lote.numero_lote,
                                                v_lote.fecha_caducidad, v_mov.costo_unitario);
      END IF;
      PERFORM fn_inventario_registrar(NEW.id_sucursal_destino, v_mov.id_producto, 'TRASLADO_ENT', v_mov.cantidad,
                                      v_mov.costo_unitario, v_id_lote, 'tbl_inventario_traslados', NEW.id,
                                      v_mov.origen_det_id, NEW.recibido_por);
    END LOOP;
    NEW.fecha_recepcion := NOW();
    RETURN NEW;
  END IF;

  -- enviado → anulado: regresa a la sucursal origen
  IF OLD.estado = 'enviado' AND NEW.estado = 'anulado' THEN
    PERFORM fn_inventario_revertir('tbl_inventario_traslados', NEW.id, 'TRASLADO_ENT', 'TRASLADO_SAL',
                                   COALESCE(NEW.anulado_por, NEW.enviado_por), 'Anulación de traslado');
    NEW.anulado_en := NOW();
    RETURN NEW;
  END IF;

  RAISE EXCEPTION 'No se puede cambiar un traslado de "%" a "%".', OLD.estado, NEW.estado;
END $$;

-- -----------------------------------------------------------------------------
-- 2. Permisos de Operación
-- -----------------------------------------------------------------------------
CREATE TEMP TABLE tmp_permisos (
  codigo      VARCHAR(60) PRIMARY KEY,
  modulo      VARCHAR(40) NOT NULL,
  nombre      VARCHAR(120) NOT NULL,
  descripcion TEXT,
  tipos       TEXT[] NOT NULL  -- tipos que lo reciben si el permiso aún no tiene ninguno
) ON COMMIT DROP;

INSERT INTO tmp_permisos (codigo, modulo, nombre, descripcion, tipos) VALUES
  -- Aplicativo nuevo
  ('operacion.acceso_caja',  'operacion',  'Acceso a caja',
   'Acceso al aplicativo de caja',                                          '{Administrador,Supervisor,Cajero}'),
  -- Inventario
  ('inventario.ver',         'inventario', 'Ver existencias',
   'Consultar existencias, lotes y fechas de caducidad de la sucursal',     '{Administrador,Supervisor,Bodeguero,Cajero}'),
  ('inventario.kardex',      'inventario', 'Ver el kardex',
   'Consultar las entradas y salidas de cada producto',                     '{Administrador,Supervisor,Bodeguero}'),
  ('inventario.ajustes',     'inventario', 'Registrar ajustes',
   'Preparar conteos físicos, mermas, bajas por caducidad y la carga de existencias iniciales', '{Administrador,Supervisor,Bodeguero}'),
  ('inventario.aplicar',     'inventario', 'Aplicar y anular ajustes',
   'Aplicar los ajustes preparados (cambian las existencias) y anular los borradores', '{Administrador,Supervisor}'),
  ('inventario.configurar',  'inventario', 'Configurar mínimos y ubicación',
   'Cambiar la existencia mínima, la máxima y la ubicación de cada producto en la sucursal', '{Administrador,Supervisor,Bodeguero}'),
  ('inventario.traslados',   'inventario', 'Registrar traslados',
   'Enviar y recibir mercadería entre sucursales',                          '{Administrador,Supervisor,Bodeguero}'),
  -- Compras
  ('compras.ver',            'compras',    'Ver compras',
   'Consultar las compras a proveedores y sus pagos',                       '{Administrador,Supervisor,Bodeguero}'),
  ('compras.crear',          'compras',    'Registrar compras',
   'Registrar y recibir la mercadería que llega de los proveedores',        '{Administrador,Supervisor,Bodeguero}'),
  ('compras.anular',         'compras',    'Anular compras',
   'Anular compras recibidas (retira la mercadería del inventario)',         '{Administrador,Supervisor}'),
  ('compras.pagos',          'compras',    'Pagar a proveedores',
   'Registrar y anular pagos de compras al crédito',                        '{Administrador,Supervisor}'),
  -- Caja
  ('caja.operar',            'caja',       'Abrir y cerrar su turno',
   'Abrir su turno de caja con el fondo inicial y cerrarlo con el efectivo contado', '{Administrador,Supervisor,Cajero}'),
  ('caja.movimientos',       'caja',       'Entradas y salidas de efectivo',
   'Registrar retiros, gastos menores e ingresos de efectivo en su turno',   '{Administrador,Supervisor,Cajero}'),
  ('caja.abonos',            'caja',       'Cobrar créditos',
   'Recibir abonos de clientes a sus ventas al crédito',                    '{Administrador,Supervisor,Cajero}'),
  ('caja.supervisar',        'caja',       'Supervisar turnos',
   'Ver los turnos de todos los cajeros y cerrar los que quedaron abiertos', '{Administrador,Supervisor}'),
  -- Ventas
  ('ventas.ver',             'ventas',     'Ver ventas',
   'Consultar las ventas y reimprimir tickets y facturas',                  '{Administrador,Supervisor,Cajero}'),
  ('ventas.crear',           'ventas',     'Vender',
   'Registrar ventas en caja (exige un turno abierto)',                     '{Administrador,Supervisor,Cajero}'),
  ('ventas.credito',         'ventas',     'Vender al crédito',
   'Vender al crédito a clientes autorizados, dentro de su límite',          '{Administrador,Supervisor,Cajero}'),
  ('ventas.descuento',       'ventas',     'Aplicar descuentos',
   'Aplicar descuentos a las líneas de una venta',                          '{Administrador,Supervisor}'),
  ('ventas.anular',          'ventas',     'Anular ventas',
   'Anular ventas confirmadas (la mercadería regresa al inventario)',        '{Administrador,Supervisor}'),
  ('ventas.devoluciones',    'ventas',     'Registrar devoluciones',
   'Registrar devoluciones de clientes',                                    '{Administrador,Supervisor}'),
  -- Sucursales
  ('sucursales.numeracion',  'sucursales', 'Administrar la numeración de documentos',
   'Registrar los rangos autorizados por el SAR (CAI) y la numeración de tickets de cada caja', '{Administrador}');

-- Descripción de sucursales.editar: ahora incluye las cajas.
INSERT INTO tmp_permisos (codigo, modulo, nombre, descripcion, tipos)
SELECT codigo, modulo, 'Crear y editar sucursales y cajas', 'Agregar y editar sucursales y sus cajas, activarlas o desactivarlas', '{Administrador}'
FROM tbl_permisos WHERE codigo = 'sucursales.editar';

WITH nuevos AS (
  INSERT INTO tbl_permisos (codigo, modulo, nombre, descripcion)
  SELECT codigo, modulo, nombre, descripcion FROM tmp_permisos
  ON CONFLICT (codigo) DO NOTHING
  RETURNING id, codigo, modulo, nombre, descripcion
)
INSERT INTO tbl_bitacora (accion, tabla, id_registro, datos_despues)
SELECT 'permiso_creado', 'tbl_permisos', id,
       jsonb_build_object('codigo', codigo, 'modulo', modulo, 'nombre', nombre, 'descripcion', descripcion,
                          'origen', 'sql_11_migOperacion')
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
                          'origen', 'sql_11_migOperacion')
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
