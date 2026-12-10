// Módulos del sistema: cada uno agrupa los aplicativos de un mismo tema.
// El menú lateral lista los módulos; la pantalla de cada módulo lista sus aplicativos.
//   ruta     → dirección de la pantalla (/operacion, /ventas, ...)
//   icono    → nombre del icono en components/cmp_iconos.jsx
export const modulos = [
  {
    ruta: 'operacion',
    nombre: 'Operación',
    descripcion: 'El trabajo diario de la tienda: vender, recibir mercadería y controlar las existencias.',
    aplicativos: [
      { ruta: 'ventas', nombre: 'Ventas', icono: 'ventas', descripcion: 'Cobra en caja, emite facturas y consulta las ventas del día.' },
      { ruta: 'caja', nombre: 'Caja', icono: 'caja', descripcion: 'Abre y cierra el turno, registra entradas y salidas de efectivo y cobra créditos.' },
      { ruta: 'compras', nombre: 'Compras', icono: 'compras', descripcion: 'Registra la mercadería que llega de los proveedores.' },
      { ruta: 'inventario', nombre: 'Inventario', icono: 'inventario', descripcion: 'Existencias por sucursal, ajustes y traslados entre sucursales.' },
    ],
  },
  {
    ruta: 'catalogos',
    nombre: 'Catálogos',
    descripcion: 'La información base que usan las ventas y las compras.',
    aplicativos: [
      { ruta: 'productos', nombre: 'Productos', icono: 'productos', descripcion: 'Productos, presentaciones, precios y códigos de barras.' },
      { ruta: 'proveedores', nombre: 'Proveedores', icono: 'proveedores', descripcion: 'Datos de contacto y RTN de quienes surten la tienda.' },
      { ruta: 'clientes', nombre: 'Clientes', icono: 'clientes', descripcion: 'Clientes frecuentes y sus datos para facturar.' },
    ],
  },
  {
    ruta: 'administracion',
    nombre: 'Administración',
    descripcion: 'Configuración del sistema, accesos y reportes del negocio.',
    aplicativos: [
      { ruta: 'sucursales', nombre: 'Sucursales', icono: 'sucursales', descripcion: 'Sucursales del negocio y sus datos fiscales.' },
      { ruta: 'usuarios', nombre: 'Usuarios', icono: 'usuarios', descripcion: 'Administra los usuarios del sistema y sus permisos.' },
      { ruta: 'permisos', nombre: 'Permisos', icono: 'permisos', descripcion: 'Administra los permisos disponibles para el sistema.' },
      { ruta: 'parametros', nombre: 'Parámetros', icono: 'parametros', descripcion: 'Configuración general del negocio, facturación y seguridad.' },
      { ruta: 'respaldos', nombre: 'Respaldos', icono: 'respaldos', descripcion: 'Copias de seguridad de la información: crear, descargar y restaurar.' },
      { ruta: 'reportes', nombre: 'Reportes', icono: 'reportes', descripcion: 'Ventas, utilidad, inventario, cuentas, cierres de caja y libros fiscales.' },
    ],
  },
];

export const todosLosAplicativos = modulos.flatMap((m) => m.aplicativos.map((a) => ({ ...a, modulo: m })));

export const buscarModulo = (ruta) => modulos.find((m) => m.ruta === ruta);
export const buscarAplicativo = (ruta) => todosLosAplicativos.find((a) => a.ruta === ruta);
