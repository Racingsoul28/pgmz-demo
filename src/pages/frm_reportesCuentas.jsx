import { reporteCuentas } from '../api/api_reportes.js';
import Reporte from '../components/cmp_reporte.jsx';
import { formatoDinero, formatoNumero } from '../utl_formato.js';
import { buscarReporte, calcularTotales } from '../utl_reportes.js';

const OPCIONES = {
  campo: 'tipo',
  etiqueta: 'Tipo de cuenta',
  valores: [
    { valor: 'cobrar', nombre: 'Por cobrar (clientes)' },
    { valor: 'pagar', nombre: 'Por pagar (proveedores)' },
  ],
};

const conSaldo = (clase) => (campo) => (f) => (f[campo] > 0 ? clase : undefined);
const alerta = conSaldo('ope_textoAlerta');
const peligro = conSaldo('ope_textoPeligro');

export function armar(datos, tipo) {
  const { filas } = datos;
  const deClientes = tipo === 'cobrar';
  const columnas = [
    { clave: 'nombre', titulo: deClientes ? 'Cliente' : 'Proveedor' },
    { clave: 'telefono', titulo: 'Teléfono', ocultarMovil: true },
    { clave: 'documentos', titulo: deClientes ? 'Ventas' : 'Compras', tipo: 'numero', total: true, ocultarMovil: true },
    { clave: 'alDia', titulo: 'Al día', tipo: 'dinero', total: true, ocultarMovil: true },
    { clave: 'd1a30', titulo: '1–30 días', tipo: 'dinero', total: true, ocultarMovil: true, clase: alerta('d1a30') },
    { clave: 'd31a60', titulo: '31–60 días', tipo: 'dinero', total: true, ocultarMovil: true, clase: alerta('d31a60') },
    { clave: 'd61a90', titulo: '61–90 días', tipo: 'dinero', total: true, ocultarMovil: true, clase: peligro('d61a90') },
    { clave: 'mas90', titulo: 'Más de 90', tipo: 'dinero', total: true, clase: peligro('mas90') },
    { clave: 'total', titulo: 'Saldo', tipo: 'dinero', total: true },
    { clave: 'vencimientoMasAntiguo', titulo: 'Vence desde', tipo: 'fecha', ocultarMovil: true },
  ];
  const totales = calcularTotales(columnas, filas);
  const vencido = (totales.d1a30 ?? 0) + (totales.d31a60 ?? 0) + (totales.d61a90 ?? 0) + (totales.mas90 ?? 0);

  return {
    resumen: [
      { titulo: deClientes ? 'Total por cobrar' : 'Total por pagar', valor: formatoDinero(totales.total ?? 0) },
      { titulo: 'Vencido', valor: formatoDinero(vencido), clase: vencido > 0 ? 'ope_datoAlerta' : '' },
      { titulo: 'Más de 90 días', valor: formatoDinero(totales.mas90 ?? 0), clase: totales.mas90 > 0 ? 'ope_datoPeligro' : '' },
      { titulo: deClientes ? 'Clientes con saldo' : 'Proveedores con saldo', valor: formatoNumero(filas.length) },
    ],
    secciones: [
      {
        columnas,
        filas,
        totales,
        vacio: deClientes ? 'Ningún cliente tiene saldo pendiente en esta sucursal.' : 'No hay saldos pendientes con proveedores en esta sucursal.',
      },
    ],
    nota: `Saldos al momento de generar el reporte, de ${deClientes ? 'las ventas al crédito' : 'las compras al crédito'} de la sucursal. Los días se cuentan desde el vencimiento de cada documento; sin fecha de vencimiento cuenta como al día.`,
  };
}

export default function ReportesCuentas() {
  return (
    <Reporte
      reporte={buscarReporte('cuentas')}
      descripcion="Quién debe, a quién se le debe y desde cuándo."
      cargar={reporteCuentas}
      conRango={false}
      opciones={OPCIONES}
      armar={armar}
    />
  );
}
