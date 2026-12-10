-- =============================================================================
-- PGMZ · 01 · TABLAS
-- Estructura descrita en database/doc_estructuraBaseDatos.txt
-- Docker ejecuta los scripts de esta carpeta en orden alfabético, solo la
-- primera vez que se crea el volumen de datos.
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;  -- crypt() / gen_salt() para contraseñas

-- Zona horaria de Honduras para toda la base
DO $$
BEGIN
  EXECUTE format('ALTER DATABASE %I SET timezone TO %L', current_database(), 'America/Tegucigalpa');
END $$;
SET timezone TO 'America/Tegucigalpa';

-- -----------------------------------------------------------------------------
-- 3.1 SUCURSALES
-- -----------------------------------------------------------------------------
CREATE TABLE tbl_sucursales (
  id                      INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  codigo                  VARCHAR(10)  NOT NULL UNIQUE,
  nombre                  VARCHAR(120) NOT NULL,
  codigo_establecimiento  CHAR(3)      NOT NULL,
  direccion               TEXT,
  municipio               VARCHAR(60),
  departamento            VARCHAR(60),
  telefono                VARCHAR(30),
  correo                  VARCHAR(120),
  es_principal            BOOLEAN NOT NULL DEFAULT FALSE,
  activo                  BOOLEAN NOT NULL DEFAULT TRUE,
  creado_en               TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  creado_por              INT,
  actualizado_en          TIMESTAMPTZ,
  actualizado_por         INT,
  CONSTRAINT ck_sucursales_principal_activa CHECK (NOT es_principal OR activo)
);
CREATE UNIQUE INDEX ux_sucursales_principal ON tbl_sucursales (es_principal) WHERE es_principal;

-- -----------------------------------------------------------------------------
-- 3.2 USUARIOS, PERMISOS Y SESIONES
-- -----------------------------------------------------------------------------
CREATE TABLE tbl_usuarios_tipos (
  id               INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  nombre           VARCHAR(60) NOT NULL UNIQUE,
  descripcion      TEXT,
  activo           BOOLEAN NOT NULL DEFAULT TRUE,
  creado_en        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  creado_por       INT,
  actualizado_en   TIMESTAMPTZ,
  actualizado_por  INT
);

CREATE TABLE tbl_usuarios (
  id                       INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  usuario                  VARCHAR(40)  NOT NULL UNIQUE,
  nombre                   VARCHAR(120) NOT NULL,
  correo                   VARCHAR(120),
  hash_contrasena          VARCHAR(255) NOT NULL,
  id_usuario_tipo          INT NOT NULL REFERENCES tbl_usuarios_tipos,
  id_sucursal              INT NOT NULL REFERENCES tbl_sucursales,
  debe_cambiar_contrasena  BOOLEAN  NOT NULL DEFAULT TRUE,
  ultimo_acceso            TIMESTAMPTZ,
  intentos_fallidos        SMALLINT NOT NULL DEFAULT 0,
  bloqueado_hasta          TIMESTAMPTZ,
  activo                   BOOLEAN NOT NULL DEFAULT TRUE,
  creado_en                TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  creado_por               INT,
  actualizado_en           TIMESTAMPTZ,
  actualizado_por          INT
);

CREATE TABLE tbl_usuarios_sucursales (
  id_usuario   INT NOT NULL REFERENCES tbl_usuarios ON DELETE CASCADE,
  id_sucursal  INT NOT NULL REFERENCES tbl_sucursales,
  PRIMARY KEY (id_usuario, id_sucursal)
);

CREATE TABLE tbl_usuarios_sesiones (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  id_usuario         INT NOT NULL REFERENCES tbl_usuarios,
  id_sucursal        INT REFERENCES tbl_sucursales,
  token_hash         VARCHAR(255) NOT NULL UNIQUE,
  creada_en          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expira_en          TIMESTAMPTZ NOT NULL,
  ultimo_uso         TIMESTAMPTZ,
  ip                 VARCHAR(45),
  dispositivo        VARCHAR(200),
  revocada_en        TIMESTAMPTZ,
  motivo_revocacion  VARCHAR(30) CHECK (motivo_revocacion IN
                     ('cierre', 'expulsada', 'cambio_contrasena', 'usuario_desactivado'))
);
CREATE INDEX ix_usuarios_sesiones_usuario ON tbl_usuarios_sesiones (id_usuario) WHERE revocada_en IS NULL;

