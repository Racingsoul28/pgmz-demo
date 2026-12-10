import { reporteVentas } from '../api/api_reportes.js';
import Reporte from '../components/cmp_reporte.jsx';
import { formatoDinero, formatoNumero } from '../utl_formato.js';
import { buscarReporte, calcularTotales, margenTotal } from '../utl_reportes.js';

const OPCIONES = {
  campo: 'agrupar',
  etiqueta: 'Agrupar las ventas',
  valores: [
    { valor: 'dia', nombre: 'Por día' },
    { valor: 'cajero', nombre: 'Por cajero' },
    { valor: 'forma', nombre: 'Por forma de pago' },
  ],
};

const SIN_COSTOS = 'No tienes permiso para ver costos ni utilidad.';

export function armar(datos, agrupar) {
  const { filas, costos } = datos;

  if (agrupar === 'forma') {
    const columnas = [
      { clave: 'nombre', titulo: 'Forma de pago' },
      { clave: 'operaciones', titulo: 'Operaciones', tipo: 'numero' },
      { clave: 'monto', titulo: 'Monto', tipo: 'dinero', total: true, clase: (f) => (f.monto < 0 ? 'ope_textoPeligro' : undefined) },
    ];
    const totales = calcularTotales(columnas, filas);
    return {
      resumen: [{ titulo: 'Venta neta', valor: formatoDinero(totales.monto ?? 0) }],
      secciones: [{ columnas, filas, totales, vacio: 'No hubo ventas en este rango.' }],
      nota: 'Lo vendido al crédito aparece en «Crédito» por lo que quedó pendiente al vender. Las devoluciones restan el día que se hicieron.',
    };
  }

  const columnas = [
    agrupar === 'dia' ? { clave: 'nombre', titulo: 'Día', tipo: 'fecha' } : { clave: 'nombre', titulo: 'Cajero' },
    { clave: 'facturas', titulo: 'Ventas', tipo: 'numero', total: true },
    { clave: 'bruto', titulo: 'Venta bruta', tipo: 'dinero', total: true, ocultarMovil: true },
    { clave: 'devoluciones', titulo: 'Devoluciones', tipo: 'dinero', total: true, ocultarMovil: true },
    { clave: 'neto', titulo: 'Venta neta', tipo: 'dinero', total: true },
    { clave: 'contado', titulo: 'Contado', tipo: 'dinero', total: true, ocultarMovil: true },
    { clave: 'credito', titulo: 'Crédito', tipo: 'dinero', total: true, ocultarMovil: true },
    { clave: 'ticketPromedio', titulo: 'Venta promedio', tipo: 'dinero', ocultarMovil: true },
  ];
  if (costos) {
    columnas.push(
      { clave: 'costo', titulo: 'Costo', tipo: 'dinero', total: true, ocultarMovil: true },
      { clave: 'utilidad', titulo: 'Utilidad', tipo: 'dinero', total: true, clase: (f) => (f.utilidad < 0 ? 'ope_textoPeligro' : undefined) },
      { clave: 'margen', titulo: 'Margen', tipo: 'porcentaje' },
    );
  }
  const suma = calcularTotales(columnas, filas);
  const totales = {
    ...suma,
    ticketPromedio: suma.facturas ? Math.round((suma.bruto / suma.facturas) * 100) / 100 : null,
    ...(costos && { margen: margenTotal(filas) }),
  };

  const resumen = [
    { titulo: 'Venta neta', valor: formatoDinero(totales.neto ?? 0) },
    { titulo: 'Ventas', valor: formatoNumero(totales.facturas ?? 0) },
    { titulo: 'Devoluciones', valor: formatoDinero(totales.devoluciones ?? 0), clase: totales.devoluciones > 0 ? 'ope_datoAlerta' : '' },
  ];
  if (costos) {
    resumen.push({
      titulo: `Utilidad bruta${totales.margen !== null ? ` (${formatoNumero(totales.margen)} %)` : ''}`,
      valor: formatoDinero(totales.utilidad ?? 0),
      clase: totales.utilidad < 0 ? 'ope_datoPeligro' : '',
    });
  }
  return {
    resumen,
    secciones: [{ columnas, filas, totales, vacio: 'No hubo ventas en este rango.' }],
    nota: `Venta con ISV; utilidad y margen sin ISV. No cuenta las ventas anuladas. Las devoluciones cuentan el día que se hicieron${
      agrupar === 'cajero' ? ', a nombre de quien las registró' : ''
    }.${costos ? '' : ` ${SIN_COSTOS}`}`,
  };
}

export default function ReportesVentas() {
  return (
    <Reporte
      reporte={buscarReporte('ventas')}
      descripcion="Lo vendido en la sucursal, menos devoluciones."
      cargar={reporteVentas}
      opciones={OPCIONES}
      armar={armar}
    />
  );
}
