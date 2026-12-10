import { reporteCaja } from '../api/api_reportes.js';
import Reporte from '../components/cmp_reporte.jsx';
import { formatoDinero, formatoNumero } from '../utl_formato.js';
import { buscarReporte, calcularTotales } from '../utl_reportes.js';

const colorDiferencia = (f) => (f.diferencia < 0 ? 'ope_textoPeligro' : f.diferencia > 0 ? 'ope_textoAlerta' : undefined);

export function armar(datos) {
  const { turnos, cajeros } = datos;

  const columnasCajeros = [
    { clave: 'nombre', titulo: 'Cajero' },
    { clave: 'turnos', titulo: 'Turnos', tipo: 'numero', total: true },
    { clave: 'abiertos', titulo: 'Abiertos', tipo: 'numero', total: true, clase: (f) => (f.abiertos ? 'ope_textoAlerta' : undefined) },
    { clave: 'faltantes', titulo: 'Faltantes', tipo: 'dinero', total: true, clase: (f) => (f.faltantes < 0 ? 'ope_textoPeligro' : undefined) },
    { clave: 'sobrantes', titulo: 'Sobrantes', tipo: 'dinero', total: true, clase: (f) => (f.sobrantes > 0 ? 'ope_textoAlerta' : undefined) },
    { clave: 'diferencia', titulo: 'Diferencia neta', tipo: 'dinero', total: true, clase: colorDiferencia },
  ];
  const totalesCajeros = calcularTotales(columnasCajeros, cajeros);

  const columnasTurnos = [
    { clave: 'apertura', titulo: 'Apertura', tipo: 'fechaHora' },
    { clave: 'caja', titulo: 'Caja', ocultarMovil: true },
    { clave: 'cajero', titulo: 'Cajero' },
    { clave: 'cierre', titulo: 'Cierre', tipo: 'fechaHora', ocultarMovil: true, valor: (f) => f.cierre ?? '' },
    { clave: 'inicial', titulo: 'Fondo inicial', tipo: 'dinero', ocultarMovil: true },
    { clave: 'ventasEfectivo', titulo: 'Ventas en efectivo', tipo: 'dinero', total: true, ocultarMovil: true },
    { clave: 'esperado', titulo: 'Esperado', tipo: 'dinero' },
    { clave: 'contado', titulo: 'Contado', tipo: 'dinero', valor: (f) => (f.estado === 'cerrado' ? f.contado : null) },
    {
      clave: 'diferencia',
      titulo: 'Diferencia',
      tipo: 'dinero',
      total: true,
      valor: (f) => (f.estado === 'cerrado' ? f.diferencia : null),
      clase: colorDiferencia,
    },
    { clave: 'estado', titulo: 'Estado', valor: (f) => (f.estado === 'cerrado' ? 'Cerrado' : 'Abierto'), ocultarMovil: true },
  ];

  return {
    resumen: [
      { titulo: 'Turnos', valor: formatoNumero(totalesCajeros.turnos ?? 0) },
      { titulo: 'Todavía abiertos', valor: formatoNumero(totalesCajeros.abiertos ?? 0), clase: totalesCajeros.abiertos ? 'ope_datoAlerta' : '' },
      { titulo: 'Faltantes', valor: formatoDinero(totalesCajeros.faltantes ?? 0), clase: totalesCajeros.faltantes < 0 ? 'ope_datoPeligro' : '' },
      { titulo: 'Sobrantes', valor: formatoDinero(totalesCajeros.sobrantes ?? 0), clase: totalesCajeros.sobrantes > 0 ? 'ope_datoAlerta' : '' },
    ],
    secciones: [
      { titulo: 'Por cajero', columnas: columnasCajeros, filas: cajeros, totales: totalesCajeros, vacio: 'No se abrieron turnos en este rango.' },
      { titulo: 'Turnos', columnas: columnasTurnos, filas: turnos, totales: calcularTotales(columnasTurnos, turnos), vacio: 'No se abrieron turnos en este rango.' },
    ],
    nota: 'Turnos abiertos dentro del rango. Diferencia = contado − esperado: negativa es faltante, positiva es sobrante. Los turnos abiertos no cuentan en faltantes ni sobrantes.',
  };
}

export default function ReportesCaja() {
  return (
    <Reporte
      reporte={buscarReporte('caja')}
      descripcion="Cómo cuadraron los turnos de caja."
      cargar={reporteCaja}
      rangoInicial="semana"
      armar={armar}
    />
  );
}
