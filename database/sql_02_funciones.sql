-- =============================================================================
-- PGMZ · 02 · FUNCIONES
-- Lógica de negocio que usan los triggers (sql_03_triggers.sql).
-- Convención: fn_<area>_<accion>. Los mensajes de error están en español
-- porque el backend los mostrará al usuario.
-- =============================================================================

-- =============================================================================
-- AYUDANTES GENERALES
-- =============================================================================

-- Valor de un parámetro (texto). NULL si no existe.
CREATE OR REPLACE FUNCTION fn_parametro(p_clave TEXT)
RETURNS TEXT LANGUAGE sql STABLE AS $$
  SELECT valor FROM tbl_parametros WHERE clave = p_clave;
$$;

CREATE OR REPLACE FUNCTION fn_parametro_bool(p_clave TEXT)
RETURNS BOOLEAN LANGUAGE sql STABLE AS $$
  SELECT COALESCE(lower(fn_parametro(p_clave)) IN ('true', '1', 'si', 'sí'), FALSE);
$$;

CREATE OR REPLACE FUNCTION fn_parametro_num(p_clave TEXT, p_defecto NUMERIC)
RETURNS NUMERIC LANGUAGE sql STABLE AS $$
  SELECT COALESCE(NULLIF(fn_parametro(p_clave), '')::NUMERIC, p_defecto);
$$;

-- Id de la moneda principal (lempira)
CREATE OR REPLACE FUNCTION fn_moneda_principal()
RETURNS INT LANGUAGE sql STABLE AS $$
  SELECT id FROM tbl_monedas WHERE es_principal;
$$;

-- La tasa de la moneda principal siempre es 1
CREATE OR REPLACE FUNCTION fn_validar_tasa(p_id_moneda INT, p_tasa NUMERIC)
RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN
  IF p_tasa IS NULL OR p_tasa <= 0 THEN
    RAISE EXCEPTION 'La tasa de cambio debe ser mayor que cero.';
  END IF;
  IF p_id_moneda = fn_moneda_principal() AND p_tasa <> 1 THEN
    RAISE EXCEPTION 'La tasa de cambio de la moneda principal debe ser 1.';
  END IF;
END $$;

-- Registro en la bitácora
CREATE OR REPLACE FUNCTION fn_bitacora_registrar(
  p_id_usuario INT, p_id_sucursal INT, p_accion TEXT, p_tabla TEXT,
  p_id_registro BIGINT, p_antes JSONB, p_despues JSONB)
RETURNS VOID LANGUAGE sql AS $$
  INSERT INTO tbl_bitacora (id_usuario, id_sucursal, accion, tabla, id_registro, datos_antes, datos_despues)
  VALUES (p_id_usuario, p_id_sucursal, p_accion, p_tabla, p_id_registro, p_antes, p_despues);
$$;

-- Trigger genérico: llena actualizado_en
CREATE OR REPLACE FUNCTION fn_actualizar_fecha()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  NEW.actualizado_en := NOW();
  RETURN NEW;
END $$;

-- Trigger genérico: impide modificar o borrar (kardex, bitácora)
CREATE OR REPLACE FUNCTION fn_bloquear_modificacion()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Los registros de % no se pueden modificar ni borrar; registre un movimiento nuevo.', TG_TABLE_NAME;
END $$;

-- Trigger genérico: un documento solo se borra mientras está en borrador.
-- TG_ARGV[0] = nombre del estado de borrador ('borrador' o 'en_proceso')
CREATE OR REPLACE FUNCTION fn_documentos_bloquear_borrado()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.estado <> TG_ARGV[0] THEN
    RAISE EXCEPTION 'Solo se pueden borrar documentos en estado "%"; use la anulación.', TG_ARGV[0];
  END IF;
  RETURN OLD;
END $$;

-- =============================================================================
-- INVENTARIO
-- =============================================================================

-- Id de un tipo de movimiento por su código
CREATE OR REPLACE FUNCTION fn_inventario_tipo(p_codigo TEXT)
RETURNS INT LANGUAGE plpgsql STABLE AS $$
DECLARE
  v_id INT;
BEGIN
  SELECT id INTO v_id FROM tbl_inventario_movimientos_tipos WHERE codigo = p_codigo;
  IF v_id IS NULL THEN
    RAISE EXCEPTION 'No existe el tipo de movimiento %.', p_codigo;
  END IF;
  RETURN v_id;
END $$;

-- Busca un lote (sucursal + producto + nº lote + caducidad) o lo crea vacío.
-- La existencia del lote la suma después el movimiento del kardex.
CREATE OR REPLACE FUNCTION fn_inventario_lote_obtener(
  p_id_sucursal INT, p_id_producto INT, p_numero_lote TEXT, p_fecha_caducidad DATE,
  p_costo NUMERIC, p_id_compra_det BIGINT DEFAULT NULL)
RETURNS BIGINT LANGUAGE plpgsql AS $$
DECLARE
  v_id BIGINT;
BEGIN
  IF p_fecha_caducidad IS NULL THEN
    RAISE EXCEPTION 'El producto % controla caducidad: indique la fecha de caducidad.', p_id_producto;
  END IF;

  SELECT id INTO v_id
  FROM tbl_inventario_lotes
  WHERE id_sucursal = p_id_sucursal AND id_producto = p_id_producto
    AND numero_lote IS NOT DISTINCT FROM NULLIF(trim(p_numero_lote), '')
    AND fecha_caducidad = p_fecha_caducidad;

  IF v_id IS NULL THEN
    INSERT INTO tbl_inventario_lotes (id_sucursal, id_producto, numero_lote, fecha_caducidad, costo_unitario, id_compra_det)
    VALUES (p_id_sucursal, p_id_producto, NULLIF(trim(p_numero_lote), ''), p_fecha_caducidad, COALESCE(p_costo, 0), p_id_compra_det)
    RETURNING id INTO v_id;
  END IF;
  RETURN v_id;
END $$;

-- Inserta un movimiento en el kardex (el trigger del kardex hace el resto)
CREATE OR REPLACE FUNCTION fn_inventario_registrar(
  p_id_sucursal INT, p_id_producto INT, p_codigo_tipo TEXT, p_cantidad NUMERIC,
  p_costo NUMERIC, p_id_lote BIGINT, p_origen_tabla TEXT, p_origen_id BIGINT,
  p_origen_det_id BIGINT, p_id_usuario INT, p_observacion TEXT DEFAULT NULL)
RETURNS VOID LANGUAGE sql AS $$
  INSERT INTO tbl_inventario_movimientos
    (id_sucursal, id_producto, id_lote, id_movimiento_tipo, cantidad, costo_unitario,
     origen_tabla, origen_id, origen_det_id, id_usuario, observacion)
  VALUES
    (p_id_sucursal, p_id_producto, p_id_lote, fn_inventario_tipo(p_codigo_tipo), p_cantidad, COALESCE(p_costo, 0),
     p_origen_tabla, p_origen_id, p_origen_det_id, p_id_usuario, p_observacion);
$$;

-- 5.1 Trigger del kardex: actualiza existencia, costo promedio y lotes
CREATE OR REPLACE FUNCTION fn_inventario_aplicar_movimiento()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE
  v_efecto      SMALLINT;
  v_producto    tbl_productos%ROWTYPE;
  v_inv         tbl_inventario%ROWTYPE;
  v_lote        tbl_inventario_lotes%ROWTYPE;
  v_nueva       NUMERIC(12,3);
  v_costo       NUMERIC(14,4);
