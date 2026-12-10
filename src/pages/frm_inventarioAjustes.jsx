import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { useAuth } from '../auth/ctx_auth.jsx';
import { listarAjustes } from '../api/api_inventario.js';
import { formatoDinero, formatoFechaHora } from '../utl_formato.js';
import { emitir, escuchar } from '../utl_eventos.js';
import { ESTADOS_DOCUMENTO } from '../utl_inventario.js';
import InventarioAjusteAgregar from './frm_inventarioAjustesAgregar.jsx';

// Lista de ajustes de inventario de la sucursal (pestaña propia, desde Inventario).
// Los borradores van primero. Con inventario.ajustes: «Nuevo ajuste»; si la sucursal todavía no
// tiene existencias se sugiere la carga inicial.
export default function InventarioAjustes() {
  const { usuario, tienePermiso } = useAuth();
  const navegar = useNavigate();
  const puedePreparar = tienePermiso('inventario.ajustes');
  const [estado, setEstado] = useState('');
  const [idSucursal, setIdSucursal] = useState('');
  const [pagina, setPagina] = useState(1);
  const [resultado, setResultado] = useState(null);
  const [error, setError] = useState('');
  const [agregando, setAgregando] = useState(false);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let vigente = true;
    listarAjustes({ estado, idSucursal, pagina })
      .then((r) => {
        if (!vigente) return;
        setResultado(r);
        setError('');
      })
      .catch((e) => vigente && setError(e.message));
    return () => {
      vigente = false;
    };
  }, [estado, idSucursal, pagina, version]);
  useEffect(() => escuchar('ajusteGuardado', () => setVersion((v) => v + 1)), []);

  const abrir = (a) => navegar(`/inventario/ajustes/${a.id}`);
  const ajustes = resultado?.ajustes ?? [];
  const paginas = resultado ? Math.max(1, Math.ceil(resultado.total / resultado.porPagina)) : 1;
  const esSesion = !idSucursal || Number(idSucursal) === usuario.sucursal.id;
  const sinAjustes = resultado && resultado.total === 0 && !estado;

  return (
    <div className="pro_pantalla">
      <header className="pro_cabecera">
        <div>
          <h1 className="gen_tituloPagina">Ajustes de inventario</h1>
          <p className="gen_textoSecundario pro_resumen">Conteos físicos, carga de existencias iniciales, mermas, daños y bajas por caducidad.</p>
        </div>
        {puedePreparar && esSesion && (
          <button type="button" className="btn_primario" disabled={!resultado} onClick={() => setAgregando(true)}>
            Nuevo ajuste
          </button>
        )}
      </header>

      {error && (
        <p className="inp_error" role="alert">
          {error}
        </p>
      )}

      {sinAjustes && puedePreparar && esSesion && (
        <div className="gen_aviso ope_mensaje" role="status">
          <span>¿Empiezas a usar el sistema? Registra lo que hay en la tienda con una carga de existencias iniciales.</span>
          <button type="button" className="btn_secundario" onClick={() => setAgregando('inicial')}>
            Cargar existencias iniciales
          </button>
        </div>
      )}

      <section className="lay_tarjeta pro_listado" aria-label="Ajustes">
        <div className="pro_filtros ope_filtros">
          <label className="inp_campo">
            <span>Estado</span>
            <select
              value={estado}
              onChange={(e) => {
                setEstado(e.target.value);
                setPagina(1);
              }}
            >
              <option value="">Todos</option>
              <option value="borrador">Borradores</option>
              <option value="aplicado">Aplicados</option>
              <option value="anulado">Anulados</option>
            </select>
          </label>
          {resultado?.sucursales.length > 1 && (
            <label className="inp_campo">
              <span>Sucursal</span>
              <select
                value={idSucursal || usuario.sucursal.id}
                onChange={(e) => {
                  setIdSucursal(Number(e.target.value) === usuario.sucursal.id ? '' : e.target.value);
                  setPagina(1);
                }}
              >
                {resultado.sucursales.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.nombre}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>

        {resultado &&
          (ajustes.length === 0 ? (
            <p className="lay_tarjetaVacio">{estado ? 'No hay ajustes con ese estado.' : 'Todavía no hay ajustes en esta sucursal.'}</p>
          ) : (
            <>
              <div className="pro_tablaContenedor">
                <table className="tbl_datos pro_tabla">
                  <thead>
                    <tr>
                      <th scope="col">Ajuste</th>
                      <th scope="col" className="tbl_ocultarMovil">
                        Preparó
                      </th>
                      <th scope="col" className="tbl_numero tbl_ocultarMovil">
                        Productos
                      </th>
                      <th scope="col" className="tbl_numero">
                        Valor
                      </th>
                      <th scope="col">Estado</th>
                      <th scope="col">
                        <span className="gen_soloLectores">Acciones</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {ajustes.map((a) => {
                      const e = ESTADOS_DOCUMENTO[a.estado];
                      return (
                        <tr key={a.id} className={a.estado === 'anulado' ? 'pro_filaInactiva' : undefined}>
                          <td>
                            <span className="pro_nombre">{resultado.motivos[a.motivo]?.nombre ?? a.motivo}</span>
                            <span className="pro_detalle">
                              <span className="pro_mono">{a.folio}</span> · {formatoFechaHora(a.aplicadoEn ?? a.fecha)}
                              {a.observacion && ` · ${a.observacion}`}
                            </span>
                          </td>
                          <td className="tbl_ocultarMovil">
                            {a.usuario}
                            {a.aplicadoPor && a.aplicadoPor !== a.usuario && <span className="pro_detalle">Aplicó {a.aplicadoPor}</span>}
                          </td>
                          <td className="tbl_numero tbl_ocultarMovil">
                            {a.lineas}
                            {a.estado === 'borrador' && a.lineas > 0 && <span className="pro_detalle">{a.conDiferencia} con diferencia</span>}
                          </td>
                          <td className={`tbl_numero ${a.valor < 0 ? 'ope_textoPeligro' : ''}`}>{a.valor ? formatoDinero(a.valor) : <span className="pro_sinDato">—</span>}</td>
                          <td>
                            <span className={`eti_estado ${e.clase}`}>{e.texto}</span>
                          </td>
                          <td className="pro_acciones">
                            <button type="button" className="btn_secundario pro_boton" onClick={() => abrir(a)}>
                              {a.estado === 'borrador' && puedePreparar && esSesion ? 'Continuar' : 'Ver'}
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              {paginas > 1 && (
                <nav className="pro_paginacion" aria-label="Páginas de la lista">
                  <span className="gen_textoSecundario">{resultado.total} ajustes</span>
                  <span className="pro_paginas">
                    <button type="button" className="btn_secundario pro_boton" disabled={pagina <= 1} onClick={() => setPagina((n) => n - 1)}>
                      Anterior
                    </button>
                    <span>
                      Página {pagina} de {paginas}
                    </span>
                    <button type="button" className="btn_secundario pro_boton" disabled={pagina >= paginas} onClick={() => setPagina((n) => n + 1)}>
                      Siguiente
                    </button>
                  </span>
                </nav>
              )}
            </>
          ))}
      </section>

      {resultado && puedePreparar && (
        <InventarioAjusteAgregar
          abierto={Boolean(agregando)}
          motivos={resultado.motivos}
          motivoInicial={agregando === 'inicial' ? 'inicial' : 'conteo'}
          sucursal={usuario.sucursal.nombre}
          alGuardar={(a) => {
            setAgregando(false);
            emitir('ajusteGuardado', a);
            abrir(a);
          }}
          alCerrar={() => setAgregando(false)}
        />
      )}
    </div>
  );
}
