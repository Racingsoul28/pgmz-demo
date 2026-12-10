import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { useAuth } from '../auth/ctx_auth.jsx';
import { listarClientes } from '../api/api_clientes.js';
import { formatoDinero } from '../utl_formato.js';
import { emitir, escuchar } from '../utl_eventos.js';
import { normal } from '../utl_clientes.js';
import { plural } from '../utl_productosAuxiliares.js';
import { soloDigitos, textoIdentidad, textoRtn } from '../utl_validacion.js';
import ClienteAgregar from './frm_clientesAgregar.jsx';

const FILTROS_CREDITO = {
  todos: { texto: 'Todos', cumple: () => true },
  credito: { texto: 'Con crédito', cumple: (c) => c.permiteCredito },
  saldo: { texto: 'Con saldo', cumple: (c) => c.saldo > 0 },
  vencido: { texto: 'Con saldo vencido', cumple: (c) => c.saldoVencido > 0 },
};

// Pantalla del aplicativo Clientes (módulo Catálogos).
//   - Lista completa con búsqueda por nombre, código, RTN, identidad, teléfono o contacto, y filtros
//     por estado y crédito. Muestra la cuenta de cada uno (saldo y vencido, en lempiras).
//   - «Consumidor final» es fijo (ventas sin cliente): se muestra primero y solo se consulta.
//   - Con clientes.editar: «Agregar cliente» (ventana) y «Editar» (pestaña propia); sin él, «Ver».
export default function Clientes() {
  const { tienePermiso } = useAuth();
  const navegar = useNavigate();
  const puedeEditar = tienePermiso('clientes.editar');
  const buscarRef = useRef(null);

  const [clientes, setClientes] = useState(null);
  const [buscar, setBuscar] = useState('');
  const [estado, setEstado] = useState('activos');
  const [credito, setCredito] = useState('todos');
  const [error, setError] = useState('');
  const [aviso, setAviso] = useState('');
  const [agregando, setAgregando] = useState(false);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let vigente = true;
    listarClientes()
      .then((r) => {
        if (!vigente) return;
        setClientes(r.clientes);
        setError('');
      })
      .catch((e) => vigente && setError(e.message));
    return () => {
      vigente = false;
    };
  }, [version]);
  useEffect(() => escuchar('clienteGuardado', () => setVersion((v) => v + 1)), []);

  const visibles = useMemo(() => {
    if (!clientes) return [];
    const termino = normal(buscar);
    const digitos = soloDigitos(buscar);
    const filtro = FILTROS_CREDITO[credito].cumple;
    return clientes.filter((c) => {
      if (estado === 'activos' && !c.activo) return false;
      if (estado === 'inactivos' && c.activo) return false;
      if (!filtro(c)) return false;
      if (!termino) return true;
      if ([c.nombre, c.codigo, c.contacto?.nombre].some((t) => normal(t).includes(termino))) return true;
      if (/^\d{4,}$/.test(digitos)) return [c.rtn, c.identidad, soloDigitos(c.telefono), soloDigitos(c.contacto?.telefono)].some((t) => t?.includes(digitos));
      return false;
    });
  }, [clientes, buscar, estado, credito]);

  const abrir = (c) => navegar(`/clientes/editar/${c.id}`);

  function clienteAgregado(c, { abrir: abrirlo }) {
    setAgregando(false);
    emitir('clienteGuardado', c);
    if (abrirlo) abrir(c);
    else setAviso(`Se agregó ${c.codigo} «${c.nombre}».`);
  }

  const registrados = clientes?.filter((c) => !c.esFijo) ?? [];
  const activos = registrados.filter((c) => c.activo).length;
  const saldoTotal = registrados.reduce((s, c) => s + c.saldo, 0);
  const vencidoTotal = registrados.reduce((s, c) => s + c.saldoVencido, 0);
  const hayFiltros = buscar || estado !== 'activos' || credito !== 'todos';

  return (
    <div className="pro_pantalla">
      <header className="pro_cabecera">
        <div>
          <h1 className="gen_tituloPagina">Clientes</h1>
          <p className="gen_textoSecundario pro_resumen">
            {clientes
              ? plural(activos, 'cliente activo', 'clientes activos') +
                (registrados.length !== activos ? ` · ${plural(registrados.length - activos, 'inactivo', 'inactivos')}` : '') +
                (saldoTotal > 0 ? ` · Por cobrar ${formatoDinero(saldoTotal)}` : '') +
                (vencidoTotal > 0 ? ` (${formatoDinero(vencidoTotal)} vencido)` : '')
              : 'Cargando…'}
          </p>
        </div>
        {puedeEditar && (
          <button
            type="button"
            className="btn_primario"
            disabled={!clientes}
            onClick={() => {
              setAviso('');
              setAgregando(true);
            }}
          >
            Agregar cliente
          </button>
        )}
      </header>

      {error && (
        <p className="inp_error" role="alert">
          {error}
        </p>
      )}
      {aviso && (
        <p className="gen_aviso" role="status">
          {aviso}
        </p>
      )}

      <section className="lay_tarjeta pro_listado" aria-label="Lista de clientes">
        <div className="pro_filtros cli_filtros">
          <label className="inp_campo pro_filtroBuscar">
            <span>Buscar</span>
            <input
              ref={buscarRef}
              type="search"
              value={buscar}
              onChange={(e) => setBuscar(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && visibles.length === 1) abrir(visibles[0]);
              }}
              placeholder="Nombre, código, RTN, identidad o teléfono"
              maxLength={80}
              autoComplete="off"
            />
          </label>
          <label className="inp_campo">
            <span>Crédito</span>
            <select value={credito} onChange={(e) => setCredito(e.target.value)}>
              {Object.entries(FILTROS_CREDITO).map(([k, f]) => (
                <option key={k} value={k}>
                  {f.texto}
                </option>
              ))}
            </select>
          </label>
          <label className="inp_campo">
            <span>Estado</span>
            <select value={estado} onChange={(e) => setEstado(e.target.value)}>
              <option value="activos">Activos</option>
              <option value="inactivos">Inactivos</option>
              <option value="todos">Todos</option>
            </select>
          </label>
          {hayFiltros && (
            <button
              type="button"
              className="btn_enlace pro_limpiar"
              onClick={() => {
                setBuscar('');
                setEstado('activos');
                setCredito('todos');
                buscarRef.current?.focus();
              }}
            >
              Quitar filtros
            </button>
          )}
        </div>

        {clientes &&
          (visibles.length === 0 ? (
            <p className="lay_tarjetaVacio">
              {registrados.length === 0 && !hayFiltros
                ? 'Todavía no hay clientes registrados.'
                : 'Ningún cliente coincide con la búsqueda o los filtros.'}
            </p>
          ) : (
            <div className="pro_tablaContenedor">
              <table className="tbl_datos pro_tabla">
                <thead>
                  <tr>
                    <th scope="col">Cliente</th>
                    <th scope="col" className="tbl_ocultarMovil">
                      Teléfono
                    </th>
                    <th scope="col" className="tbl_ocultarMovil">
                      Crédito
                    </th>
                    <th scope="col" className="tbl_numero">
                      Saldo
                    </th>
                    <th scope="col" className="tbl_ocultarMovil">
                      Estado
                    </th>
                    <th scope="col">
                      <span className="gen_soloLectores">Acciones</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {visibles.map((c) => (
                    <tr key={c.id} className={c.activo ? undefined : 'pro_filaInactiva'}>
                      <td>
                        <span className="pro_nombre">
                          {c.nombre}
                          {c.esFijo && <span className="pro_etiqueta cli_etiqueta">Fijo</span>}
                          {c.esExonerado && <span className="pro_etiqueta cli_etiqueta">Exonerado</span>}
                        </span>
                        <span className="pro_detalle">
                          <span className="pro_mono">{c.codigo}</span>
                          {c.rtn ? (
                            <>
                              {' · RTN '}
                              <span className="pro_mono">{textoRtn(c.rtn)}</span>
                            </>
                          ) : (
                            c.identidad && (
                              <>
                                {' · Id. '}
                                <span className="pro_mono">{textoIdentidad(c.identidad)}</span>
                              </>
                            )
                          )}
                          {c.esFijo && ' · Ventas sin cliente'}
                        </span>
                      </td>
                      <td className="tbl_ocultarMovil">
                        {c.telefono || c.contacto?.telefono || <span className="pro_sinDato">—</span>}
                        {!c.telefono && c.contacto?.telefono && <span className="pro_detalle">{c.contacto.nombre}</span>}
                      </td>
                      <td className="tbl_ocultarMovil">
                        {c.permiteCredito ? (
                          <>
                            Hasta {formatoDinero(c.limiteCredito)}
                            <span className="pro_detalle">{plural(c.diasCredito, 'día', 'días')} de plazo</span>
                          </>
                        ) : (
                          <span className="pro_sinDato">Contado</span>
                        )}
                      </td>
                      <td className="tbl_numero">
                        {c.saldo > 0 ? formatoDinero(c.saldo) : <span className="pro_sinDato">—</span>}
                        {c.saldoVencido > 0 && <span className="pro_detalle cli_vencido">Vencido {formatoDinero(c.saldoVencido)}</span>}
                      </td>
                      <td className="tbl_ocultarMovil">
                        <span className={`eti_estado pro_estado ${c.activo ? 'pro_estadoActivo' : 'pro_estadoInactivo'}`}>{c.activo ? 'Activo' : 'Inactivo'}</span>
                      </td>
                      <td className="pro_acciones">
                        <button
                          type="button"
                          className="btn_secundario pro_boton"
                          onClick={() => abrir(c)}
                          aria-label={`${puedeEditar && !c.esFijo ? 'Editar' : 'Ver'} ${c.nombre}`}
                        >
                          {puedeEditar && !c.esFijo ? 'Editar' : 'Ver'}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}
      </section>

      {puedeEditar && clientes && <ClienteAgregar abierto={agregando} otros={registrados} alGuardar={clienteAgregado} alCerrar={() => setAgregando(false)} />}
    </div>
  );
}