BEGIN
  SELECT efecto INTO v_efecto FROM tbl_inventario_movimientos_tipos WHERE id = NEW.id_movimiento_tipo;
  SELECT * INTO v_producto FROM tbl_productos WHERE id = NEW.id_producto;

  IF NOT v_producto.controla_existencia THEN
    RAISE EXCEPTION 'El producto "%" no controla existencia; no lleva movimientos de inventario.', v_producto.nombre;
  END IF;
  IF v_producto.controla_caducidad AND NEW.id_lote IS NULL THEN
    RAISE EXCEPTION 'El producto "%" controla caducidad: el movimiento requiere lote.', v_producto.nombre;
  END IF;
  IF NOT v_producto.controla_caducidad AND NEW.id_lote IS NOT NULL THEN
    RAISE EXCEPTION 'El producto "%" no se maneja por lotes.', v_producto.nombre;
  END IF;

  -- Fila de inventario de la sucursal (se crea la primera vez)
  INSERT INTO tbl_inventario (id_sucursal, id_producto, stock_minimo)
  VALUES (NEW.id_sucursal, NEW.id_producto, v_producto.stock_minimo_base)
  ON CONFLICT DO NOTHING;

  SELECT * INTO v_inv FROM tbl_inventario
  WHERE id_sucursal = NEW.id_sucursal AND id_producto = NEW.id_producto
  FOR UPDATE;

  v_nueva := v_inv.existencia + v_efecto * NEW.cantidad;

  IF v_nueva < 0 AND (v_producto.controla_caducidad OR NOT fn_parametro_bool('ventas_permitir_sin_existencia')) THEN
    RAISE EXCEPTION 'Existencia insuficiente de "%": hay %, se requieren %.',
      v_producto.nombre, v_inv.existencia, NEW.cantidad;
  END IF;

  -- Costo promedio ponderado (solo entradas)
  v_costo := v_inv.costo_promedio;
  IF v_efecto = 1 THEN
    IF v_inv.existencia <= 0 THEN
      v_costo := NEW.costo_unitario;
    ELSE
      v_costo := (v_inv.existencia * v_inv.costo_promedio + NEW.cantidad * NEW.costo_unitario)
                 / (v_inv.existencia + NEW.cantidad);
    END IF;
  END IF;

  UPDATE tbl_inventario
  SET existencia = v_nueva, costo_promedio = v_costo, actualizado_en = NOW()
  WHERE id_sucursal = NEW.id_sucursal AND id_producto = NEW.id_producto;

  -- Lote
  IF NEW.id_lote IS NOT NULL THEN
    SELECT * INTO v_lote FROM tbl_inventario_lotes WHERE id = NEW.id_lote FOR UPDATE;
    IF v_lote.id_sucursal <> NEW.id_sucursal OR v_lote.id_producto <> NEW.id_producto THEN
      RAISE EXCEPTION 'El lote % no corresponde al producto o a la sucursal del movimiento.', NEW.id_lote;
    END IF;
    IF v_lote.existencia + v_efecto * NEW.cantidad < 0 THEN
      RAISE EXCEPTION 'Existencia insuficiente en el lote (vence %) de "%": hay %, se requieren %.',
        v_lote.fecha_caducidad, v_producto.nombre, v_lote.existencia, NEW.cantidad;
    END IF;
    UPDATE tbl_inventario_lotes
    SET existencia = existencia + v_efecto * NEW.cantidad,
        agotado    = (existencia + v_efecto * NEW.cantidad = 0)
    WHERE id = NEW.id_lote;
  END IF;

  NEW.existencia_resultante := v_nueva;
  RETURN NEW;
END $$;

-- 5.2 Salida de mercancía. Productos con lotes: FEFO (primero en vencer,
-- primero en salir), un movimiento por lote. Devuelve el costo unitario usado.
CREATE OR REPLACE FUNCTION fn_inventario_salida_fefo(
  p_id_sucursal INT, p_id_producto INT, p_cantidad NUMERIC, p_codigo_tipo TEXT,
  p_origen_tabla TEXT, p_origen_id BIGINT, p_origen_det_id BIGINT, p_id_usuario INT,
  p_id_lote BIGINT DEFAULT NULL, p_observacion TEXT DEFAULT NULL)
RETURNS NUMERIC LANGUAGE plpgsql AS $$
DECLARE
  v_producto  tbl_productos%ROWTYPE;
  v_costo     NUMERIC(14,4);
  v_resta     NUMERIC(12,3) := p_cantidad;
  v_toma      NUMERIC(12,3);
  v_lote      RECORD;
BEGIN
  SELECT * INTO v_producto FROM tbl_productos WHERE id = p_id_producto;
  SELECT costo_promedio INTO v_costo FROM tbl_inventario
  WHERE id_sucursal = p_id_sucursal AND id_producto = p_id_producto;
  v_costo := COALESCE(v_costo, 0);

  IF NOT v_producto.controla_caducidad THEN
    PERFORM fn_inventario_registrar(p_id_sucursal, p_id_producto, p_codigo_tipo, p_cantidad, v_costo,
                                    NULL, p_origen_tabla, p_origen_id, p_origen_det_id, p_id_usuario, p_observacion);
    RETURN v_costo;
  END IF;

  -- Un lote indicado explícitamente
  IF p_id_lote IS NOT NULL THEN
    PERFORM fn_inventario_registrar(p_id_sucursal, p_id_producto, p_codigo_tipo, p_cantidad, v_costo,
                                    p_id_lote, p_origen_tabla, p_origen_id, p_origen_det_id, p_id_usuario, p_observacion);
    RETURN v_costo;
  END IF;

  FOR v_lote IN
    SELECT id, existencia FROM tbl_inventario_lotes
    WHERE id_sucursal = p_id_sucursal AND id_producto = p_id_producto
      AND NOT agotado AND fecha_caducidad >= CURRENT_DATE
    ORDER BY fecha_caducidad, id
    FOR UPDATE
  LOOP
    v_toma := LEAST(v_resta, v_lote.existencia);
    PERFORM fn_inventario_registrar(p_id_sucursal, p_id_producto, p_codigo_tipo, v_toma, v_costo,
                                    v_lote.id, p_origen_tabla, p_origen_id, p_origen_det_id, p_id_usuario, p_observacion);
    v_resta := v_resta - v_toma;
    EXIT WHEN v_resta = 0;
  END LOOP;

  IF v_resta > 0 THEN
    RAISE EXCEPTION 'Existencia no vencida insuficiente de "%": faltan %.', v_producto.nombre, v_resta;
  END IF;
  RETURN v_costo;
END $$;

-- Revierte los movimientos de un documento (anulaciones). Cada entrada se
-- revierte con p_codigo_salida y cada salida con p_codigo_entrada, en el
-- mismo lote y con el mismo costo.
CREATE OR REPLACE FUNCTION fn_inventario_revertir(
  p_origen_tabla TEXT, p_origen_id BIGINT, p_codigo_entrada TEXT, p_codigo_salida TEXT,
  p_id_usuario INT, p_observacion TEXT DEFAULT NULL)
