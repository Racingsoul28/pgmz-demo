import { useCallback, useEffect, useState } from 'react';
import { panelInicio } from '../api/api_inicio.js';
import { useAuth } from '../auth/ctx_auth.jsx';
import EnlaceAcceso from '../components/cmp_enlaceAcceso.jsx';
import AlternarTema from '../components/cmp_temaAlternar.jsx';
import { config } from '../cfg_general.js';
import { escuchar } from '../utl_eventos.js';
import { formatoDinero, formatoFecha, formatoNumero, saludo } from '../utl_formato.js';
import { nombreCompleto, textoCantidad } from '../utl_productos.js';

// Panel de Inicio con los datos del día en la sucursal de la sesión. Cada tarjeta aparece según
// los permisos del usuario (el servidor solo manda lo que puede ver).
const CLASE_TIPO = { Venta: 'eti_tipoVenta', Compra: 'eti_tipoEntrada', Ajuste: 'eti_tipoAjuste', Devolución: 'eti_tipoSalida', Traslado: '' };
const hora = new Intl.DateTimeFormat(config.locale, { hour: '2-digit', minute: '2-digit' });
const EVENTOS = ['ventaCambiada', 'turnoCambiado', 'inventarioCambiado', 'trasladoGuardado'];

export default function Panel() {
  const { usuario } = useAuth();
  const [datos, setDatos] = useState(null);
  const [error, setError] = useState('');

  const cargar = useCallback(async () => {
    try {
      setDatos(await panelInicio());
      setError('');
    } catch (e) {
      setError(e.message);
    }
  }, []);

  useEffect(() => {
    cargar();
    const quitar = EVENTOS.map((ev) => escuchar(ev, cargar));
    const alVolver = () => document.visibilityState === 'visible' && cargar();
    document.addEventListener('visibilitychange', alVolver);
    return () => {
      quitar.forEach((q) => q());
      document.removeEventListener('visibilitychange', alVolver);
    };
  }, [cargar]);

  const { ventas, reponer, avisos, movimientos } = datos ?? {};
  const listaAvisos = avisos ? armarAvisos(avisos, reponer) : [];

  return (
    <div className="ini_pantalla">
      <header className="ini_cabecera">
        <div>
          <h1 className="gen_tituloPagina">
            {saludo()}, {usuario.nombre}
          </h1>
          <p className="ini_fecha">
            {formatoFecha(new Date())} en {usuario.sucursal.nombre}
          </p>
        </div>
        <div className="ini_acciones">
          <EnlaceAcceso ruta="ventas" className="btn_primario">
            Nueva venta
          </EnlaceAcceso>
          <EnlaceAcceso ruta="compras" className="btn_secundario">
            Registrar compra
          </EnlaceAcceso>
          <EnlaceAcceso ruta="productos" className="btn_secundario">
            Agregar producto
          </EnlaceAcceso>
          <AlternarTema />
        </div>
      </header>

      {error && (
        <p className="inp_error" role="alert">
          No se pudo cargar el panel: {error}
        </p>
      )}
      {!datos && !error && <p className="lay_tarjetaVacio">Cargando…</p>}

      {ventas && <ResumenVentas ventas={ventas} />}

      {listaAvisos.length > 0 && (
        <section className="lay_tarjeta" aria-labelledby="titulo-avisos">
          <div className="lay_tarjetaCabecera">
            <h2 id="titulo-avisos">Pendientes</h2>
          </div>
          <ul className="ini_avisos">
            {listaAvisos.map((a) => (
              <li key={a.clave} className={`ini_aviso ${a.urgente ? 'ini_avisoUrgente' : ''}`}>
                <span>{a.texto}</span>
                {a.ruta && (
                  <EnlaceAcceso ruta={a.ruta} className="lay_tarjetaEnlace ini_avisoEnlace">
                    {a.accion}
                  </EnlaceAcceso>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      {(reponer || movimientos) && (
        <div className="ini_columnas">
          {reponer && <PorReponer reponer={reponer} />}
          {movimientos && <Movimientos movimientos={movimientos} />}
        </div>
      )}
    </div>
  );
}

function ResumenVentas({ ventas }) {
  const promedio = ventas.tickets ? ventas.ventas / ventas.tickets : 0;
  const semana = ventas.semana.reduce((s, d) => s + d.total, 0);
  return (
    <section aria-labelledby="titulo-hoy">
      <h2 id="titulo-hoy" className="gen_soloLectores">
        {ventas.soloPropias ? 'Tus ventas de hoy' : 'Resumen de hoy'}
      </h2>
      <dl className="ini_cifras">
        <div className="ini_dato ini_datoPrincipal">
          <dt>{ventas.soloPropias ? 'Vendiste hoy' : 'Vendido hoy'}</dt>
          <dd className="gen_cifra">{formatoDinero(ventas.ventas)}</dd>
          <dd className="ini_datoNota">
            {formatoDinero(semana)} en los últimos 7 días
            {ventas.alCredito > 0 && ` · ${formatoDinero(ventas.alCredito)} de hoy al crédito`}
          </dd>
        </div>
        <div className="ini_dato">
          <dt>Tickets</dt>
          <dd className="gen_cifra">{formatoNumero(ventas.tickets)}</dd>
        </div>
        <div className="ini_dato">
          <dt>Ticket promedio</dt>
          <dd className="gen_cifra">{formatoDinero(promedio)}</dd>
        </div>
        <div className="ini_dato">
          <dt>Artículos vendidos</dt>
          <dd className="gen_cifra">{formatoNumero(ventas.articulos)}</dd>
        </div>
      </dl>
    </section>
  );
}

// Avisos que requieren acción: turno de caja, cobros y pagos vencidos, traslados y lotes.
function armarAvisos(a, reponer) {
  const lista = [];
  if (a.turno && !a.turno.aqui) {
    lista.push({ clave: 'turno', urgente: true, texto: `Tu turno ${a.turno.folio} sigue abierto en ${a.turno.caja} de «${a.turno.sucursal}».`, ruta: 'caja', accion: 'Ver caja' });
  } else if (a.turno) {
    lista.push({ clave: 'turno', texto: `Turno ${a.turno.folio} abierto en ${a.turno.caja}.`, ruta: 'caja', accion: 'Ver caja' });
  } else if (a.puedeAbrirTurno) {
    lista.push({ clave: 'turno', texto: 'No tienes turno de caja abierto: ábrelo para vender y cobrar en efectivo.', ruta: 'caja', accion: 'Abrir turno' });
  }
  if (a.creditosVencidos?.ventas > 0) {
    const n = a.creditosVencidos.ventas;
    lista.push({ clave: 'creditos', urgente: true, texto: `${n} crédito${n > 1 ? 's' : ''} de clientes vencido${n > 1 ? 's' : ''} por ${formatoDinero(a.creditosVencidos.monto)}.`, ruta: 'ventas/historial', accion: 'Ver ventas' });
  }
  if (a.comprasVencidas?.compras > 0) {
    const n = a.comprasVencidas.compras;
    lista.push({ clave: 'compras', urgente: true, texto: `${n} compra${n > 1 ? 's' : ''} a proveedores vencida${n > 1 ? 's' : ''} por ${formatoDinero(a.comprasVencidas.monto)}.`, ruta: 'compras', accion: 'Ver compras' });
  }
  if (a.trasladosPorRecibir > 0) {
    const n = a.trasladosPorRecibir;
    lista.push({ clave: 'traslados', texto: `${n} traslado${n > 1 ? 's' : ''} en camino hacia esta sucursal.`, ruta: 'inventario/traslados', accion: 'Recibir' });
  }
  if (a.numeracion?.faltaEmisor) {
    lista.push({ clave: 'emisor', urgente: true, texto: 'Faltan la razón social o el RTN del negocio: no se pueden emitir facturas.', ruta: 'parametros', accion: 'Ver parámetros' });
  }
  for (const r of a.numeracion?.rangos ?? []) {
    const ruta = `sucursales/editar/${a.numeracion.idSucursal}`;
    const clave = `cai-${r.caja}-${r.documento}`;
    if (r.sinUso) {
      const motivo = r.restantes <= 0 ? 'se agotó' : 'venció';
      lista.push({ clave, urgente: true, texto: `El rango de ${r.documento.toLowerCase()} de ${r.caja} ${motivo}: registra el nuevo CAI.`, ruta, accion: 'Ver cajas' });
    } else {
      const vence = r.dias === null ? '' : ` y el CAI vence ${r.dias === 0 ? 'hoy' : `en ${formatoNumero(r.dias)} día${r.dias > 1 ? 's' : ''}`}`;
      lista.push({ clave, texto: `${r.documento} de ${r.caja}: quedan ${formatoNumero(r.restantes)} números${vence}.`, ruta, accion: 'Ver cajas' });
    }
  }
  if (reponer?.lotesVencidos > 0) {
    lista.push({ clave: 'vencidos', urgente: true, texto: `${reponer.lotesVencidos} lote${reponer.lotesVencidos > 1 ? 's' : ''} vencido${reponer.lotesVencidos > 1 ? 's' : ''} con existencia.`, ruta: 'inventario', accion: 'Ver inventario' });
  }
  if (reponer?.lotesPorVencer > 0) {
    lista.push({ clave: 'porVencer', texto: `${reponer.lotesPorVencer} lote${reponer.lotesPorVencer > 1 ? 's' : ''} por vencer.`, ruta: 'inventario', accion: 'Ver inventario' });
  }
  return lista;
}

function PorReponer({ reponer }) {
  const { lista, bajos, agotados } = reponer;
  const resumen = [bajos > 0 && `${bajos} bajo${bajos > 1 ? 's' : ''} el mínimo`, agotados > 0 && `${agotados} agotado${agotados > 1 ? 's' : ''}`].filter(Boolean).join(', ');
  return (
    <section className="lay_tarjeta" aria-labelledby="titulo-reponer">
      <div className="lay_tarjetaCabecera">
        <h2 id="titulo-reponer">Por reponer</h2>
        <p>{resumen || 'Nada bajo el mínimo'}</p>
      </div>

      {lista.length === 0 ? (
        <p className="lay_tarjetaVacio">Todo el inventario está por encima del mínimo.</p>
      ) : (
        <ul className="ini_reponer">
          {lista.map((p) => (
            <li key={p.id} className="ini_reponerFila">
              <div>
                <p className="ini_reponerProducto">{nombreCompleto(p)}</p>
                <p className="ini_reponerDetalle">Mínimo {textoCantidad(p.stockMinimo, p.unidad)}</p>
              </div>
              <span className={`eti_anaquel gen_cifra ${p.estado === 'agotado' ? 'eti_agotado' : ''}`}>
                {p.estado === 'agotado' ? 'Agotado' : `Quedan ${textoCantidad(p.existencia, p.unidad)}`}
              </span>
            </li>
          ))}
        </ul>
      )}

      <EnlaceAcceso ruta="inventario" className="lay_tarjetaEnlace">
        {bajos + agotados > lista.length ? `Ver los ${bajos + agotados} en inventario` : 'Ver inventario'}
      </EnlaceAcceso>
    </section>
  );
}

function Movimientos({ movimientos }) {
  return (
    <section className="lay_tarjeta" aria-labelledby="titulo-movimientos">
      <div className="lay_tarjetaCabecera">
        <h2 id="titulo-movimientos">Últimos movimientos</h2>
        <p>Documentos de hoy en esta sucursal</p>
      </div>

      {movimientos.length === 0 ? (
        <p className="lay_tarjetaVacio">Todavía no hay movimientos hoy.</p>
      ) : (
        <table className="tbl_datos">
          <thead>
            <tr>
              <th scope="col" className="tbl_ocultarMovil">
                Hora
              </th>
              <th scope="col">Tipo</th>
              <th scope="col">Detalle</th>
              <th scope="col" className="tbl_numero">
                Importe
              </th>
            </tr>
          </thead>
          <tbody>
            {movimientos.map((m) => (
              <tr key={`${m.ruta}-${m.tipo}-${m.fecha}`}>
                <td className="gen_cifra tbl_ocultarMovil ini_hora">{hora.format(new Date(m.fecha))}</td>
                <td>
                  <span className={`eti_tipo ${CLASE_TIPO[m.tipo] ?? ''}`}>{m.tipo}</span>
                </td>
                <td>
                  <EnlaceAcceso ruta={m.ruta} className="ini_enlaceDocumento" candado={false}>
                    {m.detalle}
                  </EnlaceAcceso>
                </td>
                <td className="gen_cifra tbl_numero">{formatoDinero(m.importe)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
