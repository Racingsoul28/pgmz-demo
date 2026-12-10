-- =============================================================================
-- PGMZ · 05 · DATOS INICIALES
-- Catálogos que el sistema necesita para funcionar desde el primer día.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Sucursal, caja y monedas
-- -----------------------------------------------------------------------------
INSERT INTO tbl_sucursales (codigo, nombre, codigo_establecimiento, es_principal)
VALUES ('SUC01', 'Sucursal principal', '000', TRUE);

INSERT INTO tbl_cajas (id_sucursal, nombre, punto_emision)
SELECT id, 'Caja 1', '001' FROM tbl_sucursales WHERE codigo = 'SUC01';

INSERT INTO tbl_monedas (codigo, codigo_iso, nombre, simbolo, decimales, es_principal) VALUES
  ('LPS', 'HNL', 'Lempira',               'L.', 2, TRUE),
  ('USD', 'USD', 'Dólar estadounidense',  '$',  2, FALSE);

-- -----------------------------------------------------------------------------
-- Impuestos, formas de pago y documentos
-- -----------------------------------------------------------------------------
INSERT INTO tbl_impuestos (codigo, nombre, porcentaje) VALUES
  ('ISV15',  'ISV 15 %', 15.00),
  ('ISV18',  'ISV 18 %', 18.00),   -- bebidas alcohólicas y tabaco
  ('EXENTO', 'Exento',    0.00);

INSERT INTO tbl_formas_pago (nombre, es_efectivo, es_credito, requiere_referencia) VALUES
  ('Efectivo',      TRUE,  FALSE, FALSE),
  ('Tarjeta',       FALSE, FALSE, TRUE),
  ('Transferencia', FALSE, FALSE, TRUE),
  ('Crédito',       FALSE, TRUE,  FALSE);

-- Códigos SAR: verificar con el contador antes de emitir facturas reales
INSERT INTO tbl_documentos_tipos (codigo, codigo_sar, nombre, es_fiscal) VALUES
  ('FACTURA', '01', 'Factura',         TRUE),
  ('NC',      '03', 'Nota de crédito', TRUE),
  ('TICKET',  NULL, 'Ticket interno',  FALSE);

-- Numeración del ticket interno (no fiscal) para poder vender desde el inicio.
-- La numeración de FACTURA se registra con el CAI que entregue el SAR.
INSERT INTO tbl_documentos_numeracion (id_caja, id_documento_tipo, rango_inicial, rango_final, numero_actual)
SELECT c.id, t.id, 1, 99999999, 0
FROM tbl_cajas c, tbl_documentos_tipos t
WHERE c.nombre = 'Caja 1' AND t.codigo = 'TICKET';

-- -----------------------------------------------------------------------------
-- Productos: unidades y categorías básicas
-- -----------------------------------------------------------------------------
INSERT INTO tbl_productos_unidades (codigo, nombre, permite_decimales) VALUES
  ('UND', 'Unidad',    FALSE),
  ('LB',  'Libra',     TRUE),
  ('KG',  'Kilogramo', TRUE),
  ('LT',  'Litro',     TRUE),
  ('CJA', 'Caja',      FALSE),
  ('PAQ', 'Paquete',   FALSE);

INSERT INTO tbl_productos_categorias (nombre) VALUES
  ('Abarrotes'), ('Lácteos y huevos'), ('Bebidas'), ('Panadería'), ('Carnes y embutidos'),
  ('Frutas y verduras'), ('Snacks y golosinas'), ('Limpieza'), ('Higiene personal'), ('Otros');

-- -----------------------------------------------------------------------------
-- Inventario: tipos de movimiento del kardex
-- -----------------------------------------------------------------------------
INSERT INTO tbl_inventario_movimientos_tipos (codigo, nombre, efecto) VALUES
  ('COMPRA',        'Compra',                      1),
  ('VENTA',         'Venta',                      -1),
  ('DEV_CLIENTE',   'Devolución de cliente',       1),
  ('DEV_PROVEEDOR', 'Devolución a proveedor',     -1),
  ('AJUSTE_ENT',    'Ajuste de entrada',           1),
  ('AJUSTE_SAL',    'Ajuste de salida',           -1),
  ('CADUCADO',      'Baja por caducidad',         -1),
  ('MERMA',         'Merma o daño',               -1),
  ('TRASLADO_ENT',  'Traslado recibido',           1),
  ('TRASLADO_SAL',  'Traslado enviado',           -1),
  ('INICIAL',       'Inventario inicial',          1),
  ('ANULA_VENTA',   'Anulación de venta',          1),
  ('ANULA_COMPRA',  'Anulación de compra',        -1);

