// Ventas de ejemplo, hechas por la API como lo haría la pantalla de ventas (solo la primera vez).
// Abre un turno del administrador en la Caja 1 y lo deja abierto para seguir vendiendo.
import { atender } from './sim_servidor.js';
import { obtenerBase } from './sim_baseDatos.js';

async function api(metodo, url, token, cuerpo) {
  const r = await atender({
    metodo,
    url: `/api${url}`,
    encabezados: { ...(token && { Authorization: `Bearer ${token}` }) },
    cuerpo,
  });
  const datos = r.cuerpo ? JSON.parse(r.cuerpo) : null;
  if (r.estado >= 400) throw new Error(`${metodo} ${url}: ${datos?.error?.mensaje ?? r.estado} ${JSON.stringify(datos?.error?.detalles ?? {})}`);
  return datos;
}

const VENTAS = [
  { doc: 'FACTURA', cliente: 'CF',      lineas: [['ARZ-001', 5], ['FRJ-001', 3], ['ACE-001', 1]] },
  { doc: 'TICKET',  cliente: 'CF',      lineas: [['COC-001', 2], ['CHU-001', 3]] },
  { doc: 'FACTURA', cliente: 'CLI-004', lineas: [['LEC-001', 12], ['PAN-001', 4], ['HUE-001', 2]], forma: 'Transferencia' },
  { doc: 'TICKET',  cliente: 'CF',      lineas: [['PAN-002', 6], ['LEC-002', 1]] },
  { doc: 'FACTURA', cliente: 'CLI-003', lineas: [['DET-001', 1], ['CLO-001', 2], ['PAS-001', 1]], forma: 'Tarjeta' },
  { doc: 'TICKET',  cliente: 'CF',      lineas: [['CER-001', 6], ['AGU-001', 2]] },
  { doc: 'FACTURA', cliente: 'CLI-002', lineas: [['ARZ-001', 20], ['AZU-001', 10], ['HAR-001', 4]], credito: true },
  { doc: 'TICKET',  cliente: 'CF',      lineas: [['PLA-001', 6], ['TOM-001', 2], ['QSO-001', 1]] },
];

export async function sembrarVentas() {
  const base = await obtenerBase();
  const ids = async (sql) => Object.fromEntries((await base.query(sql)).rows.map((r) => [r.k, r.id]));
  const productos = await ids('SELECT codigo AS k, id FROM tbl_productos');
  const clientes = await ids('SELECT codigo AS k, id FROM tbl_clientes');
  const documentos = await ids('SELECT codigo AS k, id FROM tbl_documentos_tipos');
  const formas = await ids('SELECT nombre AS k, id FROM tbl_formas_pago');
  const precios = Object.fromEntries(
    (await base.query('SELECT id_producto AS k, precio FROM tbl_productos_precios WHERE vigente_hasta IS NULL')).rows.map((r) => [r.k, Number(r.precio)]),
  );

  const { token } = await api('POST', '/auth/login', null, { usuario: 'admin', contrasena: 'admin123' });
  try {
    await api('POST', '/caja/turnos', token, { idCaja: 1, montoInicial: 500, observacion: 'Turno de la demo' });
    for (const v of VENTAS) {
      const lineas = v.lineas.map(([codigo, cantidad]) => ({ idProducto: productos[codigo], cantidad }));
      const total = lineas.reduce((s, l) => s + precios[l.idProducto] * l.cantidad, 0);
      const pagos = v.credito
        ? []
        : v.forma
          ? [{ idFormaPago: formas[v.forma], monto: total, referencia: 'DEMO-0001' }]
          : [{ idFormaPago: formas.Efectivo, monto: Math.ceil(total / 100) * 100 }];
      try {
        await api('POST', '/ventas', token, {
          idCliente: clientes[v.cliente], idDocumentoTipo: documentos[v.doc], lineas, pagos, ...(v.credito && { credito: true }),
        });
      } catch (e) {
        console.warn('[demo] venta de ejemplo no registrada:', e.message);
      }
    }
  } finally {
    await api('POST', '/auth/logout', token).catch(() => {});
  }
}
