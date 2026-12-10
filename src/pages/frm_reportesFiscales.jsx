import { reporteFiscales } from '../api/api_reportes.js';
import Reporte from '../components/cmp_reporte.jsx';
import { formatoDinero, formatoNumero } from '../utl_formato.js';
import { buscarReporte, calcularTotales } from '../utl_reportes.js';

const OPCIONES = {
  campo: 'libro',
  etiqueta: 'Libro',
  valores: [
    { valor: 'ventas', nombre: 'Libro de ventas' },
    { valor: 'compras', nombre: 'Libro de compras' },
  ],
};

const IMPORTES = [
  { clave: 'exento', titulo: 'Exento', tipo: 'dinero', total: true, ocultarMovil: true },
  { clave: 'gravado15', titulo: 'Gravado 15 %', tipo: 'dinero', total: true, ocultarMovil: true },
  { clave: 'isv15', titulo: 'ISV 15 %', tipo: 'dinero', total: true },
  { clave: 'gravado18', titulo: 'Gravado 18 %', tipo: 'dinero', total: true, ocultarMovil: true },
  { clave: 'isv18', titulo: 'ISV 18 %', tipo: 'dinero', total: true },
  { clave: 'total', titulo: 'Total', tipo: 'dinero', total: true },
];

export function armar(datos, libro) {
  const { filas } = datos;
  const deVentas = libro === 'ventas';

  const columnas = deVentas
    ? [
        { clave: 'fecha', titulo: 'Fecha', tipo: 'fecha' },
        { clave: 'numero', titulo: 'Número', tipo: 'mono' },
        { clave: 'documento', titulo: 'Documento', ocultarMovil: true },
        { clave: 'modifica', titulo: 'Modifica', tipo: 'mono', ocultarMovil: true },
        { clave: 'cai', titulo: 'CAI', tipo: 'mono', ocultarMovil: true },
        { clave: 'cliente', titulo: 'Cliente', valor: (f) => (f.estado === 'anulada' ? `${f.cliente} (ANULADA)` : f.cliente) },
        { clave: 'rtn', titulo: 'RTN', tipo: 'mono', ocultarMovil: true },
        IMPORTES[0],
        { clave: 'exonerado', titulo: 'Exonerado', tipo: 'dinero', total: true, ocultarMovil: true },
        ...IMPORTES.slice(1),
      ]
    : [
        { clave: 'fecha', titulo: 'Fecha', tipo: 'fecha' },
        { clave: 'numero', titulo: 'Factura', tipo: 'mono' },
        { clave: 'cai', titulo: 'CAI', tipo: 'mono', ocultarMovil: true },
        { clave: 'proveedor', titulo: 'Proveedor' },
        { clave: 'rtn', titulo: 'RTN', tipo: 'mono', ocultarMovil: true },
        ...IMPORTES,
      ];
  const totales = calcularTotales(columnas, filas);
  const isv = (totales.isv15 ?? 0) + (totales.isv18 ?? 0);
  const anuladas = deVentas ? filas.filter((f) => f.estado === 'anulada').length : 0;

  const resumen = [
    { titulo: deVentas ? 'Documentos' : 'Facturas', valor: formatoNumero(filas.length) },
    { titulo: 'Total', valor: formatoDinero(totales.total ?? 0) },
    { titulo: deVentas ? 'ISV cobrado (débito)' : 'ISV pagado (crédito)', valor: formatoDinero(isv) },
  ];
  if (deVentas) resumen.push({ titulo: 'Anuladas', valor: formatoNumero(anuladas), clase: anuladas ? 'ope_datoAlerta' : '' });

  return {
    resumen,
    secciones: [{ columnas, filas, totales, vacio: deVentas ? 'No hay documentos fiscales en este rango.' : 'No hay compras recibidas en este rango.' }],
    nota: deVentas
      ? 'Solo documentos fiscales (facturas y notas de crédito con número). Los tickets internos no aparecen. Las anuladas se listan con importes en cero y las notas de crédito restan, con la factura que modifican. Revisa el libro con tu contador antes de declarar.'
      : 'Compras recibidas, por la fecha de la factura del proveedor. Revisa el libro con tu contador antes de declarar.',
  };
}

export default function ReportesFiscales() {
  return (
    <Reporte
      reporte={buscarReporte('fiscales')}
      descripcion="Libros de ventas y de compras para la declaración mensual del ISV."
      cargar={reporteFiscales}
      rangoInicial="mesAnterior"
      opciones={OPCIONES}
      armar={armar}
    />
  );
}