RETURNS VOID LANGUAGE plpgsql AS $$
DECLARE
  v_mov RECORD;
BEGIN
  FOR v_mov IN
    SELECT m.*, t.efecto
    FROM tbl_inventario_movimientos m
    JOIN tbl_inventario_movimientos_tipos t ON t.id = m.id_movimiento_tipo
    WHERE m.origen_tabla = p_origen_tabla AND m.origen_id = p_origen_id
    ORDER BY m.id
  LOOP
    PERFORM fn_inventario_registrar(
      v_mov.id_sucursal, v_mov.id_producto,
      CASE WHEN v_mov.efecto = 1 THEN p_codigo_salida ELSE p_codigo_entrada END,
      v_mov.cantidad, v_mov.costo_unitario, v_mov.id_lote,
      p_origen_tabla, p_origen_id, v_mov.origen_det_id, p_id_usuario,
      COALESCE(p_observacion, 'Reversa del movimiento ' || v_mov.id));
  END LOOP;
END $$;

-- =============================================================================
-- DOCUMENTOS FISCALES
-- =============================================================================

-- Siguiente número de una caja y tipo de documento. Bloquea la fila de
-- numeración para que dos cajas no tomen el mismo número.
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
    RAISE EXCEPTION 'La caja no tiene numeración activa para "%". Registre el rango (CAI) en Parámetros.', v_tipo.nombre;
  END IF;
  IF v_num.fecha_limite_emision IS NOT NULL AND v_num.fecha_limite_emision < CURRENT_DATE THEN
    RAISE EXCEPTION 'El CAI de "%" venció el %. Registre un nuevo rango autorizado.', v_tipo.nombre, v_num.fecha_limite_emision;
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

-- =============================================================================
-- PRECIOS
-- =============================================================================

-- Precio vigente de un producto en una sucursal
CREATE OR REPLACE FUNCTION fn_precio_vigente(p_id_producto INT, p_id_sucursal INT)
RETURNS NUMERIC LANGUAGE sql STABLE AS $$
  SELECT precio FROM tbl_productos_precios
  WHERE id_producto = p_id_producto AND id_sucursal = p_id_sucursal AND vigente_hasta IS NULL;
$$;

-- 5.7 Al registrar un precio nuevo se cierra el anterior
CREATE OR REPLACE FUNCTION fn_productos_precios_vigencia()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE
  v_anterior tbl_productos_precios%ROWTYPE;
BEGIN
  SELECT * INTO v_anterior FROM tbl_productos_precios
  WHERE id_producto = NEW.id_producto AND id_sucursal = NEW.id_sucursal AND vigente_hasta IS NULL
  FOR UPDATE;

  IF v_anterior.id IS NOT NULL THEN
    UPDATE tbl_productos_precios SET vigente_hasta = NEW.vigente_desde WHERE id = v_anterior.id;
  END IF;

  PERFORM fn_bitacora_registrar(NEW.registrado_por, NEW.id_sucursal, 'cambiar_precio', 'tbl_productos',
    NEW.id_producto,
    CASE WHEN v_anterior.id IS NULL THEN NULL ELSE jsonb_build_object('precio', v_anterior.precio) END,
    jsonb_build_object('precio', NEW.precio));
  RETURN NEW;
END $$;

-- =============================================================================
-- COMPRAS
-- =============================================================================

-- Detalle de compra: valida y calcula importes. Costos SIN ISV.
CREATE OR REPLACE FUNCTION fn_compras_det_calcular()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE
  v_estado    TEXT;
  v_producto  tbl_productos%ROWTYPE;
  v_base      NUMERIC(14,2);
BEGIN
  SELECT estado INTO v_estado FROM tbl_compras
  WHERE id = CASE WHEN TG_OP = 'DELETE' THEN OLD.id_compra ELSE NEW.id_compra END;
  IF v_estado <> 'borrador' THEN
    RAISE EXCEPTION 'La compra ya fue %; no se puede modificar su detalle.', v_estado;
  END IF;
  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;

  SELECT * INTO v_producto FROM tbl_productos WHERE id = NEW.id_producto;
  IF v_producto.controla_caducidad AND NEW.fecha_caducidad IS NULL THEN
    RAISE EXCEPTION 'El producto "%" controla caducidad: indique la fecha de caducidad.', v_producto.nombre;
  END IF;

  IF NEW.porcentaje_impuesto IS NULL THEN
    SELECT porcentaje INTO NEW.porcentaje_impuesto FROM tbl_impuestos WHERE id = v_producto.id_impuesto;
  END IF;

  v_base := round(NEW.cantidad * NEW.costo_unitario - NEW.descuento, 2);
  IF v_base < 0 THEN
    RAISE EXCEPTION 'El descuento de "%" es mayor que el importe de la línea.', v_producto.nombre;
  END IF;
  NEW.impuesto := round(v_base * NEW.porcentaje_impuesto / 100, 2);
  NEW.total    := v_base + NEW.impuesto;
  RETURN NEW;
END $$;

-- Saldo pendiente de una compra a crédito
CREATE OR REPLACE FUNCTION fn_compras_recalcular_saldo(p_id_compra BIGINT)
RETURNS VOID LANGUAGE sql AS $$
  UPDATE tbl_compras c
  SET saldo = CASE WHEN c.condicion = 'credito' AND c.estado = 'recibida' THEN
                GREATEST(c.total - COALESCE((
                  SELECT sum(round(p.monto * p.tasa_cambio / c.tasa_cambio, 2))
                  FROM tbl_proveedores_pagos p
                  WHERE p.id_compra = c.id AND NOT p.anulado), 0), 0)
              ELSE 0 END
  WHERE c.id = p_id_compra;
$$;

-- 5.4 Cambios de estado de la compra
CREATE OR REPLACE FUNCTION fn_compras_estado()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE
  v_det       RECORD;
  v_id_lote   BIGINT;
  v_costo     NUMERIC(14,4);