CREATE TABLE tbl_permisos (
  id           INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  codigo       VARCHAR(60)  NOT NULL UNIQUE,
  modulo       VARCHAR(40)  NOT NULL,
  nombre       VARCHAR(120) NOT NULL,
  descripcion  TEXT,
  activo       BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE tbl_permisos_perfiles (
  id_usuario_tipo  INT NOT NULL REFERENCES tbl_usuarios_tipos ON DELETE CASCADE,
  id_permiso       INT NOT NULL REFERENCES tbl_permisos,
  PRIMARY KEY (id_usuario_tipo, id_permiso)
);

CREATE TABLE tbl_permisos_usuarios (
  id_usuario    INT NOT NULL REFERENCES tbl_usuarios ON DELETE CASCADE,
  id_permiso    INT NOT NULL REFERENCES tbl_permisos,
  motivo        VARCHAR(200),
  asignado_en   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  asignado_por  INT REFERENCES tbl_usuarios,
  vence_en      TIMESTAMPTZ,
  PRIMARY KEY (id_usuario, id_permiso)
);

-- -----------------------------------------------------------------------------
-- 3.3 PARÁMETROS
-- -----------------------------------------------------------------------------
CREATE TABLE tbl_parametros_tipos (
  id           INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  titulo       VARCHAR(80) NOT NULL UNIQUE,
  descripcion  TEXT,
  id_permiso   INT NOT NULL REFERENCES tbl_permisos,
  orden        SMALLINT NOT NULL DEFAULT 0
);

CREATE TABLE tbl_parametros (
  id                 INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  clave              VARCHAR(60) NOT NULL UNIQUE,
  valor              TEXT,
  tipo_dato          VARCHAR(10) NOT NULL CHECK (tipo_dato IN ('texto', 'numero', 'booleano', 'fecha', 'json')),
  id_parametro_tipo  INT NOT NULL REFERENCES tbl_parametros_tipos,
  nombre             VARCHAR(120) NOT NULL,
  descripcion        TEXT,
  editable           BOOLEAN NOT NULL DEFAULT TRUE,
  actualizado_en     TIMESTAMPTZ,
  actualizado_por    INT
);

-- -----------------------------------------------------------------------------
-- 3.4 MONEDAS
-- -----------------------------------------------------------------------------
CREATE TABLE tbl_monedas (
  id               INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  codigo           VARCHAR(5)  NOT NULL UNIQUE,
  codigo_iso       CHAR(3)     NOT NULL,
  nombre           VARCHAR(40) NOT NULL,
  simbolo          VARCHAR(5)  NOT NULL,
  decimales        SMALLINT    NOT NULL DEFAULT 2,
  es_principal     BOOLEAN NOT NULL DEFAULT FALSE,
  activo           BOOLEAN NOT NULL DEFAULT TRUE,
  creado_en        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  creado_por       INT,
  actualizado_en   TIMESTAMPTZ,
  actualizado_por  INT,
  CONSTRAINT ck_monedas_principal_activa CHECK (NOT es_principal OR activo)
);
CREATE UNIQUE INDEX ux_monedas_principal ON tbl_monedas (es_principal) WHERE es_principal;

-- -----------------------------------------------------------------------------
-- 3.5 IMPUESTOS, FORMAS DE PAGO, CAJAS Y DOCUMENTOS FISCALES
-- -----------------------------------------------------------------------------
CREATE TABLE tbl_impuestos (
  id               INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  codigo           VARCHAR(10)  NOT NULL UNIQUE,
  nombre           VARCHAR(40)  NOT NULL,
  porcentaje       NUMERIC(5,2) NOT NULL CHECK (porcentaje >= 0),
  activo           BOOLEAN NOT NULL DEFAULT TRUE,
  creado_en        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  creado_por       INT,
  actualizado_en   TIMESTAMPTZ,
  actualizado_por  INT
);

CREATE TABLE tbl_formas_pago (
  id                   INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  nombre               VARCHAR(40) NOT NULL UNIQUE,
  es_efectivo          BOOLEAN NOT NULL DEFAULT FALSE,
  es_credito           BOOLEAN NOT NULL DEFAULT FALSE,
  requiere_referencia  BOOLEAN NOT NULL DEFAULT FALSE,
  activo               BOOLEAN NOT NULL DEFAULT TRUE,
  creado_en            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  creado_por           INT,
  actualizado_en       TIMESTAMPTZ,
  actualizado_por      INT,
  CONSTRAINT ck_formas_pago_tipo CHECK (NOT (es_efectivo AND es_credito))
);

-- 3.11 (se crea aquí porque la numeración de documentos depende de la caja)
CREATE TABLE tbl_cajas (
  id               INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  id_sucursal      INT NOT NULL REFERENCES tbl_sucursales,
  nombre           VARCHAR(40) NOT NULL,
  punto_emision    CHAR(3) NOT NULL,
  activo           BOOLEAN NOT NULL DEFAULT TRUE,
  creado_en        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  creado_por       INT,
  actualizado_en   TIMESTAMPTZ,
  actualizado_por  INT,
  UNIQUE (id_sucursal, punto_emision)
);

CREATE TABLE tbl_documentos_tipos (
  id          INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  codigo      VARCHAR(10) NOT NULL UNIQUE,
  codigo_sar  CHAR(2),
  nombre      VARCHAR(60) NOT NULL,
  es_fiscal   BOOLEAN NOT NULL DEFAULT TRUE,
  CONSTRAINT ck_documentos_tipos_sar CHECK (NOT es_fiscal OR codigo_sar IS NOT NULL)
);

CREATE TABLE tbl_documentos_numeracion (
  id                    INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  id_caja               INT NOT NULL REFERENCES tbl_cajas,
  id_documento_tipo     INT NOT NULL REFERENCES tbl_documentos_tipos,
  cai                   VARCHAR(40),
  rango_inicial         BIGINT NOT NULL CHECK (rango_inicial > 0),
  rango_final           BIGINT NOT NULL,
  numero_actual         BIGINT NOT NULL,
  fecha_autorizacion    DATE,
  fecha_limite_emision  DATE,
  activo                BOOLEAN NOT NULL DEFAULT TRUE,
  creado_en             TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  creado_por            INT,
  CONSTRAINT ck_numeracion_rango CHECK (rango_final >= rango_inicial
                                        AND numero_actual BETWEEN rango_inicial - 1 AND rango_final)
);
CREATE UNIQUE INDEX ux_numeracion_activa ON tbl_documentos_numeracion (id_caja, id_documento_tipo) WHERE activo;

-- -----------------------------------------------------------------------------
-- 3.6 PRODUCTOS
-- -----------------------------------------------------------------------------
CREATE TABLE tbl_productos_categorias (
  id                  INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  nombre              VARCHAR(80) NOT NULL,
  id_categoria_padre  INT REFERENCES tbl_productos_categorias,
  activo              BOOLEAN NOT NULL DEFAULT TRUE,
  creado_en           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  creado_por          INT,
  actualizado_en      TIMESTAMPTZ,
  actualizado_por     INT,
  CONSTRAINT ck_categorias_padre CHECK (id_categoria_padre <> id)
);
CREATE UNIQUE INDEX ux_categorias_nombre ON tbl_productos_categorias (COALESCE(id_categoria_padre, 0), lower(nombre));

CREATE TABLE tbl_productos_marcas (
  id               INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  nombre           VARCHAR(80) NOT NULL UNIQUE,
  activo           BOOLEAN NOT NULL DEFAULT TRUE,
  creado_en        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  creado_por       INT,
  actualizado_en   TIMESTAMPTZ,
  actualizado_por  INT
);

CREATE TABLE tbl_productos_unidades (
  id                 INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  codigo             VARCHAR(10) NOT NULL UNIQUE,
  nombre             VARCHAR(40) NOT NULL,
  permite_decimales  BOOLEAN NOT NULL DEFAULT FALSE,
  activo             BOOLEAN NOT NULL DEFAULT TRUE,
  creado_en          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  creado_por         INT,
  actualizado_en     TIMESTAMPTZ,
  actualizado_por    INT
);

CREATE TABLE tbl_productos (
  id                     INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  codigo                 VARCHAR(30)  NOT NULL UNIQUE,
  nombre                 VARCHAR(150) NOT NULL,
  descripcion            TEXT,
  id_categoria           INT NOT NULL REFERENCES tbl_productos_categorias,
  id_marca               INT REFERENCES tbl_productos_marcas,
  id_unidad              INT NOT NULL REFERENCES tbl_productos_unidades,
  id_impuesto            INT NOT NULL REFERENCES tbl_impuestos,
  presentacion           VARCHAR(60),
  controla_existencia    BOOLEAN NOT NULL DEFAULT TRUE,
  controla_caducidad     BOOLEAN NOT NULL DEFAULT FALSE,
  dias_alerta_caducidad  SMALLINT CHECK (dias_alerta_caducidad >= 0),
  stock_minimo_base      NUMERIC(12,3) NOT NULL DEFAULT 0 CHECK (stock_minimo_base >= 0),
  activo                 BOOLEAN NOT NULL DEFAULT TRUE,
  creado_en              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  creado_por             INT,
  actualizado_en         TIMESTAMPTZ,
  actualizado_por        INT,
  CONSTRAINT ck_productos_caducidad CHECK (controla_existencia OR NOT controla_caducidad)
);
CREATE INDEX ix_productos_nombre ON tbl_productos (lower(nombre));

CREATE TABLE tbl_productos_codigos (
  id             INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  id_producto    INT NOT NULL REFERENCES tbl_productos ON DELETE CASCADE,
  codigo_barras  VARCHAR(50) NOT NULL UNIQUE,
  factor         NUMERIC(12,3) NOT NULL DEFAULT 1 CHECK (factor > 0),
  es_principal   BOOLEAN NOT NULL DEFAULT FALSE
);
CREATE UNIQUE INDEX ux_productos_codigos_principal ON tbl_productos_codigos (id_producto) WHERE es_principal;

CREATE TABLE tbl_productos_precios (
  id              BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  id_producto     INT NOT NULL REFERENCES tbl_productos,
  id_sucursal     INT NOT NULL REFERENCES tbl_sucursales,
  precio          NUMERIC(14,2) NOT NULL CHECK (precio >= 0),
  vigente_desde   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  vigente_hasta   TIMESTAMPTZ,
  registrado_por  INT REFERENCES tbl_usuarios
);
CREATE UNIQUE INDEX ux_productos_precios_vigente ON tbl_productos_precios (id_producto, id_sucursal) WHERE vigente_hasta IS NULL;

-- -----------------------------------------------------------------------------
-- 3.8 PROVEEDORES, CLIENTES Y CONTACTOS
-- -----------------------------------------------------------------------------
CREATE TABLE tbl_proveedores (
  id               INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  codigo           VARCHAR(20)  NOT NULL UNIQUE,
  nombre           VARCHAR(150) NOT NULL,
  razon_social     VARCHAR(150),
  rtn              VARCHAR(14),
  telefono         VARCHAR(30),
  correo           VARCHAR(120),
  direccion        TEXT,
  dias_credito     SMALLINT NOT NULL DEFAULT 0 CHECK (dias_credito >= 0),
  dias_visita      VARCHAR(40),
  observacion      TEXT,
  activo           BOOLEAN NOT NULL DEFAULT TRUE,
  creado_en        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  creado_por       INT,
  actualizado_en   TIMESTAMPTZ,
  actualizado_por  INT
);

CREATE TABLE tbl_clientes (
  id               INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  codigo           VARCHAR(20)  NOT NULL UNIQUE,
  nombre           VARCHAR(150) NOT NULL,
  rtn              VARCHAR(14),
  identidad        VARCHAR(13),
  telefono         VARCHAR(30),
  correo           VARCHAR(120),
  direccion        TEXT,
  permite_credito  BOOLEAN NOT NULL DEFAULT FALSE,
  limite_credito   NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (limite_credito >= 0),
  dias_credito     SMALLINT NOT NULL DEFAULT 0 CHECK (dias_credito >= 0),
  es_exonerado     BOOLEAN NOT NULL DEFAULT FALSE,
  observacion      TEXT,
  activo           BOOLEAN NOT NULL DEFAULT TRUE,
  creado_en        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  creado_por       INT,
  actualizado_en   TIMESTAMPTZ,
  actualizado_por  INT
);

CREATE TABLE tbl_contactos (
  id               INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  id_proveedor     INT REFERENCES tbl_proveedores ON DELETE CASCADE,
  id_cliente       INT REFERENCES tbl_clientes ON DELETE CASCADE,
  nombre           VARCHAR(120) NOT NULL,
  cargo            VARCHAR(60),
  telefono         VARCHAR(30),
  correo           VARCHAR(120),
  es_principal     BOOLEAN NOT NULL DEFAULT FALSE,
  observacion      TEXT,
  activo           BOOLEAN NOT NULL DEFAULT TRUE,
  creado_en        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  creado_por       INT,
  actualizado_en   TIMESTAMPTZ,
  actualizado_por  INT,
  CONSTRAINT ck_contactos_duenio CHECK (num_nonnulls(id_proveedor, id_cliente) = 1)
);

CREATE TABLE tbl_productos_proveedores (
  id_producto       INT NOT NULL REFERENCES tbl_productos ON DELETE CASCADE,
  id_proveedor      INT NOT NULL REFERENCES tbl_proveedores ON DELETE CASCADE,
  codigo_proveedor  VARCHAR(50),
  ultimo_costo      NUMERIC(14,4),
  ultima_compra     DATE,
  es_preferido      BOOLEAN NOT NULL DEFAULT FALSE,
  PRIMARY KEY (id_producto, id_proveedor)
);
CREATE UNIQUE INDEX ux_productos_proveedores_preferido ON tbl_productos_proveedores (id_producto) WHERE es_preferido;

-- -----------------------------------------------------------------------------
-- 3.9 COMPRAS
-- -----------------------------------------------------------------------------
CREATE TABLE tbl_compras (
  id                  BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  id_sucursal         INT NOT NULL REFERENCES tbl_sucursales,
  id_proveedor        INT NOT NULL REFERENCES tbl_proveedores,
  numero_factura      VARCHAR(25),
  cai_proveedor       VARCHAR(40),
  fecha               TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  condicion           VARCHAR(10) NOT NULL DEFAULT 'contado' CHECK (condicion IN ('contado', 'credito')),
  fecha_vencimiento   DATE,
  id_moneda           INT NOT NULL REFERENCES tbl_monedas,
  tasa_cambio         NUMERIC(14,6) NOT NULL DEFAULT 1 CHECK (tasa_cambio > 0),
  importe_exento      NUMERIC(14,2) NOT NULL DEFAULT 0,
  importe_gravado_15  NUMERIC(14,2) NOT NULL DEFAULT 0,
  importe_gravado_18  NUMERIC(14,2) NOT NULL DEFAULT 0,
  isv_15              NUMERIC(14,2) NOT NULL DEFAULT 0,
  isv_18              NUMERIC(14,2) NOT NULL DEFAULT 0,
  descuento           NUMERIC(14,2) NOT NULL DEFAULT 0,
  total               NUMERIC(14,2) NOT NULL DEFAULT 0,
  saldo               NUMERIC(14,2) NOT NULL DEFAULT 0,
  estado              VARCHAR(10) NOT NULL DEFAULT 'borrador' CHECK (estado IN ('borrador', 'recibida', 'anulada')),
  observacion         TEXT,
  id_usuario          INT NOT NULL REFERENCES tbl_usuarios,
  anulada_por         INT REFERENCES tbl_usuarios,
  anulada_en          TIMESTAMPTZ,
  motivo_anulacion    TEXT
);
CREATE INDEX ix_compras_sucursal_fecha ON tbl_compras (id_sucursal, fecha);
CREATE INDEX ix_compras_proveedor ON tbl_compras (id_proveedor) WHERE saldo > 0;

CREATE TABLE tbl_compras_det (
  id                   BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  id_compra            BIGINT NOT NULL REFERENCES tbl_compras ON DELETE CASCADE,
  id_producto          INT NOT NULL REFERENCES tbl_productos,
  cantidad             NUMERIC(12,3) NOT NULL CHECK (cantidad > 0),
  costo_unitario       NUMERIC(14,4) NOT NULL CHECK (costo_unitario >= 0),
  descuento            NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (descuento >= 0),
  porcentaje_impuesto  NUMERIC(5,2)  NOT NULL,   -- si no se envía, lo toma del producto (trigger)
  impuesto             NUMERIC(14,2) NOT NULL DEFAULT 0,
  total                NUMERIC(14,2) NOT NULL DEFAULT 0,
  numero_lote          VARCHAR(40),
  fecha_caducidad      DATE
);
CREATE INDEX ix_compras_det_compra ON tbl_compras_det (id_compra);

-- -----------------------------------------------------------------------------
-- 3.7 INVENTARIO, LOTES Y CADUCIDAD
-- -----------------------------------------------------------------------------
CREATE TABLE tbl_inventario (
  id_sucursal     INT NOT NULL REFERENCES tbl_sucursales,
  id_producto     INT NOT NULL REFERENCES tbl_productos,
  existencia      NUMERIC(12,3) NOT NULL DEFAULT 0,
  stock_minimo    NUMERIC(12,3) NOT NULL DEFAULT 0 CHECK (stock_minimo >= 0),
  stock_maximo    NUMERIC(12,3) CHECK (stock_maximo >= 0),
  costo_promedio  NUMERIC(14,4) NOT NULL DEFAULT 0,
  ubicacion       VARCHAR(40),
  actualizado_en  TIMESTAMPTZ,
  PRIMARY KEY (id_sucursal, id_producto)
);

CREATE TABLE tbl_inventario_lotes (
  id               BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  id_sucursal      INT NOT NULL REFERENCES tbl_sucursales,
  id_producto      INT NOT NULL REFERENCES tbl_productos,
  numero_lote      VARCHAR(40),
  fecha_caducidad  DATE NOT NULL,
  fecha_ingreso    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  existencia       NUMERIC(12,3) NOT NULL DEFAULT 0 CHECK (existencia >= 0),
  costo_unitario   NUMERIC(14,4) NOT NULL DEFAULT 0,
  id_compra_det    BIGINT REFERENCES tbl_compras_det,
  agotado          BOOLEAN NOT NULL DEFAULT TRUE,
  CONSTRAINT ux_inventario_lotes UNIQUE NULLS NOT DISTINCT (id_sucursal, id_producto, numero_lote, fecha_caducidad)
);
CREATE INDEX ix_inventario_lotes_fefo ON tbl_inventario_lotes (id_sucursal, id_producto, fecha_caducidad) WHERE NOT agotado;

CREATE TABLE tbl_inventario_movimientos_tipos (
  id      INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  codigo  VARCHAR(15) NOT NULL UNIQUE,
  nombre  VARCHAR(60) NOT NULL,
  efecto  SMALLINT NOT NULL CHECK (efecto IN (1, -1))
);

CREATE TABLE tbl_inventario_movimientos (
  id                     BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  fecha                  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  id_sucursal            INT NOT NULL REFERENCES tbl_sucursales,
  id_producto            INT NOT NULL REFERENCES tbl_productos,
  id_lote                BIGINT REFERENCES tbl_inventario_lotes,
  id_movimiento_tipo     INT NOT NULL REFERENCES tbl_inventario_movimientos_tipos,
  cantidad               NUMERIC(12,3) NOT NULL CHECK (cantidad > 0),
  costo_unitario         NUMERIC(14,4) NOT NULL DEFAULT 0,
  existencia_resultante  NUMERIC(12,3) NOT NULL,   -- lo calcula el trigger
  origen_tabla           VARCHAR(40),
  origen_id              BIGINT,
  origen_det_id          BIGINT,
  id_usuario             INT REFERENCES tbl_usuarios,
  observacion            TEXT
);
CREATE INDEX ix_movimientos_producto ON tbl_inventario_movimientos (id_sucursal, id_producto, fecha);
CREATE INDEX ix_movimientos_origen ON tbl_inventario_movimientos (origen_tabla, origen_id);
CREATE INDEX ix_movimientos_fecha ON tbl_inventario_movimientos (fecha);

CREATE TABLE tbl_inventario_ajustes (
  id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  id_sucursal   INT NOT NULL REFERENCES tbl_sucursales,
  fecha         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  motivo        VARCHAR(20) NOT NULL CHECK (motivo IN
                ('conteo', 'merma', 'caducado', 'danado', 'correccion', 'inicial')),
  observacion   TEXT,
  estado        VARCHAR(10) NOT NULL DEFAULT 'borrador' CHECK (estado IN ('borrador', 'aplicado', 'anulado')),
  id_usuario    INT NOT NULL REFERENCES tbl_usuarios,
  aplicado_por  INT REFERENCES tbl_usuarios,
  aplicado_en   TIMESTAMPTZ
);

CREATE TABLE tbl_inventario_ajustes_det (
  id                    BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  id_inventario_ajuste  BIGINT NOT NULL REFERENCES tbl_inventario_ajustes ON DELETE CASCADE,
  id_producto           INT NOT NULL REFERENCES tbl_productos,
  id_lote               BIGINT REFERENCES tbl_inventario_lotes,
  numero_lote           VARCHAR(40),
  fecha_caducidad       DATE,
  existencia_sistema    NUMERIC(12,3) NOT NULL DEFAULT 0,   -- la llena el trigger
  existencia_fisica     NUMERIC(12,3) NOT NULL CHECK (existencia_fisica >= 0),
  diferencia            NUMERIC(12,3) NOT NULL DEFAULT 0,   -- la calcula el trigger
  costo_unitario        NUMERIC(14,4)                       -- si no se envía: costo promedio
);
CREATE INDEX ix_ajustes_det_ajuste ON tbl_inventario_ajustes_det (id_inventario_ajuste);

CREATE TABLE tbl_inventario_traslados (
  id                   BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  id_sucursal_origen   INT NOT NULL REFERENCES tbl_sucursales,
  id_sucursal_destino  INT NOT NULL REFERENCES tbl_sucursales,
  fecha_envio          TIMESTAMPTZ,
  fecha_recepcion      TIMESTAMPTZ,
  estado               VARCHAR(12) NOT NULL DEFAULT 'borrador' CHECK (estado IN
                       ('borrador', 'enviado', 'recibido', 'anulado')),
  id_usuario           INT NOT NULL REFERENCES tbl_usuarios,
  enviado_por          INT REFERENCES tbl_usuarios,
  recibido_por         INT REFERENCES tbl_usuarios,
  observacion          TEXT,
  CONSTRAINT ck_traslados_sucursales CHECK (id_sucursal_origen <> id_sucursal_destino)
);

CREATE TABLE tbl_inventario_traslados_det (
  id                      BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  id_inventario_traslado  BIGINT NOT NULL REFERENCES tbl_inventario_traslados ON DELETE CASCADE,
  id_producto             INT NOT NULL REFERENCES tbl_productos,
  id_lote_origen          BIGINT REFERENCES tbl_inventario_lotes,
  cantidad_enviada        NUMERIC(12,3) NOT NULL CHECK (cantidad_enviada > 0),
  cantidad_recibida       NUMERIC(12,3) CHECK (cantidad_recibida >= 0),
  costo_unitario          NUMERIC(14,4) NOT NULL DEFAULT 0   -- lo llena el trigger al enviar
);
CREATE INDEX ix_traslados_det_traslado ON tbl_inventario_traslados_det (id_inventario_traslado);

-- -----------------------------------------------------------------------------
-- 3.11 CAJA (turnos)
-- -----------------------------------------------------------------------------
CREATE TABLE tbl_cajas_turnos (
  id              BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  id_caja         INT NOT NULL REFERENCES tbl_cajas,
  id_usuario      INT NOT NULL REFERENCES tbl_usuarios,
  fecha_apertura  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  monto_inicial   NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (monto_inicial >= 0),
  fecha_cierre    TIMESTAMPTZ,
  monto_esperado  NUMERIC(14,2),
  monto_contado   NUMERIC(14,2),
  diferencia      NUMERIC(14,2),
  estado          VARCHAR(10) NOT NULL DEFAULT 'abierto' CHECK (estado IN ('abierto', 'cerrado')),
  observacion     TEXT
);
CREATE UNIQUE INDEX ux_cajas_turnos_abierto ON tbl_cajas_turnos (id_caja) WHERE estado = 'abierto';

-- -----------------------------------------------------------------------------
-- 3.10 VENTAS
-- -----------------------------------------------------------------------------
CREATE TABLE tbl_ventas (
  id                       BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  id_sucursal              INT NOT NULL REFERENCES tbl_sucursales,
  id_caja_turno            BIGINT NOT NULL REFERENCES tbl_cajas_turnos,
  id_documento_tipo        INT NOT NULL REFERENCES tbl_documentos_tipos,
  id_documento_numeracion  INT REFERENCES tbl_documentos_numeracion,   -- al confirmar
  correlativo              BIGINT,                                     -- al confirmar
  numero_documento         VARCHAR(25),                                -- al confirmar
  fecha                    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  id_cliente               INT NOT NULL REFERENCES tbl_clientes,
  nombre_cliente           VARCHAR(150),
  rtn_cliente              VARCHAR(14),
  id_usuario               INT NOT NULL REFERENCES tbl_usuarios,
  condicion                VARCHAR(10) NOT NULL DEFAULT 'contado' CHECK (condicion IN ('contado', 'credito')),
  fecha_vencimiento        DATE,
  id_moneda                INT NOT NULL REFERENCES tbl_monedas,
  tasa_cambio              NUMERIC(14,6) NOT NULL DEFAULT 1 CHECK (tasa_cambio > 0),
  es_exonerada             BOOLEAN NOT NULL DEFAULT FALSE,
  orden_compra_exenta      VARCHAR(40),
  constancia_exonerado     VARCHAR(40),
  registro_sag             VARCHAR(40),
  importe_exento           NUMERIC(14,2) NOT NULL DEFAULT 0,
  importe_exonerado        NUMERIC(14,2) NOT NULL DEFAULT 0,
  importe_gravado_15       NUMERIC(14,2) NOT NULL DEFAULT 0,
  importe_gravado_18       NUMERIC(14,2) NOT NULL DEFAULT 0,
  isv_15                   NUMERIC(14,2) NOT NULL DEFAULT 0,
  isv_18                   NUMERIC(14,2) NOT NULL DEFAULT 0,
  descuento                NUMERIC(14,2) NOT NULL DEFAULT 0,
  total                    NUMERIC(14,2) NOT NULL DEFAULT 0,
  saldo                    NUMERIC(14,2) NOT NULL DEFAULT 0,
  estado                   VARCHAR(12) NOT NULL DEFAULT 'en_proceso' CHECK (estado IN
                           ('en_proceso', 'pagada', 'pendiente', 'anulada')),
  anulada_por              INT REFERENCES tbl_usuarios,
  anulada_en               TIMESTAMPTZ,
  motivo_anulacion         TEXT,
  CONSTRAINT ux_ventas_correlativo UNIQUE (id_documento_numeracion, correlativo)
);
CREATE INDEX ix_ventas_sucursal_fecha ON tbl_ventas (id_sucursal, fecha);
CREATE INDEX ix_ventas_cliente ON tbl_ventas (id_cliente) WHERE saldo > 0;
CREATE INDEX ix_ventas_turno ON tbl_ventas (id_caja_turno);

CREATE TABLE tbl_ventas_det (
  id                   BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  id_venta             BIGINT NOT NULL REFERENCES tbl_ventas ON DELETE CASCADE,
  id_producto          INT NOT NULL REFERENCES tbl_productos,
  cantidad             NUMERIC(12,3) NOT NULL CHECK (cantidad > 0),
  precio_unitario      NUMERIC(14,2) NOT NULL CHECK (precio_unitario >= 0),  -- si no se envía: precio vigente
  costo_unitario       NUMERIC(14,4) NOT NULL DEFAULT 0,                     -- lo llena el trigger
  descuento            NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (descuento >= 0),
  porcentaje_impuesto  NUMERIC(5,2)  NOT NULL DEFAULT 0,                     -- lo llena el trigger
  impuesto             NUMERIC(14,2) NOT NULL DEFAULT 0,                     -- lo calcula el trigger
  total                NUMERIC(14,2) NOT NULL DEFAULT 0                      -- lo calcula el trigger
);
CREATE INDEX ix_ventas_det_venta ON tbl_ventas_det (id_venta);
CREATE INDEX ix_ventas_det_producto ON tbl_ventas_det (id_producto);

CREATE TABLE tbl_ventas_pagos (
  id              BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  id_venta        BIGINT NOT NULL REFERENCES tbl_ventas ON DELETE CASCADE,
  id_forma_pago   INT NOT NULL REFERENCES tbl_formas_pago,
  id_moneda       INT NOT NULL REFERENCES tbl_monedas,
  tasa_cambio     NUMERIC(14,6) NOT NULL DEFAULT 1 CHECK (tasa_cambio > 0),
  monto_recibido  NUMERIC(14,2) NOT NULL CHECK (monto_recibido >= 0),   -- en la moneda del pago
  monto_aplicado  NUMERIC(14,2) NOT NULL CHECK (monto_aplicado >= 0),   -- en la moneda de la venta
  cambio          NUMERIC(14,2) NOT NULL DEFAULT 0,                     -- lo calcula el trigger
  referencia      VARCHAR(60)
);
CREATE INDEX ix_ventas_pagos_venta ON tbl_ventas_pagos (id_venta);

CREATE TABLE tbl_ventas_devoluciones (
  id                  BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  id_venta            BIGINT NOT NULL REFERENCES tbl_ventas,
  id_sucursal         INT NOT NULL REFERENCES tbl_sucursales,
  fecha               TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  motivo              TEXT,
  regresa_inventario  BOOLEAN NOT NULL DEFAULT TRUE,
  forma_reembolso     VARCHAR(15) NOT NULL CHECK (forma_reembolso IN ('efectivo', 'abono_credito', 'cambio')),
  id_nota_credito     BIGINT REFERENCES tbl_ventas,
  total               NUMERIC(14,2) NOT NULL DEFAULT 0,   -- lo calcula el trigger
  estado              VARCHAR(10) NOT NULL DEFAULT 'borrador' CHECK (estado IN ('borrador', 'aplicada', 'anulada')),
  id_usuario          INT NOT NULL REFERENCES tbl_usuarios,
  id_caja_turno       BIGINT REFERENCES tbl_cajas_turnos
);

CREATE TABLE tbl_ventas_devoluciones_det (
  id                   BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  id_venta_devolucion  BIGINT NOT NULL REFERENCES tbl_ventas_devoluciones ON DELETE CASCADE,
  id_venta_det         BIGINT NOT NULL REFERENCES tbl_ventas_det,
  cantidad             NUMERIC(12,3) NOT NULL CHECK (cantidad > 0),
  total                NUMERIC(14,2) NOT NULL DEFAULT 0   -- lo calcula el trigger
);

-- -----------------------------------------------------------------------------
-- 3.11 CAJA (movimientos de efectivo)
-- -----------------------------------------------------------------------------
CREATE TABLE tbl_cajas_movimientos (
  id             BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  id_caja_turno  BIGINT NOT NULL REFERENCES tbl_cajas_turnos,
  fecha          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  tipo           VARCHAR(10) NOT NULL CHECK (tipo IN ('entrada', 'salida')),
  concepto       VARCHAR(120) NOT NULL,
  monto          NUMERIC(14,2) NOT NULL CHECK (monto > 0),
  id_usuario     INT NOT NULL REFERENCES tbl_usuarios
);

-- -----------------------------------------------------------------------------
-- 3.12 CUENTAS POR COBRAR Y POR PAGAR
-- -----------------------------------------------------------------------------
CREATE TABLE tbl_clientes_abonos (
  id             BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  id_cliente     INT NOT NULL REFERENCES tbl_clientes,
  id_venta       BIGINT NOT NULL REFERENCES tbl_ventas,
  fecha          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  id_forma_pago  INT NOT NULL REFERENCES tbl_formas_pago,
  id_moneda      INT NOT NULL REFERENCES tbl_monedas,
  tasa_cambio    NUMERIC(14,6) NOT NULL DEFAULT 1 CHECK (tasa_cambio > 0),
  monto          NUMERIC(14,2) NOT NULL CHECK (monto > 0),
  referencia     VARCHAR(60),
  id_caja_turno  BIGINT REFERENCES tbl_cajas_turnos,
  id_usuario     INT NOT NULL REFERENCES tbl_usuarios,
  anulado        BOOLEAN NOT NULL DEFAULT FALSE
);
CREATE INDEX ix_clientes_abonos_venta ON tbl_clientes_abonos (id_venta);

CREATE TABLE tbl_proveedores_pagos (
  id             BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  id_proveedor   INT NOT NULL REFERENCES tbl_proveedores,
  id_compra      BIGINT NOT NULL REFERENCES tbl_compras,
  fecha          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  id_forma_pago  INT NOT NULL REFERENCES tbl_formas_pago,
  id_moneda      INT NOT NULL REFERENCES tbl_monedas,
  tasa_cambio    NUMERIC(14,6) NOT NULL DEFAULT 1 CHECK (tasa_cambio > 0),
  monto          NUMERIC(14,2) NOT NULL CHECK (monto > 0),
  referencia     VARCHAR(60),
  id_caja_turno  BIGINT REFERENCES tbl_cajas_turnos,
  id_usuario     INT NOT NULL REFERENCES tbl_usuarios,
  anulado        BOOLEAN NOT NULL DEFAULT FALSE
);
CREATE INDEX ix_proveedores_pagos_compra ON tbl_proveedores_pagos (id_compra);

-- -----------------------------------------------------------------------------
-- 3.13 BITÁCORA
-- -----------------------------------------------------------------------------
CREATE TABLE tbl_bitacora (
  id             BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  fecha          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  id_usuario     INT REFERENCES tbl_usuarios,
  id_sucursal    INT REFERENCES tbl_sucursales,
  accion         VARCHAR(30) NOT NULL,
  tabla          VARCHAR(40),
  id_registro    BIGINT,
  datos_antes    JSONB,
  datos_despues  JSONB,
  ip             VARCHAR(45)
);
CREATE INDEX ix_bitacora_fecha ON tbl_bitacora (fecha);
CREATE INDEX ix_bitacora_registro ON tbl_bitacora (tabla, id_registro);

-- -----------------------------------------------------------------------------
-- Llaves foráneas de las columnas de control (creado_por, actualizado_por).
-- Se agregan al final porque tbl_usuarios se crea después de algunas tablas.
-- -----------------------------------------------------------------------------
DO $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN
    SELECT table_name, column_name
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name LIKE 'tbl\_%'
      AND column_name IN ('creado_por', 'actualizado_por')
  LOOP
    EXECUTE format('ALTER TABLE %I ADD CONSTRAINT %I FOREIGN KEY (%I) REFERENCES tbl_usuarios (id)',
                   r.table_name, 'fk_' || r.table_name || '_' || r.column_name, r.column_name);
  END LOOP;
END $$;
