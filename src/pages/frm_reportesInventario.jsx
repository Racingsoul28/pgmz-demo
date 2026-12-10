import { reporteInventario } from '../api/api_reportes.js';
import Reporte from '../components/cmp_reporte.jsx';
import { formatoDinero, formatoNumero } from '../utl_formato.js';
import { buscarReporte, calcularTotales } from '../utl_reportes.js';

const OPCIONES = {
  campo: 'vista',
  etiqueta: 'Parte del inventario',
  local: true,
  valores: [
    { valor: 'valorizado', nombre: 'Existencias' },
    { valor: 'categorias', nombre: 'Por categoría' },
    { valor: 'reponer', nombre: 'Por reponer' },
    { valor: 'caducar', nombre: 'Por caducar' },
  ],
};

const ESTADO_EXISTENCIA = { agotado: 'Agotado', bajo: 'Bajo el mínimo', normal: 'Normal' };
const ESTADO_LOTE = { vencido: 'Vencido', por_vencer: 'Por vencer' };

export function armar(datos, vista) {
  const { existencias, categorias, reponer, caducar, costos } = datos;
  const valorTotal = existencias.reduce((s, e) => s + Math.max(e.valor ?? 0, 0), 0);
  const bajos = existencias.filter((e) => e.estado !== 'normal').length;
  const vencidos = caducar.filter((l) => l.estado === 'vencido').length;

  const resumen = [];
  if (costos) resumen.push({ titulo: 'Valor del inventario (a costo)', valor: formatoDinero(valorTotal) });
  resumen.push(
    { titulo: 'Productos con existencia', valor: formatoNumero(existencias.filter((e) => e.existencia > 0).length) },
    { titulo: 'Agotados o bajo el mínimo', valor: formatoNumero(bajos), clase: bajos ? 'ope_datoAlerta' : '' },
    {
      titulo: 'Lotes vencidos / por vencer',
      valor: `${formatoNumero(vencidos)} / ${formatoNumero(caducar.length - vencidos)}`,
      clase: vencidos ? 'ope_datoPeligro' : caducar.length ? 'ope_datoAlerta' : '',
    },
  );

  const conCosto = (columnas, ...extra) => (costos ? [...columnas, ...extra] : columnas);
  const sinCostos = costos ? '' : ' No tienes permiso para ver costos ni el valor del inventario.';
  let seccion;

  if (vista === 'categorias') {
    const columnas = conCosto(
      [
        { clave: 'nombre', titulo: 'Categoría' },
        { clave: 'productos', titulo: 'Productos', tipo: 'numero', total: true },
        { clave: 'conExistencia', titulo: 'Con existencia', tipo: 'numero', total: true },
        { clave: 'bajoMinimo', titulo: 'Agotados o bajo el mínimo', tipo: 'numero', total: true, clase: (f) => (f.bajoMinimo ? 'ope_textoAlerta' : undefined) },
      ],
      { clave: 'valor', titulo: 'Valor a costo', tipo: 'dinero', total: true },
    );
    seccion = { columnas, filas: categorias, totales: calcularTotales(columnas, categorias), vacio: 'No hay productos con control de existencias.' };
  } else if (vista === 'reponer') {
    const columnas = conCosto(
      [
        { clave: 'codigo', titulo: 'Código', tipo: 'mono', ocultarMovil: true },
        { clave: 'nombre', titulo: 'Producto' },
        { clave: 'proveedor', titulo: 'Proveedor', valor: (f) => f.proveedor ?? 'Sin proveedor', ocultarMovil: true },
        { clave: 'existencia', titulo: 'Existencia', tipo: 'numero', clase: (f) => (f.existencia <= 0 ? 'ope_textoPeligro' : 'ope_textoAlerta') },
        { clave: 'stockMinimo', titulo: 'Mínimo', tipo: 'numero', ocultarMovil: true },
        { clave: 'cantidadSugerida', titulo: 'Pedir', tipo: 'numero' },
      ],
      { clave: 'ultimoCosto', titulo: 'Último costo', tipo: 'dinero', ocultarMovil: true },
      { clave: 'costo', titulo: 'Costo estimado', tipo: 'dinero', total: true },
    );
    seccion = {
      texto: 'Productos en el mínimo o debajo. «Pedir» completa hasta el máximo (o el doble del mínimo si no tiene máximo).',
      columnas,
      filas: reponer,
      totales: costos ? calcularTotales(columnas, reponer) : undefined,
      vacio: 'Ningún producto está en el mínimo o debajo.',
    };
  } else if (vista === 'caducar') {
    const columnas = conCosto(
      [
        { clave: 'codigo', titulo: 'Código', tipo: 'mono', ocultarMovil: true },
        { clave: 'nombre', titulo: 'Producto' },
        { clave: 'lote', titulo: 'Lote', ocultarMovil: true },
        { clave: 'caducidad', titulo: 'Caduca', tipo: 'fecha' },
        { clave: 'dias', titulo: 'Días', tipo: 'numero', clase: (f) => (f.dias < 0 ? 'ope_textoPeligro' : 'ope_textoAlerta') },
        { clave: 'estado', titulo: 'Estado', valor: (f) => ESTADO_LOTE[f.estado] ?? f.estado },
        { clave: 'existencia', titulo: 'Existencia', tipo: 'numero' },
      ],
      { clave: 'valor', titulo: 'Valor a costo', tipo: 'dinero', total: true },
    );
    seccion = {
      texto: 'Lotes vencidos o que vencen dentro de los días de alerta de cada producto. «Días» negativos: ya vencido.',
      columnas,
      filas: caducar,
      totales: costos ? calcularTotales(columnas, caducar) : undefined,
      vacio: 'No hay lotes vencidos ni por vencer.',
    };
  } else {
    const columnas = conCosto(
      [
        { clave: 'codigo', titulo: 'Código', tipo: 'mono', ocultarMovil: true },
        { clave: 'nombre', titulo: 'Producto' },
        { clave: 'categoria', titulo: 'Categoría', ocultarMovil: true },
        { clave: 'existencia', titulo: 'Existencia', tipo: 'numero', clase: (f) => (f.estado === 'agotado' ? 'ope_textoPeligro' : f.estado === 'bajo' ? 'ope_textoAlerta' : undefined) },
        { clave: 'unidad', titulo: 'Unidad', ocultarMovil: true },
        { clave: 'estado', titulo: 'Estado', valor: (f) => ESTADO_EXISTENCIA[f.estado] ?? f.estado, ocultarMovil: true },
      ],
      { clave: 'costoPromedio', titulo: 'Costo promedio', tipo: 'dinero', ocultarMovil: true },
      { clave: 'valor', titulo: 'Valor a costo', tipo: 'dinero', total: true },
    );
    seccion = {
      columnas,
      filas: existencias,
      totales: costos ? calcularTotales(columnas, existencias) : undefined,
      vacio: 'No hay productos con control de existencias.',
    };
  }

  return {
    resumen,
    secciones: [seccion],
    nota: `Existencias al momento de generar el reporte; valor = existencia × costo promedio.${sinCostos}`,
  };
}

export default function ReportesInventario() {
  return (
    <Reporte
      reporte={buscarReporte('inventario')}
      descripcion="Cuánto hay, cuánto vale y qué hace falta pedir."
      cargar={reporteInventario}
      conRango={false}
      opciones={OPCIONES}
      armar={armar}
    />
  );
}
