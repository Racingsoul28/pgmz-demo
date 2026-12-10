import { buscarAplicativo, buscarModulo } from './cfg_modulos.js';
import { buscarReporte } from './utl_reportes.js';
import Panel from './pages/frm_inicio.jsx';
import Modulo from './pages/frm_modulo.jsx';
import Usuarios from './pages/frm_usuarios.jsx';
import UsuarioEditar from './pages/frm_usuariosEditar.jsx';
import UsuariosTiposEditar from './pages/frm_usuariosTiposEditar.jsx';
import Permisos from './pages/frm_permisos.jsx';
import Parametros from './pages/frm_parametros.jsx';
import Respaldos from './pages/frm_respaldos.jsx';
import Reportes from './pages/frm_reportes.jsx';
import ReportesVentas from './pages/frm_reportesVentas.jsx';
import ReportesProductos from './pages/frm_reportesProductos.jsx';
import ReportesInventario from './pages/frm_reportesInventario.jsx';
import ReportesCuentas from './pages/frm_reportesCuentas.jsx';
import ReportesCaja from './pages/frm_reportesCaja.jsx';
import ReportesFiscales from './pages/frm_reportesFiscales.jsx';
import Sucursales from './pages/frm_sucursales.jsx';
import SucursalEditar from './pages/frm_sucursalesEditar.jsx';
import Productos from './pages/frm_productos.jsx';
import ProductoEditar from './pages/frm_productosEditar.jsx';
import ProductosPrecios from './pages/frm_productosPrecios.jsx';
import Proveedores from './pages/frm_proveedores.jsx';
import ProveedorEditar from './pages/frm_proveedoresEditar.jsx';
import Clientes from './pages/frm_clientes.jsx';
import ClienteEditar from './pages/frm_clientesEditar.jsx';
import Inventario from './pages/frm_inventario.jsx';
import InventarioProducto from './pages/frm_inventarioProducto.jsx';
import InventarioAjustes from './pages/frm_inventarioAjustes.jsx';
import InventarioAjusteEditar from './pages/frm_inventarioAjustesEditar.jsx';
import InventarioTraslados from './pages/frm_inventarioTraslados.jsx';
import InventarioTrasladoEditar from './pages/frm_inventarioTrasladosEditar.jsx';
import Compras from './pages/frm_compras.jsx';
import CompraEditar from './pages/frm_comprasEditar.jsx';
import Caja from './pages/frm_caja.jsx';
import CajaTurno from './pages/frm_cajaTurno.jsx';
import Ventas from './pages/frm_ventas.jsx';
import VentasHistorial from './pages/frm_ventasHistorial.jsx';
import VentasDetalle from './pages/frm_ventasDetalle.jsx';
import EnConstruccion from './pages/frm_enConstruccion.jsx';

// Aplicativos terminados. Los que no estén aquí muestran "todavía no está disponible".
const aplicativosListos = {
  usuarios: Usuarios,
  permisos: Permisos,
  parametros: Parametros,
  respaldos: Respaldos,
  reportes: Reportes,
  sucursales: Sucursales,
  productos: Productos,
  proveedores: Proveedores,
  clientes: Clientes,
  inventario: Inventario,
  compras: Compras,
  caja: Caja,
  ventas: Ventas,
};