BEGIN
  IF OLD.estado = NEW.estado THEN
    RETURN NEW;
  END IF;

  -- borrador → recibida
  IF OLD.estado = 'borrador' AND NEW.estado = 'recibida' THEN
    PERFORM fn_validar_tasa(NEW.id_moneda, NEW.tasa_cambio);
    IF NOT EXISTS (SELECT 1 FROM tbl_compras_det WHERE id_compra = NEW.id) THEN
      RAISE EXCEPTION 'La compra no tiene productos.';
    END IF;

    SELECT
      COALESCE(sum(total - impuesto) FILTER (WHERE porcentaje_impuesto = 0), 0),
      COALESCE(sum(total - impuesto) FILTER (WHERE porcentaje_impuesto = 15), 0),
      COALESCE(sum(total - impuesto) FILTER (WHERE porcentaje_impuesto = 18), 0),
      COALESCE(sum(impuesto) FILTER (WHERE porcentaje_impuesto = 15), 0),
      COALESCE(sum(impuesto) FILTER (WHERE porcentaje_impuesto = 18), 0),
      COALESCE(sum(descuento), 0),
      COALESCE(sum(total), 0)
    INTO NEW.importe_exento, NEW.importe_gravado_15, NEW.importe_gravado_18,
         NEW.isv_15, NEW.isv_18, NEW.descuento, NEW.total
    FROM tbl_compras_det WHERE id_compra = NEW.id;

    IF NEW.condicion = 'credito' THEN
      NEW.saldo := NEW.total;
      IF NEW.fecha_vencimiento IS NULL THEN
        SELECT CURRENT_DATE + dias_credito INTO NEW.fecha_vencimiento FROM tbl_proveedores WHERE id = NEW.id_proveedor;
      END IF;
    ELSE
      NEW.saldo := 0;
    END IF;

    FOR v_det IN
      SELECT d.*, p.controla_existencia, p.controla_caducidad
      FROM tbl_compras_det d JOIN tbl_productos p ON p.id = d.id_producto
      WHERE d.id_compra = NEW.id ORDER BY d.id
    LOOP
      -- Costo unitario en lempiras, sin ISV y con el descuento repartido
      v_costo := round((v_det.cantidad * v_det.costo_unitario - v_det.descuento) / v_det.cantidad * NEW.tasa_cambio, 4);

      IF v_det.controla_existencia THEN
        v_id_lote := NULL;
        IF v_det.controla_caducidad THEN
          v_id_lote := fn_inventario_lote_obtener(NEW.id_sucursal, v_det.id_producto, v_det.numero_lote,
                                                  v_det.fecha_caducidad, v_costo, v_det.id);
        END IF;
        PERFORM fn_inventario_registrar(NEW.id_sucursal, v_det.id_producto, 'COMPRA', v_det.cantidad, v_costo,
                                        v_id_lote, 'tbl_compras', NEW.id, v_det.id, NEW.id_usuario);
      END IF;

      INSERT INTO tbl_productos_proveedores (id_producto, id_proveedor, ultimo_costo, ultima_compra)
      VALUES (v_det.id_producto, NEW.id_proveedor, v_costo, NEW.fecha::DATE)
      ON CONFLICT (id_producto, id_proveedor)
      DO UPDATE SET ultimo_costo = EXCLUDED.ultimo_costo, ultima_compra = EXCLUDED.ultima_compra;
    END LOOP;
    RETURN NEW;
  END IF;

  -- borrador → anulada (no mueve nada)
  IF OLD.estado = 'borrador' AND NEW.estado = 'anulada' THEN
    NEW.anulada_en := NOW();
    RETURN NEW;
  END IF;

  -- recibida → anulada
  IF OLD.estado = 'recibida' AND NEW.estado = 'anulada' THEN
    IF NEW.motivo_anulacion IS NULL OR trim(NEW.motivo_anulacion) = '' THEN
      RAISE EXCEPTION 'Indique el motivo de la anulación.';
    END IF;
    IF EXISTS (SELECT 1 FROM tbl_proveedores_pagos WHERE id_compra = NEW.id AND NOT anulado) THEN
      RAISE EXCEPTION 'La compra tiene pagos registrados; anúlelos primero.';
    END IF;
    PERFORM fn_inventario_revertir('tbl_compras', NEW.id, 'ANULA_VENTA', 'ANULA_COMPRA',
                                   NEW.anulada_por, 'Anulación de compra');
    NEW.anulada_en := NOW();
    NEW.saldo := 0;
    PERFORM fn_bitacora_registrar(NEW.anulada_por, NEW.id_sucursal, 'anular_compra', 'tbl_compras', NEW.id,
                                  NULL, jsonb_build_object('motivo', NEW.motivo_anulacion, 'total', NEW.total));
    RETURN NEW;
  END IF;

  RAISE EXCEPTION 'No se puede cambiar una compra de "%" a "%".', OLD.estado, NEW.estado;
END $$;

-- Pagos a proveedores
CREATE OR REPLACE FUNCTION fn_proveedores_pagos_validar()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE
  v_compra tbl_compras%ROWTYPE;
BEGIN
  SELECT * INTO v_compra FROM tbl_compras WHERE id = NEW.id_compra;
  IF TG_OP = 'INSERT' THEN
    PERFORM fn_validar_tasa(NEW.id_moneda, NEW.tasa_cambio);
    IF v_compra.estado <> 'recibida' OR v_compra.condicion <> 'credito' THEN
      RAISE EXCEPTION 'Solo se registran pagos a compras a crédito recibidas.';
    END IF;
    IF v_compra.id_proveedor <> NEW.id_proveedor THEN
      RAISE EXCEPTION 'La compra no pertenece a ese proveedor.';
    END IF;
    IF round(NEW.monto * NEW.tasa_cambio / v_compra.tasa_cambio, 2) > v_compra.saldo THEN
      RAISE EXCEPTION 'El pago (%) es mayor que el saldo de la compra (%).', NEW.monto, v_compra.saldo;
    END IF;
  ELSIF OLD.anulado AND NOT NEW.anulado THEN
    RAISE EXCEPTION 'Un pago anulado no se puede reactivar.';
  END IF;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION fn_proveedores_pagos_saldo()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  PERFORM fn_compras_recalcular_saldo(NEW.id_compra);
  RETURN NULL;
END $$;

-- =============================================================================
-- VENTAS
-- =============================================================================

-- Detalle de venta: toma precio e ISV, valida y calcula importes.
-- Precios CON ISV incluido (parámetro ventas_precio_incluye_isv).
CREATE OR REPLACE FUNCTION fn_ventas_det_calcular()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE
  v_venta     tbl_ventas%ROWTYPE;
  v_producto  tbl_productos%ROWTYPE;
  v_decimales BOOLEAN;
  v_bruto     NUMERIC(14,2);
BEGIN
  SELECT * INTO v_venta FROM tbl_ventas
  WHERE id = CASE WHEN TG_OP = 'DELETE' THEN OLD.id_venta ELSE NEW.id_venta END;
  IF v_venta.estado <> 'en_proceso' THEN
    RAISE EXCEPTION 'La venta ya fue confirmada; no se puede modificar su detalle.';
  END IF;
  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;

  SELECT * INTO v_producto FROM tbl_productos WHERE id = NEW.id_producto;
  IF NOT v_producto.activo THEN
    RAISE EXCEPTION 'El producto "%" está desactivado.', v_producto.nombre;
  END IF;

  SELECT permite_decimales INTO v_decimales FROM tbl_productos_unidades WHERE id = v_producto.id_unidad;
  IF NOT v_decimales AND NEW.cantidad <> trunc(NEW.cantidad) THEN
    RAISE EXCEPTION 'El producto "%" se vende en unidades enteras.', v_producto.nombre;
  END IF;

  IF NEW.precio_unitario IS NULL THEN
    NEW.precio_unitario := fn_precio_vigente(NEW.id_producto, v_venta.id_sucursal);
    IF NEW.precio_unitario IS NULL THEN
      RAISE EXCEPTION 'El producto "%" no tiene precio en esta sucursal.', v_producto.nombre;
    END IF;
  END IF;

  IF v_venta.es_exonerada THEN
    NEW.porcentaje_impuesto := 0;
  ELSE
    SELECT porcentaje INTO NEW.porcentaje_impuesto FROM tbl_impuestos WHERE id = v_producto.id_impuesto;
  END IF;

  v_bruto := round(NEW.cantidad * NEW.precio_unitario, 2);
  IF NEW.descuento > v_bruto THEN
    RAISE EXCEPTION 'El descuento de "%" es mayor que el importe de la línea.', v_producto.nombre;
  END IF;

  IF fn_parametro_bool('ventas_precio_incluye_isv') THEN
    NEW.total    := v_bruto - NEW.descuento;
    NEW.impuesto := round(NEW.total - NEW.total / (1 + NEW.porcentaje_impuesto / 100), 2);
  ELSE
    NEW.impuesto := round((v_bruto - NEW.descuento) * NEW.porcentaje_impuesto / 100, 2);
    NEW.total    := v_bruto - NEW.descuento + NEW.impuesto;
  END IF;
  RETURN NEW;
