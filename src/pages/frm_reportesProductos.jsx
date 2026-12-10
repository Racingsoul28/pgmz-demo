import { reporteProductos } from '../api/api_reportes.js';
import Reporte from '../components/cmp_reporte.jsx';
import { formatoDinero, formatoNumero } from '../utl_formato.js';
import { buscarReporte, calcularTotales, margenTotal } from '../utl_reportes.js';

const OPCIONES = {
  campo: 'agrupar',
  etiqueta: 'Agrupar los productos',
  valores: [
    { valor: 'producto', nombre: 'Por producto' },
    { valor: 'categoria', nombre: 'Por categoría' },
  ],
};

const rojoSiNegativo = (campo) => (f) => (f[campo] < 0 ? 'ope_textoPeligro' : undefined);

export function armar(datos, agrupar) {
  const { filas, sinMovimiento, costos } = datos;
  const porCategoria = agrupar === 'categoria';

  const columnas = porCategoria
    ? [
        { clave: 'nombre', titulo: 'Categoría' },
        { clave: 'productos', titulo: 'Productos', tipo: 'numero', total: true },
      ]
    : [
        { clave: 'codigo', titulo: 'Código', tipo: 'mono', ocultarMovil: true },
        { clave: 'nombre', titulo: 'Producto' },
        { clave: 'categoria', titulo: 'Categoría', ocultarMovil: true },
      ];
  columnas.push(
    { clave: 'cantidad', titulo: 'Cantidad', tipo: 'numero', total: true },
    { clave: 'venta', titulo: 'Venta', tipo: 'dinero', total: true },
  );
  if (costos) {
    columnas.push(
      { clave: 'costo', titulo: 'Costo', tipo: 'dinero', total: true, ocultarMovil: true },
      { clave: 'utilidad', titulo: 'Utilidad', tipo: 'dinero', total: true, clase: rojoSiNegativo('utilidad') },
      { clave: 'margen', titulo: 'Margen', tipo: 'porcentaje', clase: rojoSiNegativo('margen') },
    );
  }
  const totales = { ...calcularTotales(columnas, filas), ...(costos && { margen: margenTotal(filas) }) };

  const resumen = [
    { titulo: porCategoria ? 'Categorías con ventas' : 'Productos vendidos', valor: formatoNumero(filas.length) },
    { titulo: 'Venta neta', valor: formatoDinero(totales.venta ?? 0) },
  ];
  if (costos) {
    resumen.push(
      { titulo: 'Utilidad bruta', valor: formatoDinero(totales.utilidad ?? 0), clase: totales.utilidad < 0 ? 'ope_datoPeligro' : '' },
      { titulo: 'Margen', valor: totales.margen === null ? '—' : `${formatoNumero(totales.margen)} %` },
    );
  }
  resumen.push({
    titulo: 'Con existencia y sin ventas',
    valor: formatoNumero(sinMovimiento.length),
    clase: sinMovimiento.length ? 'ope_datoAlerta' : '',
  });

  const secciones = [{ titulo: 'Vendido en el rango', columnas, filas, totales, vacio: 'No se vendió nada en este rango.' }];

  const columnasQuietos = [
    { clave: 'codigo', titulo: 'Código', tipo: 'mono', ocultarMovil: true },
    { clave: 'nombre', titulo: 'Producto' },
    { clave: 'categoria', titulo: 'Categoría', ocultarMovil: true },
    { clave: 'existencia', titulo: 'Existencia', tipo: 'numero', total: true },
  ];
  if (costos) columnasQuietos.push({ clave: 'valor', titulo: 'Valor a costo', tipo: 'dinero', total: true });
  columnasQuietos.push({ clave: 'ultimaVenta', titulo: 'Última venta', tipo: 'fechaHora', ocultarMovil: true });
  secciones.push({
    titulo: 'Con existencia y sin ventas en el rango',
    texto: 'Productos que ocupan espacio y dinero sin venderse: candidatos a promoción o a dejar de comprar.',
    columnas: columnasQuietos,
    filas: sinMovimiento,
    totales: calcularTotales(columnasQuietos, sinMovimiento),
    vacio: 'Todos los productos con existencia se vendieron en este rango.',
  });

  return {
    resumen,
    secciones,
    nota: `Cantidades y ventas netas de devoluciones; venta con ISV, utilidad y margen sin ISV.${
      costos ? '' : ' No tienes permiso para ver costos ni utilidad.'
    }`,
  };
}

export default function ReportesProductos() {
  return (
    <Reporte
      reporte={buscarReporte('productos')}
      descripcion="Qué se vende, cuánto deja y qué no se mueve."
      cargar={reporteProductos}
      rangoInicial="mes"
      opciones={OPCIONES}
      armar={armar}
    />
  );
}