-- -----------------------------------------------------------------------------
-- Permisos
-- -----------------------------------------------------------------------------
INSERT INTO tbl_permisos (codigo, modulo, nombre) VALUES
  ('ventas.ver',             'ventas',      'Ver ventas'),
  ('ventas.crear',           'ventas',      'Registrar ventas'),
  ('ventas.credito',         'ventas',      'Vender al crédito'),
  ('ventas.descuento',       'ventas',      'Aplicar descuentos'),
  ('ventas.anular',          'ventas',      'Anular ventas'),
  ('ventas.devoluciones',    'ventas',      'Registrar devoluciones'),
  ('compras.ver',            'compras',     'Ver compras'),
  ('compras.crear',          'compras',     'Registrar compras'),
  ('compras.anular',         'compras',     'Anular compras'),
  ('compras.pagos',          'compras',     'Registrar pagos a proveedores'),
  ('inventario.ver',         'inventario',  'Ver existencias'),
  ('inventario.kardex',      'inventario',  'Ver el kardex'),
  ('inventario.ajustes',     'inventario',  'Registrar ajustes de inventario'),
  ('inventario.traslados',   'inventario',  'Registrar traslados entre sucursales'),
  ('productos.ver',          'productos',   'Ver productos'),
  ('productos.editar',       'productos',   'Crear y editar productos'),
  ('productos.precios',      'productos',   'Cambiar precios'),
  ('proveedores.ver',        'proveedores', 'Ver proveedores'),
  ('proveedores.editar',     'proveedores', 'Crear y editar proveedores'),
  ('clientes.ver',           'clientes',    'Ver clientes'),
  ('clientes.editar',        'clientes',    'Crear y editar clientes'),
  ('clientes.abonos',        'clientes',    'Registrar abonos de clientes'),
  ('caja.operar',            'caja',        'Abrir y cerrar su turno de caja'),
  ('caja.movimientos',       'caja',        'Registrar entradas y salidas de efectivo'),
  ('caja.supervisar',        'caja',        'Ver y cerrar turnos de otros cajeros'),
  ('sucursales.ver',         'sucursales',  'Ver sucursales'),
  ('sucursales.editar',      'sucursales',  'Crear y editar sucursales y cajas'),
  ('usuarios.ver',           'usuarios',    'Ver usuarios'),
  ('usuarios.editar',        'usuarios',    'Crear y editar usuarios'),
  ('usuarios.permisos',      'usuarios',    'Asignar tipos y permisos'),
  ('usuarios.sesiones',      'usuarios',    'Ver y cerrar sesiones'),
  ('parametros.ver',         'parametros',  'Ver parámetros'),
  ('parametros.editar',      'parametros',  'Editar parámetros generales'),
  ('parametros.facturacion', 'parametros',  'Configurar facturación (CAI)'),
  ('reportes.ver',           'reportes',    'Ver reportes'),
  ('reportes.fiscales',      'reportes',    'Ver libros fiscales');

-- -----------------------------------------------------------------------------
-- Tipos de usuario y su perfil de permisos
-- -----------------------------------------------------------------------------
INSERT INTO tbl_usuarios_tipos (nombre, descripcion) VALUES
  ('Administrador', 'Acceso completo al sistema'),
  ('Supervisor',    'Opera y supervisa la tienda; no administra usuarios ni configuración'),
  ('Cajero',        'Ventas, cobros y su turno de caja'),
  ('Bodeguero',     'Compras, existencias, ajustes y traslados');

-- Administrador: todo
INSERT INTO tbl_permisos_perfiles (id_usuario_tipo, id_permiso)
SELECT t.id, p.id FROM tbl_usuarios_tipos t CROSS JOIN tbl_permisos p
WHERE t.nombre = 'Administrador';

-- Supervisor: todo excepto administración de usuarios y configuración
INSERT INTO tbl_permisos_perfiles (id_usuario_tipo, id_permiso)
SELECT t.id, p.id FROM tbl_usuarios_tipos t CROSS JOIN tbl_permisos p
WHERE t.nombre = 'Supervisor'
  AND p.codigo NOT IN ('usuarios.editar', 'usuarios.permisos', 'usuarios.sesiones',
                       'parametros.editar', 'parametros.facturacion', 'sucursales.editar');

INSERT INTO tbl_permisos_perfiles (id_usuario_tipo, id_permiso)
SELECT t.id, p.id FROM tbl_usuarios_tipos t CROSS JOIN tbl_permisos p
WHERE t.nombre = 'Cajero'
  AND p.codigo IN ('ventas.ver', 'ventas.crear', 'ventas.credito', 'caja.operar', 'caja.movimientos',
                   'clientes.ver', 'clientes.abonos', 'productos.ver', 'inventario.ver');

INSERT INTO tbl_permisos_perfiles (id_usuario_tipo, id_permiso)
SELECT t.id, p.id FROM tbl_usuarios_tipos t CROSS JOIN tbl_permisos p
WHERE t.nombre = 'Bodeguero'
  AND p.codigo IN ('compras.ver', 'compras.crear', 'inventario.ver', 'inventario.kardex',
                   'inventario.ajustes', 'inventario.traslados', 'productos.ver', 'proveedores.ver');

