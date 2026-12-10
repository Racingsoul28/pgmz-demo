-- =============================================================================
-- PGMZ · 15 · MIGRACIÓN: controles fiscales de la facturación
-- Se puede ejecutar varias veces sin duplicar datos.
--
--   1. Un documento fiscal (factura, nota de crédito) no se emite si faltan la
--      razón social o el RTN del negocio: la factura saldría sin datos del emisor.
--   2. Plazo para anular una factura: parámetro facturacion_dias_anular
--      (0 = solo el mismo día de emisión). Pasado el plazo se corrige con una
--      devolución. Los tickets internos no tienen plazo.
-- =============================================================================

BEGIN;

-- -----------------------------------------------------------------------------
-- Parámetro: días para anular una factura
-- -----------------------------------------------------------------------------
INSERT INTO tbl_parametros (clave, valor, tipo_dato, id_parametro_tipo, nombre, descripcion)
SELECT 'facturacion_dias_anular', '0', 'numero', t.id, 'Días para anular una factura',
       '0 = solo el mismo día de emisión. Después, la factura se corrige con una devolución.'
FROM tbl_parametros_tipos t
WHERE t.titulo = 'Facturación'
ON CONFLICT (clave) DO NOTHING;

-- -----------------------------------------------------------------------------
-- 1. Siguiente número: un documento fiscal exige los datos del emisor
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
  SELECT * INTO v_tipo FROM tbl_documentos_tipos WHERE id = p_id_documento_tipo;

  IF v_tipo.es_fiscal AND (COALESCE(trim(fn_parametro('negocio_razon_social')), '') = ''
                           OR COALESCE(fn_parametro('negocio_rtn'), '') !~ '^\d{14}$') THEN
    RAISE EXCEPTION 'Para emitir "%" registre la razón social y el RTN del negocio en Parámetros → Negocio.', v_tipo.nombre;
  END IF;

  SELECT * INTO v_num FROM tbl_documentos_numeracion
  WHERE id_caja = p_id_caja AND id_documento_tipo = p_id_documento_tipo AND activo
  FOR UPDATE;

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
-- 2. Plazo para anular una factura (trigger aparte de fn_ventas_estado)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION fn_ventas_anulacion_plazo()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE
  v_dias  INT := fn_parametro_num('facturacion_dias_anular', 0);
BEGIN
  IF NOT EXISTS (SELECT 1 FROM tbl_documentos_tipos WHERE id = OLD.id_documento_tipo AND es_fiscal) THEN
    RETURN NEW;
  END IF;
  IF CURRENT_DATE - OLD.fecha::date > v_dias THEN
    IF v_dias = 0 THEN
      RAISE EXCEPTION 'La factura % es del %: una factura solo se anula el mismo día en que se emitió. Corríjala con una devolución.',
        OLD.numero_documento, to_char(OLD.fecha, 'DD/MM/YYYY');
    END IF;
    RAISE EXCEPTION 'La factura % es del %: una factura solo se anula dentro de % día(s) de emitida. Corríjala con una devolución.',
      OLD.numero_documento, to_char(OLD.fecha, 'DD/MM/YYYY'), v_dias;
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_ventas_anulacion_plazo ON tbl_ventas;
CREATE TRIGGER trg_ventas_anulacion_plazo
  BEFORE UPDATE OF estado ON tbl_ventas
  FOR EACH ROW
  WHEN (OLD.estado IN ('pagada', 'pendiente') AND NEW.estado = 'anulada')
  EXECUTE FUNCTION fn_ventas_anulacion_plazo();

COMMIT;