END $$;

-- Si cambia la exoneración de una venta en proceso, se recalculan sus líneas
CREATE OR REPLACE FUNCTION fn_ventas_exonerada_recalcular()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  UPDATE tbl_ventas_det SET precio_unitario = precio_unitario WHERE id_venta = NEW.id;
  RETURN NULL;
END $$;

-- Pagos de la venta: se registran mientras está en proceso
CREATE OR REPLACE FUNCTION fn_ventas_pagos_validar()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE
  v_venta  tbl_ventas%ROWTYPE;
  v_forma  tbl_formas_pago%ROWTYPE;
BEGIN
  SELECT * INTO v_venta FROM tbl_ventas
  WHERE id = CASE WHEN TG_OP = 'DELETE' THEN OLD.id_venta ELSE NEW.id_venta END;
  IF v_venta.estado <> 'en_proceso' THEN
    RAISE EXCEPTION 'La venta ya fue confirmada; registre un abono en su lugar.';
  END IF;
  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;

  PERFORM fn_validar_tasa(NEW.id_moneda, NEW.tasa_cambio);
  SELECT * INTO v_forma FROM tbl_formas_pago WHERE id = NEW.id_forma_pago;
  IF v_forma.requiere_referencia AND (NEW.referencia IS NULL OR trim(NEW.referencia) = '') THEN
    RAISE EXCEPTION 'El pago con "%" requiere referencia.', v_forma.nombre;
  END IF;

  -- Vuelto, en la moneda de la venta (solo efectivo)
  NEW.cambio := round(NEW.monto_recibido * NEW.tasa_cambio / v_venta.tasa_cambio, 2) - NEW.monto_aplicado;
  IF NEW.cambio < 0 THEN
    RAISE EXCEPTION 'El monto recibido es menor que el monto aplicado.';
  END IF;
  IF NEW.cambio > 0 AND NOT v_forma.es_efectivo THEN
    RAISE EXCEPTION 'Solo los pagos en efectivo pueden dar vuelto.';
  END IF;
  RETURN NEW;
END $$;

-- Saldo de una venta: total − pagos (no crédito) − abonos − devoluciones a crédito
CREATE OR REPLACE FUNCTION fn_ventas_recalcular_saldo(p_id_venta BIGINT)
RETURNS VOID LANGUAGE plpgsql AS $$
DECLARE
  v_venta  tbl_ventas%ROWTYPE;
  v_saldo  NUMERIC(14,2);
BEGIN
  SELECT * INTO v_venta FROM tbl_ventas WHERE id = p_id_venta FOR UPDATE;
  IF v_venta.estado NOT IN ('pagada', 'pendiente') THEN
    RETURN;
  END IF;

  v_saldo := v_venta.total
    - COALESCE((SELECT sum(p.monto_aplicado) FROM tbl_ventas_pagos p
                JOIN tbl_formas_pago f ON f.id = p.id_forma_pago
                WHERE p.id_venta = p_id_venta AND NOT f.es_credito), 0)
    - COALESCE((SELECT sum(round(a.monto * a.tasa_cambio / v_venta.tasa_cambio, 2))
                FROM tbl_clientes_abonos a
                WHERE a.id_venta = p_id_venta AND NOT a.anulado), 0)
    - COALESCE((SELECT sum(d.total) FROM tbl_ventas_devoluciones d
                WHERE d.id_venta = p_id_venta AND d.estado = 'aplicada'
                  AND d.forma_reembolso = 'abono_credito'), 0);
  v_saldo := GREATEST(v_saldo, 0);

  UPDATE tbl_ventas
  SET saldo  = v_saldo,
      estado = CASE WHEN v_saldo > 0 THEN 'pendiente' ELSE 'pagada' END
  WHERE id = p_id_venta;
END $$;

-- 5.3 Cambios de estado de la venta
CREATE OR REPLACE FUNCTION fn_ventas_estado()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE
  v_turno    tbl_cajas_turnos%ROWTYPE;
  v_caja     tbl_cajas%ROWTYPE;
  v_cliente  tbl_clientes%ROWTYPE;
  v_det      RECORD;
  v_doc      RECORD;
  v_costo    NUMERIC(14,4);
  v_pagado   NUMERIC(14,2);
  v_deuda    NUMERIC(14,2);
