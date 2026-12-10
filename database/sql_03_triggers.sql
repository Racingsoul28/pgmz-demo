-- =============================================================================
-- PGMZ · 03 · TRIGGERS
-- Convención: trg_<tabla sin "tbl_">_<accion>. La lógica está en sql_02_funciones.sql
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 5.9 actualizado_en automático en todas las tablas que lo tienen
-- -----------------------------------------------------------------------------
DO $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN
    SELECT table_name FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name LIKE 'tbl\_%' AND column_name = 'actualizado_en'
      AND table_name <> 'tbl_inventario'   -- la actualiza el kardex
  LOOP
    EXECUTE format('CREATE TRIGGER %I BEFORE UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION fn_actualizar_fecha()',
                   'trg_' || substr(r.table_name, 5) || '_actualizado', r.table_name);
  END LOOP;
END $$;

-- -----------------------------------------------------------------------------
-- 5.1 Kardex
-- -----------------------------------------------------------------------------
CREATE TRIGGER trg_inventario_movimientos_aplicar
  BEFORE INSERT ON tbl_inventario_movimientos
  FOR EACH ROW EXECUTE FUNCTION fn_inventario_aplicar_movimiento();

CREATE TRIGGER trg_inventario_movimientos_bloquear
  BEFORE UPDATE OR DELETE ON tbl_inventario_movimientos
  FOR EACH ROW EXECUTE FUNCTION fn_bloquear_modificacion();

CREATE TRIGGER trg_bitacora_bloquear
  BEFORE UPDATE OR DELETE ON tbl_bitacora
  FOR EACH ROW EXECUTE FUNCTION fn_bloquear_modificacion();

-- -----------------------------------------------------------------------------
-- 5.3 Ventas
-- -----------------------------------------------------------------------------
CREATE TRIGGER trg_ventas_det_calcular
  BEFORE INSERT OR UPDATE OR DELETE ON tbl_ventas_det
  FOR EACH ROW EXECUTE FUNCTION fn_ventas_det_calcular();

CREATE TRIGGER trg_ventas_pagos_validar
  BEFORE INSERT OR UPDATE OR DELETE ON tbl_ventas_pagos
  FOR EACH ROW EXECUTE FUNCTION fn_ventas_pagos_validar();

CREATE TRIGGER trg_ventas_estado
  BEFORE UPDATE OF estado ON tbl_ventas
  FOR EACH ROW EXECUTE FUNCTION fn_ventas_estado();

CREATE TRIGGER trg_ventas_exonerada_recalcular
  AFTER UPDATE OF es_exonerada ON tbl_ventas
  FOR EACH ROW WHEN (OLD.es_exonerada IS DISTINCT FROM NEW.es_exonerada AND NEW.estado = 'en_proceso')
  EXECUTE FUNCTION fn_ventas_exonerada_recalcular();

CREATE TRIGGER trg_ventas_bloquear_borrado
  BEFORE DELETE ON tbl_ventas
  FOR EACH ROW EXECUTE FUNCTION fn_documentos_bloquear_borrado('en_proceso');

-- Devoluciones
CREATE TRIGGER trg_ventas_devoluciones_det_validar
  BEFORE INSERT OR UPDATE OR DELETE ON tbl_ventas_devoluciones_det
  FOR EACH ROW EXECUTE FUNCTION fn_ventas_devoluciones_det_validar();

CREATE TRIGGER trg_ventas_devoluciones_estado
  BEFORE UPDATE OF estado ON tbl_ventas_devoluciones
  FOR EACH ROW EXECUTE FUNCTION fn_ventas_devoluciones_estado();

CREATE TRIGGER trg_ventas_devoluciones_saldo
  AFTER UPDATE OF estado ON tbl_ventas_devoluciones
  FOR EACH ROW WHEN (NEW.estado = 'aplicada' AND NEW.forma_reembolso = 'abono_credito')
  EXECUTE FUNCTION fn_ventas_devoluciones_saldo();

CREATE TRIGGER trg_ventas_devoluciones_bloquear_borrado
  BEFORE DELETE ON tbl_ventas_devoluciones
  FOR EACH ROW EXECUTE FUNCTION fn_documentos_bloquear_borrado('borrador');

-- -----------------------------------------------------------------------------
-- 5.4 Compras
-- -----------------------------------------------------------------------------
CREATE TRIGGER trg_compras_det_calcular
  BEFORE INSERT OR UPDATE OR DELETE ON tbl_compras_det
  FOR EACH ROW EXECUTE FUNCTION fn_compras_det_calcular();

