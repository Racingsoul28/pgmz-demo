-- =============================================================================
-- PGMZ · 16 · MIGRACIÓN: nota de crédito al devolver sobre una factura
-- Se puede ejecutar varias veces sin duplicar datos.
--
--   Una devolución de una venta con documento fiscal (factura) se numera como
--   NOTA DE CRÉDITO con el rango y CAI de la caja (tipo de documento 'NC'):
--   número, desglose exento / exonerado / gravados / ISV y la factura que modifica.
--   Si la caja no tiene un rango vigente de notas de crédito (o faltan la razón
--   social o el RTN del negocio), la devolución no se registra.
--   Las devoluciones de tickets internos siguen igual (comprobante DV-000000).
--
--   La nota de crédito se guarda en la misma devolución (no en tbl_ventas): así no
--   pasa por los triggers de la venta, que descontarían inventario otra vez.
--   El libro de ventas (vw_ventas_libro_fiscal) la incluye restando.
-- =============================================================================

BEGIN;

-- -----------------------------------------------------------------------------
-- Columnas de la nota de crédito
-- -----------------------------------------------------------------------------
ALTER TABLE tbl_ventas_devoluciones
  ADD COLUMN IF NOT EXISTS id_documento_numeracion INT REFERENCES tbl_documentos_numeracion,
  ADD COLUMN IF NOT EXISTS correlativo             BIGINT,
  ADD COLUMN IF NOT EXISTS numero_documento        VARCHAR(25),
  ADD COLUMN IF NOT EXISTS importe_exento          NUMERIC(14,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS importe_exonerado       NUMERIC(14,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS importe_gravado_15      NUMERIC(14,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS importe_gravado_18      NUMERIC(14,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS isv_15                  NUMERIC(14,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS isv_18                  NUMERIC(14,2) NOT NULL DEFAULT 0;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ux_ventas_devoluciones_correlativo') THEN
    ALTER TABLE tbl_ventas_devoluciones
      ADD CONSTRAINT ux_ventas_devoluciones_correlativo UNIQUE (id_documento_numeracion, correlativo);
  END IF;
END $$;

-- ISV de cada línea devuelta (proporcional a lo cobrado en la venta)
ALTER TABLE tbl_ventas_devoluciones_det
  ADD COLUMN IF NOT EXISTS impuesto NUMERIC(14,2) NOT NULL DEFAULT 0;

-- -----------------------------------------------------------------------------
-- Detalle: además del total, calcula el ISV de la línea
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION fn_ventas_devoluciones_det_validar()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE
  v_dev  tbl_ventas_devoluciones%ROWTYPE;
  v_vdet tbl_ventas_det%ROWTYPE;
BEGIN
  SELECT * INTO v_dev FROM tbl_ventas_devoluciones
  WHERE id = CASE WHEN TG_OP = 'DELETE' THEN OLD.id_venta_devolucion ELSE NEW.id_venta_devolucion END;
  IF v_dev.estado <> 'borrador' THEN
    RAISE EXCEPTION 'La devolución ya fue %; no se puede modificar.', v_dev.estado;
  END IF;
  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;

  SELECT * INTO v_vdet FROM tbl_ventas_det WHERE id = NEW.id_venta_det;
  IF v_vdet.id_venta <> v_dev.id_venta THEN
    RAISE EXCEPTION 'La línea no pertenece a la venta de la devolución.';
  END IF;
  NEW.total    := round(v_vdet.total / v_vdet.cantidad * NEW.cantidad, 2);
  NEW.impuesto := round(v_vdet.impuesto / v_vdet.cantidad * NEW.cantidad, 2);
  RETURN NEW;
END $$;

-- -----------------------------------------------------------------------------
-- Al aplicar la devolución de una factura: número de nota de crédito y desglose.
-- Corre después de trg_ventas_devoluciones_estado (los BEFORE van en orden
-- alfabético), que ya validó la devolución y calculó NEW.total.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION fn_ventas_devoluciones_nota_credito()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE
  v_venta  tbl_ventas%ROWTYPE;
  v_nc     INT;
  v_caja   INT;
  v_num    RECORD;
BEGIN
  SELECT * INTO v_venta FROM tbl_ventas WHERE id = NEW.id_venta;
  IF NOT EXISTS (SELECT 1 FROM tbl_documentos_tipos WHERE id = v_venta.id_documento_tipo AND es_fiscal) THEN
    RETURN NEW;  -- ticket interno: comprobante de devolución sin valor fiscal
  END IF;

  SELECT id INTO v_nc FROM tbl_documentos_tipos WHERE codigo = 'NC';
  IF v_nc IS NULL THEN
    RAISE EXCEPTION 'No está registrado el tipo de documento «Nota de crédito» (código NC).';
  END IF;

  -- La caja del turno donde se hace la devolución; si no hay turno (abono al crédito), la de la venta
  SELECT t.id_caja INTO v_caja FROM tbl_cajas_turnos t WHERE t.id = COALESCE(NEW.id_caja_turno, v_venta.id_caja_turno);

  SELECT * INTO v_num FROM fn_documentos_siguiente_numero(v_caja, v_nc);
  NEW.id_documento_numeracion := v_num.id_numeracion;
  NEW.correlativo             := v_num.correlativo;
  NEW.numero_documento        := v_num.numero_documento;

  -- Mismo desglose que la factura (fn_ventas_estado), sobre lo devuelto
  SELECT
    COALESCE(sum(dd.total - dd.impuesto) FILTER (WHERE vd.porcentaje_impuesto = 0 AND NOT v_venta.es_exonerada), 0),
    COALESCE(sum(dd.total) FILTER (WHERE v_venta.es_exonerada), 0),
    COALESCE(sum(dd.total - dd.impuesto) FILTER (WHERE vd.porcentaje_impuesto = 15), 0),
    COALESCE(sum(dd.total - dd.impuesto) FILTER (WHERE vd.porcentaje_impuesto = 18), 0),
    COALESCE(sum(dd.impuesto) FILTER (WHERE vd.porcentaje_impuesto = 15), 0),
    COALESCE(sum(dd.impuesto) FILTER (WHERE vd.porcentaje_impuesto = 18), 0)
  INTO NEW.importe_exento, NEW.importe_exonerado, NEW.importe_gravado_15, NEW.importe_gravado_18,
       NEW.isv_15, NEW.isv_18
  FROM tbl_ventas_devoluciones_det dd
  JOIN tbl_ventas_det vd ON vd.id = dd.id_venta_det
  WHERE dd.id_venta_devolucion = NEW.id;

  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_ventas_devoluciones_nota_credito ON tbl_ventas_devoluciones;
CREATE TRIGGER trg_ventas_devoluciones_nota_credito
  BEFORE UPDATE OF estado ON tbl_ventas_devoluciones
  FOR EACH ROW
  WHEN (OLD.estado = 'borrador' AND NEW.estado = 'aplicada')
  EXECUTE FUNCTION fn_ventas_devoluciones_nota_credito();

-- -----------------------------------------------------------------------------
-- Libro de ventas: facturas + notas de crédito (restando).
-- documento_modificado: la factura que modifica la nota de crédito.
-- -----------------------------------------------------------------------------
DROP VIEW IF EXISTS vw_ventas_libro_fiscal;
CREATE VIEW vw_ventas_libro_fiscal AS
SELECT
  v.fecha::DATE                                             AS fecha,
  v.id_sucursal,
  s.nombre                                                  AS sucursal,
  dt.nombre                                                 AS documento,
  v.numero_documento,
  n.cai,
  COALESCE(v.nombre_cliente, cl.nombre)                     AS cliente,
  COALESCE(v.rtn_cliente, cl.rtn)                           AS rtn_cliente,
  v.estado,
  CASE WHEN v.estado = 'anulada' THEN 0 ELSE round(v.importe_exento * v.tasa_cambio, 2) END     AS importe_exento,
  CASE WHEN v.estado = 'anulada' THEN 0 ELSE round(v.importe_exonerado * v.tasa_cambio, 2) END  AS importe_exonerado,
  CASE WHEN v.estado = 'anulada' THEN 0 ELSE round(v.importe_gravado_15 * v.tasa_cambio, 2) END AS importe_gravado_15,
  CASE WHEN v.estado = 'anulada' THEN 0 ELSE round(v.importe_gravado_18 * v.tasa_cambio, 2) END AS importe_gravado_18,
  CASE WHEN v.estado = 'anulada' THEN 0 ELSE round(v.isv_15 * v.tasa_cambio, 2) END             AS isv_15,
  CASE WHEN v.estado = 'anulada' THEN 0 ELSE round(v.isv_18 * v.tasa_cambio, 2) END             AS isv_18,
  CASE WHEN v.estado = 'anulada' THEN 0 ELSE round(v.total * v.tasa_cambio, 2) END              AS total,
  v.orden_compra_exenta,
  v.constancia_exonerado,
  v.registro_sag,
  NULL::VARCHAR(25)                                         AS documento_modificado
FROM tbl_ventas v
JOIN tbl_documentos_tipos dt ON dt.id = v.id_documento_tipo AND dt.es_fiscal
JOIN tbl_sucursales s        ON s.id = v.id_sucursal
JOIN tbl_clientes cl         ON cl.id = v.id_cliente
LEFT JOIN tbl_documentos_numeracion n ON n.id = v.id_documento_numeracion
WHERE v.numero_documento IS NOT NULL
UNION ALL
SELECT
  d.fecha::DATE,
  d.id_sucursal,
  s.nombre,
  dt.nombre,
  d.numero_documento,
  n.cai,
  COALESCE(v.nombre_cliente, cl.nombre),
  COALESCE(v.rtn_cliente, cl.rtn),
  d.estado,
  -round(d.importe_exento * v.tasa_cambio, 2),
  -round(d.importe_exonerado * v.tasa_cambio, 2),
  -round(d.importe_gravado_15 * v.tasa_cambio, 2),
  -round(d.importe_gravado_18 * v.tasa_cambio, 2),
  -round(d.isv_15 * v.tasa_cambio, 2),
  -round(d.isv_18 * v.tasa_cambio, 2),
  -round(d.total * v.tasa_cambio, 2),
  v.orden_compra_exenta,
  v.constancia_exonerado,
  v.registro_sag,
  v.numero_documento
FROM tbl_ventas_devoluciones d
JOIN tbl_ventas v                     ON v.id = d.id_venta
JOIN tbl_documentos_numeracion n      ON n.id = d.id_documento_numeracion
JOIN tbl_documentos_tipos dt          ON dt.id = n.id_documento_tipo
JOIN tbl_sucursales s                 ON s.id = d.id_sucursal
JOIN tbl_clientes cl                  ON cl.id = v.id_cliente
WHERE d.estado = 'aplicada' AND d.numero_documento IS NOT NULL;

COMMIT;