BEGIN
  IF OLD.estado = NEW.estado THEN
    RETURN NEW;
  END IF;

  -- Cambios automáticos de saldo (abonos): pendiente ↔ pagada
  IF OLD.estado IN ('pagada', 'pendiente') AND NEW.estado IN ('pagada', 'pendiente') THEN
    RETURN NEW;
  END IF;

  -- en_proceso → pagada / pendiente: CONFIRMAR
  IF OLD.estado = 'en_proceso' AND NEW.estado IN ('pagada', 'pendiente') THEN
    SELECT * INTO v_turno FROM tbl_cajas_turnos WHERE id = NEW.id_caja_turno;
    SELECT * INTO v_caja FROM tbl_cajas WHERE id = v_turno.id_caja;
    IF v_turno.estado <> 'abierto' THEN
      RAISE EXCEPTION 'El turno de caja está cerrado.';
    END IF;
    IF v_caja.id_sucursal <> NEW.id_sucursal THEN
      RAISE EXCEPTION 'La caja no pertenece a la sucursal de la venta.';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM tbl_usuarios_sucursales
                   WHERE id_usuario = NEW.id_usuario AND id_sucursal = NEW.id_sucursal) THEN
      RAISE EXCEPTION 'El usuario no está autorizado para vender en esta sucursal.';
    END IF;
    PERFORM fn_validar_tasa(NEW.id_moneda, NEW.tasa_cambio);
    IF NOT EXISTS (SELECT 1 FROM tbl_ventas_det WHERE id_venta = NEW.id) THEN
      RAISE EXCEPTION 'La venta no tiene productos.';
    END IF;

    -- Totales y desglose de ISV a partir del detalle
    SELECT
      COALESCE(sum(total - impuesto) FILTER (WHERE porcentaje_impuesto = 0 AND NOT NEW.es_exonerada), 0),
      COALESCE(sum(total) FILTER (WHERE NEW.es_exonerada), 0),
      COALESCE(sum(total - impuesto) FILTER (WHERE porcentaje_impuesto = 15), 0),
      COALESCE(sum(total - impuesto) FILTER (WHERE porcentaje_impuesto = 18), 0),
      COALESCE(sum(impuesto) FILTER (WHERE porcentaje_impuesto = 15), 0),
      COALESCE(sum(impuesto) FILTER (WHERE porcentaje_impuesto = 18), 0),
      COALESCE(sum(descuento), 0),
      COALESCE(sum(total), 0)
    INTO NEW.importe_exento, NEW.importe_exonerado, NEW.importe_gravado_15, NEW.importe_gravado_18,
         NEW.isv_15, NEW.isv_18, NEW.descuento, NEW.total
    FROM tbl_ventas_det WHERE id_venta = NEW.id;

    -- Cliente (copia de nombre y RTN para la factura)
    SELECT * INTO v_cliente FROM tbl_clientes WHERE id = NEW.id_cliente;
    NEW.nombre_cliente := COALESCE(NULLIF(trim(NEW.nombre_cliente), ''), v_cliente.nombre);
    NEW.rtn_cliente    := COALESCE(NULLIF(trim(NEW.rtn_cliente), ''), v_cliente.rtn);
    IF NEW.es_exonerada AND num_nonnulls(NEW.orden_compra_exenta, NEW.constancia_exonerado, NEW.registro_sag) = 0 THEN
      RAISE EXCEPTION 'Una venta exonerada requiere los datos de exoneración.';
    END IF;

    -- Pagos y crédito
    SELECT COALESCE(sum(p.monto_aplicado), 0) INTO v_pagado
    FROM tbl_ventas_pagos p JOIN tbl_formas_pago f ON f.id = p.id_forma_pago
    WHERE p.id_venta = NEW.id AND NOT f.es_credito;

    IF v_pagado > NEW.total THEN
      RAISE EXCEPTION 'Los pagos (%) superan el total de la venta (%).', v_pagado, NEW.total;
    END IF;

    NEW.saldo := NEW.total - v_pagado;
    IF NEW.saldo > 0 THEN
      IF NOT v_cliente.permite_credito THEN
        RAISE EXCEPTION 'Faltan % por pagar y el cliente "%" no tiene crédito.', NEW.saldo, v_cliente.nombre;
      END IF;
      SELECT COALESCE(sum(saldo * tasa_cambio), 0) INTO v_deuda
      FROM tbl_ventas WHERE id_cliente = NEW.id_cliente AND estado = 'pendiente';
      IF v_deuda + NEW.saldo * NEW.tasa_cambio > v_cliente.limite_credito THEN
        RAISE EXCEPTION 'La venta supera el límite de crédito de "%" (límite %, deuda actual %).',
          v_cliente.nombre, v_cliente.limite_credito, v_deuda;
      END IF;
      NEW.condicion := 'credito';
      NEW.estado    := 'pendiente';
      NEW.fecha_vencimiento := COALESCE(NEW.fecha_vencimiento, CURRENT_DATE + v_cliente.dias_credito);
    ELSE
      NEW.estado := 'pagada';
    END IF;

    -- Folio
    SELECT * INTO v_doc FROM fn_documentos_siguiente_numero(v_turno.id_caja, NEW.id_documento_tipo);
    NEW.id_documento_numeracion := v_doc.id_numeracion;
    NEW.correlativo             := v_doc.correlativo;
    NEW.numero_documento        := v_doc.numero_documento;
    NEW.fecha                   := NOW();

    -- Salida de inventario (FEFO) y costo de cada línea
    FOR v_det IN
      SELECT d.id, d.id_producto, d.cantidad, p.controla_existencia
      FROM tbl_ventas_det d JOIN tbl_productos p ON p.id = d.id_producto
      WHERE d.id_venta = NEW.id ORDER BY d.id
    LOOP
      IF v_det.controla_existencia THEN
        v_costo := fn_inventario_salida_fefo(NEW.id_sucursal, v_det.id_producto, v_det.cantidad, 'VENTA',
                                             'tbl_ventas', NEW.id, v_det.id, NEW.id_usuario);
        UPDATE tbl_ventas_det SET costo_unitario = v_costo WHERE id = v_det.id;
      END IF;
    END LOOP;
    RETURN NEW;
  END IF;

  -- en_proceso → anulada (venta cancelada antes de cobrar; no mueve nada)
  IF OLD.estado = 'en_proceso' AND NEW.estado = 'anulada' THEN
    NEW.anulada_en := NOW();
    RETURN NEW;
  END IF;

  -- pagada / pendiente → anulada
  IF OLD.estado IN ('pagada', 'pendiente') AND NEW.estado = 'anulada' THEN
    IF NEW.motivo_anulacion IS NULL OR trim(NEW.motivo_anulacion) = '' THEN
      RAISE EXCEPTION 'Indique el motivo de la anulación.';
    END IF;
    IF EXISTS (SELECT 1 FROM tbl_clientes_abonos WHERE id_venta = NEW.id AND NOT anulado) THEN
      RAISE EXCEPTION 'La venta tiene abonos registrados; anúlelos primero.';
    END IF;
    IF EXISTS (SELECT 1 FROM tbl_ventas_devoluciones WHERE id_venta = NEW.id AND estado = 'aplicada') THEN
      RAISE EXCEPTION 'La venta tiene devoluciones aplicadas; no se puede anular.';
    END IF;
    PERFORM fn_inventario_revertir('tbl_ventas', NEW.id, 'ANULA_VENTA', 'ANULA_COMPRA',
                                   NEW.anulada_por, 'Anulación de venta');
    NEW.anulada_en := NOW();
    NEW.saldo := 0;
    PERFORM fn_bitacora_registrar(NEW.anulada_por, NEW.id_sucursal, 'anular_venta', 'tbl_ventas', NEW.id,
                                  NULL, jsonb_build_object('numero', NEW.numero_documento,
                                                           'motivo', NEW.motivo_anulacion, 'total', NEW.total));
    RETURN NEW;
  END IF;

  RAISE EXCEPTION 'No se puede cambiar una venta de "%" a "%".', OLD.estado, NEW.estado;
END $$;

-- Abonos de clientes
CREATE OR REPLACE FUNCTION fn_clientes_abonos_validar()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE
  v_venta tbl_ventas%ROWTYPE;
BEGIN
  SELECT * INTO v_venta FROM tbl_ventas WHERE id = NEW.id_venta;
  IF TG_OP = 'INSERT' THEN
    PERFORM fn_validar_tasa(NEW.id_moneda, NEW.tasa_cambio);
    IF v_venta.estado <> 'pendiente' THEN
      RAISE EXCEPTION 'La venta no tiene saldo pendiente.';
    END IF;
    IF v_venta.id_cliente <> NEW.id_cliente THEN
      RAISE EXCEPTION 'La venta no pertenece a ese cliente.';
    END IF;
    IF round(NEW.monto * NEW.tasa_cambio / v_venta.tasa_cambio, 2) > v_venta.saldo THEN
      RAISE EXCEPTION 'El abono (%) es mayor que el saldo de la venta (%).', NEW.monto, v_venta.saldo;
    END IF;
  ELSIF OLD.anulado AND NOT NEW.anulado THEN
    RAISE EXCEPTION 'Un abono anulado no se puede reactivar.';
  END IF;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION fn_clientes_abonos_saldo()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  PERFORM fn_ventas_recalcular_saldo(NEW.id_venta);
  RETURN NULL;
END $$;

-- 5.5 Devoluciones de clientes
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
  NEW.total := round(v_vdet.total / v_vdet.cantidad * NEW.cantidad, 2);
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION fn_ventas_devoluciones_estado()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE
  v_venta    tbl_ventas%ROWTYPE;
  v_det      RECORD;
  v_mov      RECORD;
  v_resta    NUMERIC(12,3);
  v_toma     NUMERIC(12,3);
  v_devuelto NUMERIC(12,3);