CREATE TRIGGER trg_compras_estado
  BEFORE UPDATE OF estado ON tbl_compras
  FOR EACH ROW EXECUTE FUNCTION fn_compras_estado();

CREATE TRIGGER trg_compras_bloquear_borrado
  BEFORE DELETE ON tbl_compras
  FOR EACH ROW EXECUTE FUNCTION fn_documentos_bloquear_borrado('borrador');

-- -----------------------------------------------------------------------------
-- 5.5 Ajustes y traslados
-- -----------------------------------------------------------------------------
CREATE TRIGGER trg_inventario_ajustes_det_calcular
  BEFORE INSERT OR UPDATE OR DELETE ON tbl_inventario_ajustes_det
  FOR EACH ROW EXECUTE FUNCTION fn_inventario_ajustes_det_calcular();

CREATE TRIGGER trg_inventario_ajustes_estado
  BEFORE UPDATE OF estado ON tbl_inventario_ajustes
  FOR EACH ROW EXECUTE FUNCTION fn_inventario_ajustes_estado();

CREATE TRIGGER trg_inventario_ajustes_bloquear_borrado
  BEFORE DELETE ON tbl_inventario_ajustes
  FOR EACH ROW EXECUTE FUNCTION fn_documentos_bloquear_borrado('borrador');

CREATE TRIGGER trg_inventario_traslados_det_validar
  BEFORE INSERT OR UPDATE OR DELETE ON tbl_inventario_traslados_det
  FOR EACH ROW EXECUTE FUNCTION fn_inventario_traslados_det_validar();

CREATE TRIGGER trg_inventario_traslados_estado
  BEFORE UPDATE OF estado ON tbl_inventario_traslados
  FOR EACH ROW EXECUTE FUNCTION fn_inventario_traslados_estado();

CREATE TRIGGER trg_inventario_traslados_bloquear_borrado
  BEFORE DELETE ON tbl_inventario_traslados
  FOR EACH ROW EXECUTE FUNCTION fn_documentos_bloquear_borrado('borrador');

-- -----------------------------------------------------------------------------
-- 5.6 Saldos de crédito
-- -----------------------------------------------------------------------------
CREATE TRIGGER trg_clientes_abonos_validar
  BEFORE INSERT OR UPDATE ON tbl_clientes_abonos
  FOR EACH ROW EXECUTE FUNCTION fn_clientes_abonos_validar();

CREATE TRIGGER trg_clientes_abonos_saldo
  AFTER INSERT OR UPDATE OF anulado ON tbl_clientes_abonos
  FOR EACH ROW EXECUTE FUNCTION fn_clientes_abonos_saldo();

CREATE TRIGGER trg_proveedores_pagos_validar
  BEFORE INSERT OR UPDATE ON tbl_proveedores_pagos
  FOR EACH ROW EXECUTE FUNCTION fn_proveedores_pagos_validar();

CREATE TRIGGER trg_proveedores_pagos_saldo
  AFTER INSERT OR UPDATE OF anulado ON tbl_proveedores_pagos
  FOR EACH ROW EXECUTE FUNCTION fn_proveedores_pagos_saldo();

-- -----------------------------------------------------------------------------
-- 5.7 Precios
-- -----------------------------------------------------------------------------
CREATE TRIGGER trg_productos_precios_vigencia
  BEFORE INSERT ON tbl_productos_precios
  FOR EACH ROW EXECUTE FUNCTION fn_productos_precios_vigencia();

-- -----------------------------------------------------------------------------
-- 5.8 Usuarios
-- -----------------------------------------------------------------------------
CREATE TRIGGER trg_usuarios_revocar_sesiones
  AFTER UPDATE OF hash_contrasena, activo ON tbl_usuarios
  FOR EACH ROW EXECUTE FUNCTION fn_usuarios_revocar_sesiones();

-- -----------------------------------------------------------------------------
-- Caja
-- -----------------------------------------------------------------------------
CREATE TRIGGER trg_cajas_turnos_estado
  BEFORE UPDATE OF estado ON tbl_cajas_turnos
  FOR EACH ROW EXECUTE FUNCTION fn_cajas_turnos_estado();

CREATE TRIGGER trg_cajas_movimientos_validar
  BEFORE INSERT ON tbl_cajas_movimientos
  FOR EACH ROW EXECUTE FUNCTION fn_cajas_movimientos_validar();
