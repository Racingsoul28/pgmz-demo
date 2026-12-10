import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { useAuth } from '../auth/ctx_auth.jsx';
import { listarProveedores } from '../api/api_proveedores.js';
import { formatoDinero } from '../utl_formato.js';
import { emitir, escuchar } from '../utl_eventos.js';
import { plural } from '../utl_productosAuxiliares.js';
import { textoCredito, textoVisita } from '../utl_proveedores.js';
import { soloDigitos, textoRtn } from '../utl_validacion.js';
import ProveedorAgregar from './frm_proveedoresAgregar.jsx';

// Quita tildes y pasa a minúsculas para buscar («Económica» = «economica»).
const normal = (t) => String(t ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

// Pantalla del aplicativo Proveedores (módulo Catálogos).
//   - Lista completa (son pocos) con búsqueda por nombre, razón social, código, RTN o contacto,
//     y filtro por estado. Muestra contacto principal, crédito, días de visita, productos y saldo.
//   - Con proveedores.editar: «Agregar proveedor» (ventana) y «Editar» (pestaña propia); sin él, «Ver».
export default function Proveedores() {
  const { tienePermiso } = useAuth();
  const navegar = useNavigate();
  const puedeEditar = tienePermiso('proveedores.editar');
  const buscarRef = useRef(null);

  const [proveedores, setProveedores] = useState(null);
  const [buscar, setBuscar] = useState('');
  const [estado, setEstado] = useState('activos');
  const [error, setError] = useState('');
  const [agregando, setAgregando] = useState(false);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let vigente = true;
    listarProveedores()
      .then((r) => {
        if (!vigente) return;
        setProveedores(r.proveedores);
        setError('');
      })
      .catch((e) => vigente && setError(e.message));
    return () => {
      vigente = false;
    };
  }, [version]);
  useEffect(() => escuchar('proveedorGuardado', () => setVersion((v) => v + 1)), []);

  const visibles = useMemo(() => {
    if (!proveedores) return [];
    const termino = normal(buscar.trim());
    const digitos = soloDigitos(buscar);
    return proveedores.filter((p) => {
      if (estado === 'activos' && !p.activo) return false;
      if (estado === 'inactivos' && p.activo) return false;
      if (!termino) return true;
      return (
        [p.nombre, p.razonSocial, p.codigo, p.contacto?.nombre].some((t) => normal(t).includes(termino)) ||
        (digitos.length >= 4 && /^\d+$/.test(digitos) && p.rtn.includes(digitos))
      );
    });
  }, [proveedores, buscar, estado]);

  const abrir = (p) => navegar(`/proveedores/editar/${p.id}`);

  function proveedorAgregado(p) {
    setAgregando(false);
    emitir('proveedorGuardado', p);
    abrir(p);
  }

  const activos = proveedores?.filter((p) => p.activo).length ?? 0;
  const conSaldo = proveedores?.filter((p) => p.saldo > 0) ?? [];
  const saldoTotal = conSaldo.reduce((s, p) => s + p.saldo, 0);
  const hayFiltros = buscar || estado !== 'activos';

  return (
    <div className="pro_pantalla">
      <header className="pro_cabecera">
        <div>
          <h1 className="gen_tituloPagina">Proveedores</h1>
          <p className="gen_textoSecundario pro_resumen">
            {proveedores
              ? plural(activos, 'proveedor activo', 'proveedores activos') +
                (proveedores.length !== activos ? ` · ${plural(proveedores.length - activos, 'inactivo', 'inactivos')}` : '') +
                (conSaldo.length ? ` · Se les debe ${formatoDinero(saldoTotal)}` : '')
              : 'Cargando…'}
          </p>
        </div>
        {puedeEditar && (
          <button type="button" className="btn_primario" disabled={!proveedores} onClick={() => setAgregando(true)}>
            Agregar proveedor
          </button>
        )}
      </header>

      {error && (
        <p className="inp_error" role="alert">
          {error}
        </p>
      )}

      <section className="lay_tarjeta pro_listado" aria-label="Lista de proveedores">
        <div className="pro_filtros prv_filtros">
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
              placeholder="Nombre, código, RTN o contacto"
              maxLength={80}
              autoComplete="off"
            />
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
                buscarRef.current?.focus();
              }}
            >
              Quitar filtros
            </button>
          )}
        </div>

        {proveedores &&
          (visibles.length === 0 ? (
            <p className="lay_tarjetaVacio">
              {proveedores.length === 0
                ? puedeEditar
                  ? 'Todavía no hay proveedores. Usa «Agregar proveedor» para registrar el primero.'
                  : 'Todavía no hay proveedores registrados.'
                : 'Ningún proveedor coincide con la búsqueda o el filtro.'}
            </p>
          ) : (
            <div className="pro_tablaContenedor">
              <table className="tbl_datos pro_tabla">
                <thead>
                  <tr>
                    <th scope="col">Proveedor</th>
                    <th scope="col" className="tbl_ocultarMovil">
                      Contacto
                    </th>
                    <th scope="col" className="tbl_ocultarMovil">
                      Condiciones
                    </th>
                    <th scope="col" className="tbl_numero tbl_ocultarMovil">
                      Productos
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
                  {visibles.map((p) => (
                    <tr key={p.id} className={p.activo ? undefined : 'pro_filaInactiva'}>
                      <td>
                        <span className="pro_nombre">{p.nombre}</span>
                        <span className="pro_detalle">
                          <span className="pro_mono">{p.codigo}</span>
                          {p.rtn && (
                            <>
                              {' · RTN '}
                              <span className="pro_mono">{textoRtn(p.rtn)}</span>
                            </>
                          )}
                        </span>
                      </td>
                      <td className="tbl_ocultarMovil">
                        {p.contacto ? (
                          <>
                            {p.contacto.nombre}
                            <span className="pro_detalle">{[p.contacto.cargo, p.contacto.telefono].filter(Boolean).join(' · ')}</span>
                          </>
                        ) : p.telefono ? (
                          p.telefono
                        ) : (
                          <span className="pro_sinDato">Sin contacto</span>
                        )}
                      </td>
                      <td className="tbl_ocultarMovil">
                        {textoCredito(p.diasCredito)}
                        {textoVisita(p.diasVisita) && <span className="pro_detalle">Visita: {textoVisita(p.diasVisita)}</span>}
                      </td>
                      <td className="tbl_numero tbl_ocultarMovil">{p.productos}</td>
                      <td className="tbl_numero">
                        {p.saldo > 0 ? formatoDinero(p.saldo) : <span className="pro_sinDato">—</span>}
                        {p.borradores > 0 && <span className="pro_detalle">{plural(p.borradores, 'compra en borrador', 'compras en borrador')}</span>}
                      </td>
                      <td className="tbl_ocultarMovil">
                        <span className={`eti_estado pro_estado ${p.activo ? 'pro_estadoActivo' : 'pro_estadoInactivo'}`}>{p.activo ? 'Activo' : 'Inactivo'}</span>
                      </td>
                      <td className="pro_acciones">
                        <button type="button" className="btn_secundario pro_boton" onClick={() => abrir(p)} aria-label={`${puedeEditar ? 'Editar' : 'Ver'} ${p.nombre}`}>
                          {puedeEditar ? 'Editar' : 'Ver'}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}
      </section>

      {puedeEditar && proveedores && (
        <ProveedorAgregar abierto={agregando} otros={proveedores} alGuardar={proveedorAgregado} alCerrar={() => setAgregando(false)} />
      )}
    </div>
  );
}