BEGIN
  IF OLD.estado = NEW.estado THEN
    RETURN NEW;
  END IF;

  IF OLD.estado = 'borrador' AND NEW.estado = 'anulada' THEN
    RETURN NEW;
  END IF;

  IF NOT (OLD.estado = 'borrador' AND NEW.estado = 'aplicada') THEN
    RAISE EXCEPTION 'No se puede cambiar una devolución de "%" a "%".', OLD.estado, NEW.estado;
  END IF;

  SELECT * INTO v_venta FROM tbl_ventas WHERE id = NEW.id_venta;
  IF v_venta.estado NOT IN ('pagada', 'pendiente') THEN
    RAISE EXCEPTION 'Solo se pueden hacer devoluciones de ventas confirmadas y no anuladas.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM tbl_ventas_devoluciones_det WHERE id_venta_devolucion = NEW.id) THEN
    RAISE EXCEPTION 'La devolución no tiene productos.';
  END IF;
  IF NEW.forma_reembolso = 'abono_credito' AND v_venta.estado <> 'pendiente' THEN
    RAISE EXCEPTION 'La venta no tiene saldo a crédito para abonar la devolución.';
  END IF;

  SELECT COALESCE(sum(total), 0) INTO NEW.total FROM tbl_ventas_devoluciones_det WHERE id_venta_devolucion = NEW.id;

  FOR v_det IN
    SELECT dd.id, dd.id_venta_det, dd.cantidad, vd.cantidad AS vendida, vd.id_producto, p.controla_existencia
    FROM tbl_ventas_devoluciones_det dd
    JOIN tbl_ventas_det vd ON vd.id = dd.id_venta_det
    JOIN tbl_productos p ON p.id = vd.id_producto
    WHERE dd.id_venta_devolucion = NEW.id
  LOOP
    -- No devolver más de lo vendido (sumando devoluciones anteriores)
    SELECT COALESCE(sum(dd.cantidad), 0) INTO v_devuelto
    FROM tbl_ventas_devoluciones_det dd
    JOIN tbl_ventas_devoluciones d ON d.id = dd.id_venta_devolucion
    WHERE dd.id_venta_det = v_det.id_venta_det AND d.estado = 'aplicada';
    IF v_devuelto + v_det.cantidad > v_det.vendida THEN
      RAISE EXCEPTION 'Se intenta devolver % de un producto del que se vendieron % (ya devueltos %).',
        v_det.cantidad, v_det.vendida, v_devuelto;
    END IF;

    -- Regresa a los lotes de donde salió (el de caducidad más lejana primero)
    IF NEW.regresa_inventario AND v_det.controla_existencia THEN
      v_resta := v_det.cantidad;
      FOR v_mov IN
        SELECT m.id_lote, m.cantidad, m.costo_unitario
        FROM tbl_inventario_movimientos m
        LEFT JOIN tbl_inventario_lotes l ON l.id = m.id_lote
        WHERE m.origen_tabla = 'tbl_ventas' AND m.origen_id = NEW.id_venta
          AND m.origen_det_id = v_det.id_venta_det
          AND m.id_movimiento_tipo = fn_inventario_tipo('VENTA')
        ORDER BY l.fecha_caducidad DESC NULLS LAST, m.id DESC
      LOOP
        v_toma := LEAST(v_resta, v_mov.cantidad);
        PERFORM fn_inventario_registrar(NEW.id_sucursal, v_det.id_producto, 'DEV_CLIENTE', v_toma,
                                        v_mov.costo_unitario, v_mov.id_lote, 'tbl_ventas_devoluciones',
                                        NEW.id, v_det.id, NEW.id_usuario);
        v_resta := v_resta - v_toma;
        EXIT WHEN v_resta = 0;
      END LOOP;
    END IF;
  END LOOP;

  RETURN NEW;
END $$;

-- Al aplicar una devolución a crédito, baja el saldo de la venta
CREATE OR REPLACE FUNCTION fn_ventas_devoluciones_saldo()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  PERFORM fn_ventas_recalcular_saldo(NEW.id_venta);
  RETURN NULL;
END $$;

-- =============================================================================
-- AJUSTES Y TRASLADOS
-- =============================================================================

-- Detalle de ajuste: toma la existencia del sistema y calcula la diferencia
CREATE OR REPLACE FUNCTION fn_inventario_ajustes_det_calcular()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE
  v_ajuste    tbl_inventario_ajustes%ROWTYPE;
  v_producto  tbl_productos%ROWTYPE;
BEGIN
  SELECT * INTO v_ajuste FROM tbl_inventario_ajustes
  WHERE id = CASE WHEN TG_OP = 'DELETE' THEN OLD.id_inventario_ajuste ELSE NEW.id_inventario_ajuste END;
  IF v_ajuste.estado <> 'borrador' THEN
    RAISE EXCEPTION 'El ajuste ya fue %; no se puede modificar.', v_ajuste.estado;
  END IF;
  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;

  SELECT * INTO v_producto FROM tbl_productos WHERE id = NEW.id_producto;
  IF NOT v_producto.controla_existencia THEN
    RAISE EXCEPTION 'El producto "%" no controla existencia.', v_producto.nombre;
  END IF;

  IF v_producto.controla_caducidad THEN
    IF NEW.id_lote IS NULL AND NEW.fecha_caducidad IS NULL THEN
      RAISE EXCEPTION 'El producto "%" controla caducidad: indique el lote o la fecha de caducidad.', v_producto.nombre;
    END IF;
    IF NEW.id_lote IS NOT NULL THEN
      SELECT existencia INTO NEW.existencia_sistema FROM tbl_inventario_lotes
      WHERE id = NEW.id_lote AND id_producto = NEW.id_producto AND id_sucursal = v_ajuste.id_sucursal;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'El lote indicado no corresponde al producto o a la sucursal.';
      END IF;
    ELSE
      -- Por fecha: si ya existe ese lote se toma su existencia; si no, es nuevo
      SELECT COALESCE(max(existencia), 0) INTO NEW.existencia_sistema FROM tbl_inventario_lotes
      WHERE id_sucursal = v_ajuste.id_sucursal AND id_producto = NEW.id_producto
        AND fecha_caducidad = NEW.fecha_caducidad
        AND numero_lote IS NOT DISTINCT FROM NULLIF(trim(NEW.numero_lote), '');
    END IF;
  ELSE
    SELECT COALESCE(max(existencia), 0) INTO NEW.existencia_sistema FROM tbl_inventario
    WHERE id_sucursal = v_ajuste.id_sucursal AND id_producto = NEW.id_producto;
  END IF;

  NEW.diferencia := NEW.existencia_fisica - NEW.existencia_sistema;
  IF NEW.costo_unitario IS NULL THEN
    SELECT COALESCE(max(costo_promedio), 0) INTO NEW.costo_unitario FROM tbl_inventario
    WHERE id_sucursal = v_ajuste.id_sucursal AND id_producto = NEW.id_producto;
  END IF;
  RETURN NEW;
