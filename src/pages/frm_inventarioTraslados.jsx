import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { useAuth } from '../auth/ctx_auth.jsx';
import { listarTraslados } from '../api/api_inventario.js';
import { formatoDinero, formatoFechaHora, formatoNumero } from '../utl_formato.js';
import { emitir, escuchar } from '../utl_eventos.js';
import { ESTADOS_TRASLADO } from '../utl_inventario.js';
import TrasladoAgregar from './frm_inventarioTrasladosAgregar.jsx';

// Traslados de mercadería que salen de la sucursal o llegan a ella. Los que vienen en camino
// hacia esta sucursal van primero (se reciben al abrirlos).
export default function InventarioTraslados() {
  const { usuario, tienePermiso } = useAuth();
  const navegar = useNavigate();
  const puedeTrasladar = tienePermiso('inventario.traslados');
  const [filtros, setFiltros] = useState({ estado: '', idSucursal: '' });
  const [pagina, setPagina] = useState(1);
  const [resultado, setResultado] = useState(null);
  const [error, setError] = useState('');
  const [agregando, setAgregando] = useState(false);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let vigente = true;
    listarTraslados({ ...filtros, pagina })
      .then((r) => {
        if (!vigente) return;
        setResultado(r);
        setError('');
      })
      .catch((e) => vigente && setError(e.message));
    return () => {
      vigente = false;
    };
  }, [filtros, pagina, version]);
  useEffect(() => escuchar('trasladoGuardado', () => setVersion((v) => v + 1)), []);

  const cambiarFiltro = (campo, valor) => {
    setFiltros((f) => ({ ...f, [campo]: valor }));
    setPagina(1);
  };
  const abrir = (t) => navegar(`/inventario/traslados/${t.id}`);
  const traslados = resultado?.traslados ?? [];
  const paginas = resultado ? Math.max(1, Math.ceil(resultado.total / resultado.porPagina)) : 1;
  const idSucursal = resultado?.idSucursal ?? usuario.sucursal.id;
  const esSesion = idSucursal === usuario.sucursal.id;

  return (
    <div className="pro_pantalla">
      <header className="pro_cabecera">
        <div>
          <h1 className="gen_tituloPagina">Traslados</h1>
          <p className="gen_textoSecundario pro_resumen">Mercadería enviada a otras sucursales o recibida de ellas.</p>
        </div>
        {puedeTrasladar && esSesion && resultado?.destinos.length > 0 && (
          <button type="button" className="btn_primario" onClick={() => setAgregando(true)}>
            Nuevo traslado
          </button>
        )}
      </header>

      {error && (
        <p className="inp_error" role="alert">
          {error}
        </p>
      )}

      {resultado && (
        <section className="ope_datos" aria-label="Resumen de traslados">
          <button
            type="button"
            className={`ope_dato ${resultado.porRecibir ? 'ope_datoAlerta' : ''} ${filtros.estado === 'porRecibir' ? 'ope_datoActivo' : ''}`}
            onClick={() => cambiarFiltro('estado', filtros.estado === 'porRecibir' ? '' : 'porRecibir')}
            aria-pressed={filtros.estado === 'porRecibir'}
          >
            <span className="ope_datoTitulo">En camino hacia esta sucursal</span>
            <span className="ope_datoValor">{formatoNumero(resultado.porRecibir)}</span>
          </button>
        </section>
      )}

      <section className="lay_tarjeta pro_listado" aria-label="Traslados">
        <div className="pro_filtros ope_filtros">
          <label className="inp_campo">
            <span>Mostrar</span>
            <select value={filtros.estado} onChange={(e) => cambiarFiltro('estado', e.target.value)}>
              <option value="">Todos</option>
              <option value="porRecibir">Por recibir</option>
              <option value="borrador">Borradores</option>
              <option value="enviado">En camino</option>
              <option value="recibido">Recibidos</option>
              <option value="anulado">Anulados</option>
            </select>
          </label>
          {resultado?.sucursales.length > 1 && (
            <label className="inp_campo">
              <span>Sucursal</span>
              <select value={filtros.idSucursal || usuario.sucursal.id} onChange={(e) => cambiarFiltro('idSucursal', Number(e.target.value) === usuario.sucursal.id ? '' : e.target.value)}>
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
          (traslados.length === 0 ? (
            <p className="lay_tarjetaVacio">{filtros.estado ? 'Ningún traslado coincide con el filtro.' : 'Todavía no hay traslados de esta sucursal.'}</p>
          ) : (
            <>
              <div className="pro_tablaContenedor">
                <table className="tbl_datos pro_tabla">
                  <thead>
                    <tr>
                      <th scope="col">Traslado</th>
                      <th scope="col">Ruta</th>
                      <th scope="col" className="tbl_numero tbl_ocultarMovil">
                        Valor
                      </th>
                      <th scope="col">Estado</th>
                      <th scope="col">
                        <span className="gen_soloLectores">Acciones</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {traslados.map((t) => {
                      const e = ESTADOS_TRASLADO[t.estado];
                      const llega = t.idDestino === idSucursal;
                      const porRecibir = llega && t.estado === 'enviado';
                      return (
                        <tr key={t.id} className={t.estado === 'anulado' ? 'pro_filaInactiva' : undefined}>
                          <td>
                            <span className="pro_nombre pro_mono">{t.folio}</span>
                            <span className="pro_detalle">
                              {formatoFechaHora(t.fechaEnvio ?? t.creadoEn)} · {t.lineas} productos
                            </span>
                          </td>
                          <td>
                            {llega ? `Desde ${t.origen}` : `Hacia ${t.destino}`}
                            <span className="pro_detalle">{llega ? 'Entrada' : 'Salida'}</span>
                          </td>
                          <td className="tbl_numero ope_cifra tbl_ocultarMovil">{t.valor > 0 ? formatoDinero(t.valor) : <span className="pro_sinDato">—</span>}</td>
                          <td>
                            <span className={`eti_estado ${porRecibir ? 'ope_estadoAlerta' : e.clase}`}>{porRecibir ? 'Por recibir' : e.texto}</span>
                          </td>
                          <td className="pro_acciones">
                            <button type="button" className={porRecibir && puedeTrasladar && esSesion ? 'btn_primario pro_boton' : 'btn_secundario pro_boton'} onClick={() => abrir(t)}>
                              {porRecibir && puedeTrasladar && esSesion ? 'Recibir' : t.estado === 'borrador' && !llega && puedeTrasladar && esSesion ? 'Continuar' : 'Ver'}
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
                  <span className="gen_textoSecundario">{resultado.total} traslados</span>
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

      {resultado && puedeTrasladar && (
        <TrasladoAgregar
          abierto={agregando}
          destinos={resultado.destinos}
          origen={usuario.sucursal.nombre}
          alGuardar={(t) => {
            setAgregando(false);
            emitir('trasladoGuardado', t);
            abrir(t);
          }}
          alCerrar={() => setAgregando(false)}
        />
      )}
    </div>
  );
}