// Pantallas de un registro: cada una se abre en su propia pestaña (se pueden tener varias a la vez).
//   patron → ruta con el id;  aplicativo → a qué aplicativo pertenece (enlace para volver)
//   titulo → texto de la pestaña mientras la pantalla carga el nombre del registro
const pantallasDeRegistro = [
  {
    patron: /^usuarios\/editar\/([1-9]\d{0,9})$/,
    aplicativo: 'usuarios',
    titulo: (id) => `Usuario #${id}`,
    elemento: (id) => <UsuarioEditar idUsuario={Number(id)} />,
  },
  {
    patron: /^usuarios\/tipos\/editar\/([1-9]\d{0,9})$/,
    aplicativo: 'usuarios',
    titulo: (id) => `Tipo #${id}`,
    elemento: (id) => <UsuariosTiposEditar idTipo={Number(id)} />,
  },
  {
    patron: /^sucursales\/editar\/([1-9]\d{0,9})$/,
    aplicativo: 'sucursales',
    titulo: (id) => `Sucursal #${id}`,
    elemento: (id) => <SucursalEditar idSucursal={Number(id)} />,
  },
  {
    patron: /^productos\/editar\/([1-9]\d{0,9})$/,
    aplicativo: 'productos',
    titulo: (id) => `Producto #${id}`,
    elemento: (id) => <ProductoEditar idProducto={Number(id)} />,
  },
  {
    patron: /^productos\/precios$/,
    aplicativo: 'productos',
    titulo: () => 'Precios por sucursal',
    elemento: () => <ProductosPrecios />,
  },
  {
    patron: /^proveedores\/editar\/([1-9]\d{0,9})$/,
    aplicativo: 'proveedores',
    titulo: (id) => `Proveedor #${id}`,
    elemento: (id) => <ProveedorEditar idProveedor={Number(id)} />,
  },
  {
    patron: /^clientes\/editar\/([1-9]\d{0,9})$/,
    aplicativo: 'clientes',
    titulo: (id) => `Cliente #${id}`,
    elemento: (id) => <ClienteEditar idCliente={Number(id)} />,
  },
  {
    patron: /^inventario\/producto\/([1-9]\d{0,9})(?:\/sucursal\/([1-9]\d{0,9}))?$/,
    aplicativo: 'inventario',
    titulo: () => 'Inventario de producto',
    elemento: (id, idSucursal) => <InventarioProducto idProducto={Number(id)} idSucursal={idSucursal ? Number(idSucursal) : null} />,
  },
  {
    patron: /^inventario\/ajustes$/,
    aplicativo: 'inventario',
    titulo: () => 'Ajustes de inventario',
    elemento: () => <InventarioAjustes />,
  },
  {
    patron: /^inventario\/ajustes\/([1-9]\d{0,9})$/,
    aplicativo: 'inventario',
    titulo: (id) => `Ajuste #${id}`,
    elemento: (id) => <InventarioAjusteEditar idAjuste={Number(id)} />,
  },
  {
    patron: /^inventario\/traslados$/,
    aplicativo: 'inventario',
    titulo: () => 'Traslados',
    elemento: () => <InventarioTraslados />,
  },
  {
    patron: /^inventario\/traslados\/([1-9]\d{0,9})$/,
    aplicativo: 'inventario',
    titulo: (id) => `Traslado #${id}`,
    elemento: (id) => <InventarioTrasladoEditar idTraslado={Number(id)} />,
  },
  {
    patron: /^compras\/([1-9]\d{0,9})$/,
    aplicativo: 'compras',
    titulo: (id) => `Compra #${id}`,
    elemento: (id) => <CompraEditar idCompra={Number(id)} />,
  },
  {
    patron: /^caja\/turnos\/([1-9]\d{0,9})$/,
    aplicativo: 'caja',
    titulo: (id) => `Turno #${id}`,
    elemento: (id) => <CajaTurno idTurno={Number(id)} />,
  },
  {
    patron: /^reportes\/(ventas|productos|inventario|cuentas|caja|fiscales)$/,
    aplicativo: 'reportes',
    titulo: (r) => buscarReporte(r).nombre,
    elemento: (r) => {
      const Pantalla = { ventas: ReportesVentas, productos: ReportesProductos, inventario: ReportesInventario, cuentas: ReportesCuentas, caja: ReportesCaja, fiscales: ReportesFiscales }[r];
      return <Pantalla />;
    },
  },
  {
    patron: /^ventas\/historial$/,
    aplicativo: 'ventas',
    titulo: () => 'Consultar ventas',
    elemento: () => <VentasHistorial />,
  },
  {
    patron: /^ventas\/([1-9]\d{0,9})$/,
    aplicativo: 'ventas',
    titulo: (id) => `Venta #${id}`,
    elemento: (id) => <VentasDetalle idVenta={Number(id)} />,
  },
];

// Qué muestra cada pestaña según su ruta ('' = Inicio). Devuelve null si la ruta no existe.
//   { titulo, modulo (enlace para volver: { ruta, nombre }), elemento }
export function pantallaDeRuta(ruta) {
  if (ruta === '') return { titulo: 'Inicio', elemento: <Panel /> };

  const modulo = buscarModulo(ruta);
  if (modulo) return { titulo: modulo.nombre, elemento: <Modulo modulo={modulo} /> };

  const aplicativo = buscarAplicativo(ruta);
  if (aplicativo) {
    const Pantalla = aplicativosListos[ruta];
    return {
      titulo: aplicativo.nombre,
      modulo: aplicativo.modulo,
      elemento: Pantalla ? <Pantalla /> : <EnConstruccion aplicativo={aplicativo} />,
    };
  }

  for (const p of pantallasDeRegistro) {
    const coincide = ruta.match(p.patron);
    if (coincide) {
      const padre = buscarAplicativo(p.aplicativo);
      return { titulo: p.titulo(...coincide.slice(1)), modulo: padre, elemento: p.elemento(...coincide.slice(1)) };
    }
  }
  return null;
}