-- -----------------------------------------------------------------------------
-- Usuario administrador inicial
-- Contraseña temporal: admin123 (bcrypt). Se pide cambiarla al primer ingreso.
-- -----------------------------------------------------------------------------
INSERT INTO tbl_usuarios (usuario, nombre, hash_contrasena, id_usuario_tipo, id_sucursal, debe_cambiar_contrasena)
SELECT 'admin', 'Administrador', crypt('admin123', gen_salt('bf', 10)), t.id, s.id, TRUE
FROM tbl_usuarios_tipos t, tbl_sucursales s
WHERE t.nombre = 'Administrador' AND s.codigo = 'SUC01';

INSERT INTO tbl_usuarios_sucursales (id_usuario, id_sucursal)
SELECT u.id, s.id FROM tbl_usuarios u, tbl_sucursales s
WHERE u.usuario = 'admin' AND s.codigo = 'SUC01';

-- -----------------------------------------------------------------------------
-- Cliente genérico
-- -----------------------------------------------------------------------------
INSERT INTO tbl_clientes (codigo, nombre) VALUES ('CF', 'Consumidor final');

-- -----------------------------------------------------------------------------
-- Parámetros
-- -----------------------------------------------------------------------------
INSERT INTO tbl_parametros_tipos (titulo, descripcion, id_permiso, orden)
SELECT v.titulo, v.descripcion, p.id, v.orden
FROM (VALUES
  ('Negocio',     'Datos generales del negocio',             'parametros.ver',         1),
  ('Regional',    'Idioma, zona horaria y formato',          'parametros.ver',         2),
  ('Ventas',      'Reglas del punto de venta',               'parametros.ver',         3),
  ('Inventario',  'Existencias y caducidad',                 'parametros.ver',         4),
  ('Facturación', 'Avisos de numeración fiscal (CAI)',       'parametros.facturacion', 5),
  ('Seguridad',   'Sesiones y acceso',                       'parametros.editar',      6)
) AS v (titulo, descripcion, permiso, orden)
JOIN tbl_permisos p ON p.codigo = v.permiso;

INSERT INTO tbl_parametros (clave, valor, tipo_dato, id_parametro_tipo, nombre, descripcion)
SELECT v.clave, v.valor, v.tipo_dato, t.id, v.nombre, v.descripcion
FROM (VALUES
  ('Negocio',     'negocio_nombre',                   'Pulpería Gomez',        'texto',    'Nombre del negocio',               'Nombre comercial que aparece en pantallas y facturas'),
  ('Negocio',     'negocio_razon_social',             '',                      'texto',    'Razón social',                     NULL),
  ('Negocio',     'negocio_rtn',                      '',                      'texto',    'RTN del negocio',                  'Registro Tributario Nacional (14 dígitos)'),
  ('Negocio',     'negocio_telefono',                 '',                      'texto',    'Teléfono',                         NULL),
  ('Negocio',     'negocio_correo',                   '',                      'texto',    'Correo electrónico',               NULL),
  ('Regional',    'regional_locale',                  'es-HN',                 'texto',    'Formato regional',                 'Formato de números, fechas y moneda'),
  ('Regional',    'regional_zona_horaria',            'America/Tegucigalpa',   'texto',    'Zona horaria',                     NULL),
  ('Ventas',      'ventas_permitir_sin_existencia',   'false',                 'booleano', 'Vender sin existencia',            'Permite existencias negativas en productos sin lotes'),
  ('Ventas',      'ventas_precio_incluye_isv',        'true',                  'booleano', 'Precios con ISV incluido',         'Los precios de venta ya incluyen el ISV'),
  ('Ventas',      'ventas_mensaje_factura',           '¡Gracias por su compra!', 'texto',  'Mensaje al pie de la factura',     NULL),
  ('Inventario',  'inventario_dias_alerta_caducidad', '7',                     'numero',   'Días de aviso de caducidad',       'Avisar cuando falten estos días para que venza un lote'),
  ('Facturación', 'facturacion_alerta_numeros',       '100',                   'numero',   'Aviso de números restantes',       'Avisar cuando queden estos números en el rango del CAI'),
  ('Facturación', 'facturacion_alerta_dias',          '15',                    'numero',   'Aviso de fecha límite',            'Avisar estos días antes de la fecha límite de emisión'),
  ('Seguridad',   'seguridad_duracion_sesion_horas',  '12',                    'numero',   'Duración de la sesión (horas)',    NULL),
  ('Seguridad',   'seguridad_intentos_bloqueo',       '5',                     'numero',   'Intentos antes de bloquear',       'Intentos fallidos de contraseña antes de bloquear al usuario')
) AS v (grupo, clave, valor, tipo_dato, nombre, descripcion)
JOIN tbl_parametros_tipos t ON t.titulo = v.grupo;