END $$;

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
    RETURN NEW;
  END IF;

  IF OLD.estado = 'borrador' AND NEW.estado = 'aplicado' THEN
    IF NOT EXISTS (SELECT 1 FROM tbl_inventario_ajustes_det WHERE id_inventario_ajuste = NEW.id) THEN
      RAISE EXCEPTION 'El ajuste no tiene productos.';
    END IF;
    -- Se recalcula la diferencia con la existencia actual (pudo haber ventas
    -- entre la captura y la aplicación)
    UPDATE tbl_inventario_ajustes_det SET existencia_fisica = existencia_fisica WHERE id_inventario_ajuste = NEW.id;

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
    PERFORM fn_inventario_revertir('tbl_inventario_ajustes', NEW.id, 'AJUSTE_ENT', 'AJUSTE_SAL',
                                   NEW.aplicado_por, 'Anulación de ajuste');
    RETURN NEW;
  END IF;

  RAISE EXCEPTION 'No se puede cambiar un ajuste de "%" a "%".', OLD.estado, NEW.estado;
END $$;

-- Detalle de traslado: solo se modifica en borrador (la cantidad recibida, al recibir)
CREATE OR REPLACE FUNCTION fn_inventario_traslados_det_validar()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE
  v_estado TEXT;
BEGIN
  SELECT estado INTO v_estado FROM tbl_inventario_traslados
  WHERE id = CASE WHEN TG_OP = 'DELETE' THEN OLD.id_inventario_traslado ELSE NEW.id_inventario_traslado END;
  IF v_estado = 'borrador' THEN
    IF TG_OP = 'DELETE' THEN
      RETURN OLD;
    END IF;
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' AND v_estado = 'enviado'
     AND NEW.id_producto = OLD.id_producto AND NEW.cantidad_enviada = OLD.cantidad_enviada
     AND NEW.id_lote_origen IS NOT DISTINCT FROM OLD.id_lote_origen THEN
    RETURN NEW;   -- captura de la cantidad recibida (o costo, al enviar)
  END IF;
  RAISE EXCEPTION 'El traslado ya fue %; no se puede modificar su detalle.', v_estado;
END $$;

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
                                   NEW.enviado_por, 'Anulación de traslado');
    RETURN NEW;
  END IF;

  RAISE EXCEPTION 'No se puede cambiar un traslado de "%" a "%".', OLD.estado, NEW.estado;
END $$;

-- =============================================================================
-- CAJA
-- =============================================================================

-- Componentes del efectivo esperado en un turno (en lempiras)
CREATE OR REPLACE FUNCTION fn_cajas_turno_efectivo(p_id_turno BIGINT)
RETURNS TABLE (
  monto_inicial        NUMERIC,
  ventas_efectivo      NUMERIC,
  abonos_efectivo      NUMERIC,
  entradas             NUMERIC,
  salidas              NUMERIC,
  devoluciones         NUMERIC,
  pagos_proveedores    NUMERIC,
  monto_esperado       NUMERIC)
LANGUAGE sql STABLE AS $$
  WITH t AS (SELECT * FROM tbl_cajas_turnos WHERE id = p_id_turno),
  c AS (
    SELECT
      (SELECT monto_inicial FROM t) AS inicial,
      COALESCE((SELECT sum(round(p.monto_aplicado * v.tasa_cambio, 2))
                FROM tbl_ventas_pagos p
                JOIN tbl_ventas v ON v.id = p.id_venta
                JOIN tbl_formas_pago f ON f.id = p.id_forma_pago
                WHERE v.id_caja_turno = p_id_turno AND f.es_efectivo
                  AND v.estado IN ('pagada', 'pendiente')), 0) AS ventas,
      COALESCE((SELECT sum(round(a.monto * a.tasa_cambio, 2))
                FROM tbl_clientes_abonos a JOIN tbl_formas_pago f ON f.id = a.id_forma_pago
                WHERE a.id_caja_turno = p_id_turno AND f.es_efectivo AND NOT a.anulado), 0) AS abonos,
      COALESCE((SELECT sum(monto) FROM tbl_cajas_movimientos
                WHERE id_caja_turno = p_id_turno AND tipo = 'entrada'), 0) AS entradas,
      COALESCE((SELECT sum(monto) FROM tbl_cajas_movimientos
                WHERE id_caja_turno = p_id_turno AND tipo = 'salida'), 0) AS salidas,
      COALESCE((SELECT sum(round(d.total * v.tasa_cambio, 2))
                FROM tbl_ventas_devoluciones d JOIN tbl_ventas v ON v.id = d.id_venta
                WHERE d.id_caja_turno = p_id_turno AND d.estado = 'aplicada'
                  AND d.forma_reembolso = 'efectivo'), 0) AS devoluciones,
      COALESCE((SELECT sum(round(p.monto * p.tasa_cambio, 2))
                FROM tbl_proveedores_pagos p JOIN tbl_formas_pago f ON f.id = p.id_forma_pago
                WHERE p.id_caja_turno = p_id_turno AND f.es_efectivo AND NOT p.anulado), 0) AS pagos
  )
  SELECT inicial, ventas, abonos, entradas, salidas, devoluciones, pagos,
         inicial + ventas + abonos + entradas - salidas - devoluciones - pagos
  FROM c;
$$;

CREATE OR REPLACE FUNCTION fn_cajas_turnos_estado()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.estado = NEW.estado THEN
    RETURN NEW;
  END IF;
  IF NOT (OLD.estado = 'abierto' AND NEW.estado = 'cerrado') THEN
    RAISE EXCEPTION 'Un turno cerrado no se puede reabrir.';
  END IF;
  IF NEW.monto_contado IS NULL THEN
    RAISE EXCEPTION 'Indique el efectivo contado para cerrar el turno.';
  END IF;
  IF EXISTS (SELECT 1 FROM tbl_ventas WHERE id_caja_turno = NEW.id AND estado = 'en_proceso') THEN
    RAISE EXCEPTION 'Hay ventas en proceso en este turno; termínelas o anúlelas.';
  END IF;
  SELECT monto_esperado INTO NEW.monto_esperado FROM fn_cajas_turno_efectivo(NEW.id);
  NEW.diferencia   := NEW.monto_contado - NEW.monto_esperado;
  NEW.fecha_cierre := NOW();
  RETURN NEW;
END $$;

-- Movimientos de efectivo solo en turnos abiertos
CREATE OR REPLACE FUNCTION fn_cajas_movimientos_validar()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF (SELECT estado FROM tbl_cajas_turnos WHERE id = NEW.id_caja_turno) <> 'abierto' THEN
    RAISE EXCEPTION 'El turno de caja está cerrado.';
  END IF;
  RETURN NEW;
END $$;

-- =============================================================================
-- USUARIOS
-- =============================================================================

-- 5.8 Revoca las sesiones al cambiar la contraseña o desactivar al usuario
CREATE OR REPLACE FUNCTION fn_usuarios_revocar_sesiones()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.hash_contrasena IS DISTINCT FROM OLD.hash_contrasena OR (OLD.activo AND NOT NEW.activo) THEN
    UPDATE tbl_usuarios_sesiones
    SET revocada_en = NOW(),
        motivo_revocacion = CASE WHEN NOT NEW.activo THEN 'usuario_desactivado' ELSE 'cambio_contrasena' END
    WHERE id_usuario = NEW.id AND revocada_en IS NULL;
  END IF;
  RETURN NULL;
END $$;
