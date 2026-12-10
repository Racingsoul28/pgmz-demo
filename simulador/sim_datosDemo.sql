-- Datos de ejemplo de la demo (se cargan después de database/*.sql, solo la primera vez).
-- Todo es inventado: negocio, RTN, CAI, clientes y proveedores.
-- Las ventas y el turno de caja se crean después por la API (sim_baseDatos.js).

-- ---- Negocio y acceso ---------------------------------------------------------------------
UPDATE tbl_parametros SET valor = 'PGMZ Demo' WHERE clave = 'sistema_nombre';
UPDATE tbl_parametros SET valor = 'Pulpería La Demostración' WHERE clave = 'negocio_nombre';
UPDATE tbl_parametros SET valor = 'Demostración S. de R.L.' WHERE clave = 'negocio_razon_social';
UPDATE tbl_parametros SET valor = '08019999000001' WHERE clave = 'negocio_rtn';
UPDATE tbl_parametros SET valor = '2222-0000' WHERE clave = 'negocio_telefono';
UPDATE tbl_parametros SET valor = 'demo@ejemplo.com' WHERE clave = 'negocio_correo';

-- En la demo el administrador entra directo (sin el cambio obligatorio de la contraseña inicial).
UPDATE tbl_usuarios SET debe_cambiar_contrasena = FALSE WHERE usuario = 'admin';

INSERT INTO tbl_usuarios (usuario, nombre, hash_contrasena, id_usuario_tipo, id_sucursal, debe_cambiar_contrasena)
SELECT 'cajero', 'María Cajera', crypt('cajero123', gen_salt('bf', 6)), t.id, 1, FALSE
FROM tbl_usuarios_tipos t WHERE t.nombre = 'Cajero';
INSERT INTO tbl_usuarios_sucursales (id_usuario, id_sucursal)
SELECT id, 1 FROM tbl_usuarios WHERE usuario = 'cajero';

-- Rango de facturación inventado en la Caja 1 (CAI de ejemplo, válido un año).
INSERT INTO tbl_documentos_numeracion (id_caja, id_documento_tipo, cai, rango_inicial, rango_final, numero_actual,
                                       fecha_autorizacion, fecha_limite_emision, creado_por)
SELECT 1, t.id, 'DEMO00-000000-000000-000000-000000-00', 1, 5000, 0, CURRENT_DATE, CURRENT_DATE + 365, 1
FROM tbl_documentos_tipos t WHERE t.codigo = 'FACTURA';

-- ---- Catálogo -------------------------------------------------------------------------------
INSERT INTO tbl_productos_marcas (nombre) VALUES
  ('Dos Pinos'), ('Sula'), ('Coca-Cola'), ('Bimbo'), ('Maseca'), ('Diana'), ('Xedex'), ('Colgate'), ('Del Campo'), ('Yummies');

CREATE TEMP TABLE tmp_productos (codigo text, nombre text, categoria text, marca text, unidad text, impuesto text,
                                 presentacion text, barras text, precio numeric, existencia numeric, costo numeric, minimo numeric);
INSERT INTO tmp_productos VALUES
  ('ARZ-001', 'Arroz blanco',             'Abarrotes',          'Del Campo', 'LB',  'EXENTO', 'Libra',        '7421000000017', 14.00, 120, 10.50, 20),
  ('FRJ-001', 'Frijol rojo',              'Abarrotes',          'Del Campo', 'LB',  'EXENTO', 'Libra',        '7421000000024', 18.00,  90, 13.00, 20),
  ('AZU-001', 'Azúcar blanca',            'Abarrotes',          NULL,        'LB',  'EXENTO', 'Libra',        '7421000000031', 12.00, 100,  9.00, 25),
  ('ACE-001', 'Aceite vegetal 900 ml',    'Abarrotes',          NULL,        'UND', 'ISV15',  '900 ml',       '7421000000048', 62.00,  36, 48.00, 10),
  ('HAR-001', 'Harina de maíz 1 kg',      'Abarrotes',          'Maseca',    'UND', 'EXENTO', '1 kg',         '7421000000055', 32.00,  40, 25.00, 10),
  ('CAF-001', 'Café molido 200 g',        'Abarrotes',          NULL,        'UND', 'ISV15',  '200 g',        '7421000000062', 55.00,  24, 41.00,  6),
  ('SAL-001', 'Sal yodada 1 lb',          'Abarrotes',          NULL,        'UND', 'EXENTO', '1 lb',         '7421000000079',  8.00,  50,  5.50, 10),
  ('LEC-001', 'Leche entera 1 L',         'Lácteos y huevos',   'Dos Pinos', 'UND', 'EXENTO', '1 litro',      '7421000000086', 34.00,  48, 27.00, 12),
  ('LEC-002', 'Leche semidescremada 1 L', 'Lácteos y huevos',   'Sula',      'UND', 'EXENTO', '1 litro',      '7421000000093', 33.00,  30, 26.00, 12),
  ('QSO-001', 'Queso seco',               'Lácteos y huevos',   NULL,        'LB',  'EXENTO', 'Libra',        '7421000000109', 75.00,  15, 58.00,  5),
  ('HUE-001', 'Huevos (cartón de 30)',    'Lácteos y huevos',   NULL,        'UND', 'EXENTO', 'Cartón 30',    '7421000000116',120.00,  18, 98.00,  5),
  ('MAN-001', 'Mantequilla crema 400 g',  'Lácteos y huevos',   'Sula',      'UND', 'EXENTO', '400 g',        '7421000000123', 45.00,  20, 35.00,  6),
  ('COC-001', 'Coca-Cola 600 ml',         'Bebidas',            'Coca-Cola', 'UND', 'ISV15',  '600 ml',       '7421000000130', 23.00,  72, 16.50, 24),
  ('COC-002', 'Coca-Cola 2.5 L',          'Bebidas',            'Coca-Cola', 'UND', 'ISV15',  '2.5 litros',   '7421000000147', 55.00,  30, 42.00, 10),
  ('AGU-001', 'Agua purificada 1 L',      'Bebidas',            NULL,        'UND', 'EXENTO', '1 litro',      '7421000000154', 15.00,  60, 10.00, 24),
  ('CER-001', 'Cerveza nacional 355 ml',  'Bebidas',            NULL,        'UND', 'ISV18',  'Lata 355 ml',  '7421000000161', 30.00,  48, 22.00, 24),
  ('PAN-001', 'Pan de molde blanco',      'Panadería',          'Bimbo',     'UND', 'EXENTO', 'Bolsa grande', '7421000000178', 52.00,  15, 40.00,  5),
  ('PAN-002', 'Pan dulce',                'Panadería',          NULL,        'UND', 'EXENTO', 'Unidad',       '7421000000185',  6.00,  40,  4.00, 10),
  ('JAM-001', 'Jamón de pavo 250 g',      'Carnes y embutidos', NULL,        'UND', 'ISV15',  '250 g',        '7421000000192', 68.00,  12, 52.00,  4),
  ('SAL-002', 'Salchichas 10 u',          'Carnes y embutidos', NULL,        'PAQ', 'ISV15',  'Paquete 10',   '7421000000208', 58.00,  14, 44.00,  4),
  ('PLA-001', 'Plátano',                  'Frutas y verduras',  NULL,        'UND', 'EXENTO', 'Unidad',       '7421000000215',  5.00,  80,  3.00, 20),
  ('TOM-001', 'Tomate',                   'Frutas y verduras',  NULL,        'LB',  'EXENTO', 'Libra',        '7421000000222', 16.00,  25, 11.00, 10),
  ('CHU-001', 'Churritos picantes',       'Snacks y golosinas', 'Diana',     'UND', 'ISV15',  'Bolsa 45 g',   '7421000000239', 12.00,  60,  8.50, 20),
  ('CHU-002', 'Tortillitas de maíz',      'Snacks y golosinas', 'Yummies',   'UND', 'ISV15',  'Bolsa 40 g',   '7421000000246', 11.00,   8,  7.80, 20),
  ('DET-001', 'Detergente en polvo 1 kg', 'Limpieza',           'Xedex',     'UND', 'ISV15',  '1 kg',         '7421000000253', 68.00,  22, 52.00,  6),
  ('CLO-001', 'Cloro 1 L',                'Limpieza',           NULL,        'UND', 'ISV15',  '1 litro',      '7421000000260', 25.00,  30, 17.00,  8),
  ('PAS-001', 'Pasta dental 100 ml',      'Higiene personal',   'Colgate',   'UND', 'ISV15',  '100 ml',       '7421000000277', 48.00,  18, 35.00,  6),
  ('PAP-001', 'Papel higiénico 4 rollos', 'Higiene personal',   NULL,        'PAQ', 'ISV15',  '4 rollos',     '7421000000284', 45.00,   3, 33.00,  8);

INSERT INTO tbl_productos (codigo, nombre, id_categoria, id_marca, id_unidad, id_impuesto, presentacion, stock_minimo_base, creado_por)
SELECT p.codigo, p.nombre, c.id, m.id, u.id, i.id, p.presentacion, p.minimo, 1
FROM tmp_productos p
JOIN tbl_productos_categorias c ON c.nombre = p.categoria
LEFT JOIN tbl_productos_marcas m ON m.nombre = p.marca
JOIN tbl_productos_unidades u ON u.codigo = p.unidad
JOIN tbl_impuestos i ON i.codigo = p.impuesto;

INSERT INTO tbl_productos_codigos (id_producto, codigo_barras, es_principal)
SELECT pr.id, p.barras, TRUE FROM tmp_productos p JOIN tbl_productos pr ON pr.codigo = p.codigo;

INSERT INTO tbl_productos_precios (id_producto, id_sucursal, precio, registrado_por)
SELECT pr.id, 1, p.precio, 1 FROM tmp_productos p JOIN tbl_productos pr ON pr.codigo = p.codigo;

-- Inventario inicial: un ajuste «inicial» aplicado (los triggers llenan existencias y kardex).
INSERT INTO tbl_inventario_ajustes (id_sucursal, motivo, observacion, id_usuario)
VALUES (1, 'inicial', 'Inventario inicial de la demo', 1);
INSERT INTO tbl_inventario_ajustes_det (id_inventario_ajuste, id_producto, existencia_fisica, costo_unitario)
SELECT (SELECT max(id) FROM tbl_inventario_ajustes), pr.id, p.existencia, p.costo
FROM tmp_productos p JOIN tbl_productos pr ON pr.codigo = p.codigo;
UPDATE tbl_inventario_ajustes SET estado = 'aplicado', aplicado_por = 1, aplicado_en = NOW()
WHERE id = (SELECT max(id) FROM tbl_inventario_ajustes);

-- ---- Proveedores y compras -------------------------------------------------------------------
INSERT INTO tbl_proveedores (codigo, nombre, razon_social, rtn, telefono, dias_credito, dias_visita, creado_por) VALUES
  ('PRV-001', 'Distribuidora El Valle',  'Distribuidora El Valle S.A.',  '08019000000011', '2200-1111', 30, 'Lunes',     1),
  ('PRV-002', 'Lácteos del Norte',       'Lácteos del Norte S. de R.L.', '05019000000022', '2500-2222', 15, 'Miércoles', 1),
  ('PRV-003', 'Bebidas de Honduras',     'Bebidas de Honduras S.A.',     '08019000000033', '2200-3333',  0, 'Viernes',   1);

-- Compra al contado recibida (sube existencias y recalcula el costo promedio).
INSERT INTO tbl_compras (id_sucursal, id_proveedor, numero_factura, id_moneda, id_usuario, observacion)
SELECT 1, id, '001-001-01-00004512', 1, 1, 'Pedido semanal' FROM tbl_proveedores WHERE codigo = 'PRV-003';
INSERT INTO tbl_compras_det (id_compra, id_producto, cantidad, costo_unitario, porcentaje_impuesto)
SELECT (SELECT max(id) FROM tbl_compras), pr.id, v.cantidad, v.costo, i.porcentaje
FROM (VALUES ('COC-001', 48, 16.50), ('COC-002', 12, 42.00), ('AGU-001', 24, 10.00)) AS v (codigo, cantidad, costo)
JOIN tbl_productos pr ON pr.codigo = v.codigo JOIN tbl_impuestos i ON i.id = pr.id_impuesto;
UPDATE tbl_compras SET estado = 'recibida' WHERE id = (SELECT max(id) FROM tbl_compras);

-- Compra al crédito recibida: queda saldo por pagar al proveedor.
INSERT INTO tbl_compras (id_sucursal, id_proveedor, numero_factura, condicion, id_moneda, id_usuario)
SELECT 1, id, '002-001-01-00000877', 'credito', 1, 1 FROM tbl_proveedores WHERE codigo = 'PRV-002';
INSERT INTO tbl_compras_det (id_compra, id_producto, cantidad, costo_unitario, porcentaje_impuesto)
SELECT (SELECT max(id) FROM tbl_compras), pr.id, v.cantidad, v.costo, i.porcentaje
FROM (VALUES ('LEC-001', 24, 27.00), ('QSO-001', 10, 58.00), ('MAN-001', 12, 35.00)) AS v (codigo, cantidad, costo)
JOIN tbl_productos pr ON pr.codigo = v.codigo JOIN tbl_impuestos i ON i.id = pr.id_impuesto;
UPDATE tbl_compras SET estado = 'recibida' WHERE id = (SELECT max(id) FROM tbl_compras);

-- Compra en borrador (para probar agregar líneas y recibirla).
INSERT INTO tbl_compras (id_sucursal, id_proveedor, numero_factura, id_moneda, id_usuario, observacion)
SELECT 1, id, '001-002-01-00010020', 1, 1, 'Pendiente de recibir' FROM tbl_proveedores WHERE codigo = 'PRV-001';
INSERT INTO tbl_compras_det (id_compra, id_producto, cantidad, costo_unitario, porcentaje_impuesto)
SELECT (SELECT max(id) FROM tbl_compras), pr.id, v.cantidad, v.costo, i.porcentaje
FROM (VALUES ('ARZ-001', 50, 10.50), ('FRJ-001', 50, 13.00), ('PAP-001', 24, 33.00)) AS v (codigo, cantidad, costo)
JOIN tbl_productos pr ON pr.codigo = v.codigo JOIN tbl_impuestos i ON i.id = pr.id_impuesto;

-- ---- Clientes -----------------------------------------------------------------------------------
INSERT INTO tbl_clientes (codigo, nombre, rtn, telefono, direccion, permite_credito, limite_credito, dias_credito, creado_por) VALUES
  ('CLI-001', 'Juan Pérez',              NULL,             '9999-0001', 'Barrio El Centro',     TRUE,  1500, 15, 1),
  ('CLI-002', 'Comedor Doña Rosa',       '08019500000123', '9999-0002', 'Colonia Las Flores',   TRUE,  5000, 30, 1),
  ('CLI-003', 'Ana López',               NULL,             '9999-0003', NULL,                   FALSE,    0,  0, 1),
  ('CLI-004', 'Escuela Nueva Esperanza', '08019500000456', '9999-0004', 'Aldea Nueva Esperanza', FALSE,   0,  0, 1);

DROP TABLE tmp_productos;
