import { useEffect, useId, useMemo, useState } from 'react';
import { useAuth } from '../auth/ctx_auth.jsx';
import { listarAuxiliares } from '../api/api_productosAuxiliares.js';
import { emitir, escuchar } from '../utl_eventos.js';
import { TIPOS_AUXILIARES, arbolCategorias, plural } from '../utl_productosAuxiliares.js';
import ProductosAuxiliaresFormulario from './frm_productosAuxiliaresFormulario.jsx';

// Sección «Categorías, marcas y unidades» dentro de la pantalla Productos (frm_productos).
// Una pestaña interna por tipo. Con productos.auxiliares se agregan y editan en una ventana;
// sin él se muestran solo para consulta. Los impuestos siempre son de consulta (los fija la ley).
// Al guardar avisa con el evento 'auxiliaresProductosGuardados' (las pantallas de productos
// actualizan sus listas de opciones).

const normalizar = (texto) =>
  (texto ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();

const PESTANAS = ['categorias', 'marcas', 'unidades', 'impuestos'];

function Estado({ activo }) {
  return (
    <span className={`eti_estado pro_estado ${activo ? 'pro_estadoActivo' : 'pro_estadoInactivo'}`}>
      {activo ? 'Activa' : 'Inactiva'}
    </span>
  );
}

export default function ProductosAuxiliares() {
  const id = useId();
  const { tienePermiso } = useAuth();
  const puedeAdministrar = tienePermiso('productos.auxiliares');
  const [listas, setListas] = useState(null);
  const [error, setError] = useState('');
  const [aviso, setAviso] = useState('');
  const [pestana, setPestana] = useState('categorias');
  const [busqueda, setBusqueda] = useState('');
  const [verInactivas, setVerInactivas] = useState(true);
  const [formulario, setFormulario] = useState(null); // { tipo, registro } con la ventana abierta

  useEffect(() => {
    let vigente = true;
    listarAuxiliares()
      .then((d) => vigente && setListas(d))
      .catch((e) => vigente && setError(e.message));
    return () => {
      vigente = false;
    };
  }, []);

  // Guardados en otra pantalla, o cambios de productos que alteran los totales.
  useEffect(() => {
    const dejar = [
      escuchar('auxiliaresProductosGuardados', (d) => setListas(d)),
      escuchar('productoGuardado', () => listarAuxiliares().then(setListas).catch(() => {})),
    ];
    return () => dejar.forEach((fn) => fn());
  }, []);

  const filas = useMemo(() => {
    if (!listas) return [];
    const termino = normalizar(busqueda.trim());
    const base = pestana === 'categorias' ? arbolCategorias(listas.categorias) : listas[pestana];
    return base.filter((r) => {
      if (!verInactivas && !r.activo) return false;
      if (!termino) return true;
      return [r.nombre, r.codigo, r.padre?.nombre].some((v) => normalizar(v).includes(termino));
    });
  }, [listas, pestana, busqueda, verInactivas]);

  function abrir(tipo, registro = null) {
    setAviso('');
    setFormulario({ tipo, registro });
  }

  function guardado({ registro, ...nuevas }) {
    const { tipo } = formulario;
    const editando = Boolean(formulario.registro);
    setListas(nuevas);
    emitir('auxiliaresProductosGuardados', nuevas);
    setFormulario(null);
    setAviso(
      editando
        ? `Se guardaron los cambios de «${registro.nombre}».`
        : `Se agregó la ${TIPOS_AUXILIARES[tipo].uno} «${registro.nombre}».`,
    );
  }

  const tipoActual = TIPOS_AUXILIARES[pestana];
  const editable = puedeAdministrar && pestana !== 'impuestos';
  const total = listas?.[pestana]?.length ?? 0;
  const inactivas = listas?.[pestana]?.filter((r) => !r.activo).length ?? 0;

  const productos = (r) => (
    <td className="tbl_numero">
      {r.productos}
      {r.productosTotal !== r.productos && (
        <span className="pro_detalle">+{plural(r.productosTotal - r.productos, 'inactivo', 'inactivos')}</span>
      )}
    </td>
  );
  const accion = (r) =>
    editable && (
      <td className="pro_acciones">
        <button
          type="button"
          className="btn_secundario pro_boton"
          onClick={() => abrir(pestana, listas[pestana].find((x) => x.id === r.id))}
          aria-label={`Editar ${tipoActual.uno} ${r.nombre}`}
        >
          Editar
        </button>
      </td>
    );

  return (
    <section className="lay_tarjeta pro_auxiliares" aria-labelledby={`${id}-titulo`}>
      <div className="lay_tarjetaCabecera">
        <h2 id={`${id}-titulo`}>Categorías, marcas y unidades</h2>
        <p>Las opciones que se eligen al crear o editar un producto.</p>
      </div>

      <div className="pro_pestanas" role="tablist" aria-label="Tipo de dato">
        {PESTANAS.map((p) => (
          <button
            key={p}
            type="button"
            role="tab"
            id={`${id}-${p}`}
            aria-selected={pestana === p}
            aria-controls={`${id}-panel`}
            className="pro_pestana"
            onClick={() => {
              setPestana(p);
              setBusqueda('');
            }}
          >
            {TIPOS_AUXILIARES[p].titulo}
            {listas && <span className="pro_contador">{listas[p].length}</span>}
          </button>
        ))}
      </div>

      <div id={`${id}-panel`} role="tabpanel" aria-labelledby={`${id}-${pestana}`} className="pro_panel">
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

        {listas && (
          <>
            <div className="pro_herramientas">
              {pestana === 'impuestos' ? (
                <p className="inp_ayuda pro_nota">Las tasas del ISV las fija la ley: aquí solo se consultan.</p>
              ) : (
                <>
                  <label className="inp_campo pro_buscar">
                    <span className="gen_soloLectores">Buscar</span>
                    <input
                      type="search"
                      value={busqueda}
                      onChange={(e) => setBusqueda(e.target.value)}
                      placeholder={`Buscar ${tipoActual.titulo.toLowerCase()}`}
                      maxLength={60}
                    />
                  </label>
                  {inactivas > 0 && (
                    <label className="pro_casilla pro_verInactivas">
                      <input type="checkbox" checked={verInactivas} onChange={(e) => setVerInactivas(e.target.checked)} />
                      <span>Mostrar inactivas ({inactivas})</span>
                    </label>
                  )}
                </>
              )}
              {editable && (
                <button type="button" className="btn_primario pro_agregar" onClick={() => abrir(pestana)}>
                  {tipoActual.agregar}
                </button>
              )}
            </div>

            {filas.length === 0 ? (
              <p className="lay_tarjetaVacio">
                {total === 0
                  ? `Todavía no hay ${tipoActual.titulo.toLowerCase()} registradas.`
                  : `Ninguna ${tipoActual.uno} coincide con la búsqueda.`}
              </p>
            ) : (
              <div className="pro_tablaContenedor">
                <table className="tbl_datos">
                  <thead>
                    <tr>
                      {(pestana === 'unidades' || pestana === 'impuestos') && <th scope="col">Código</th>}
                      <th scope="col">Nombre</th>
                      {pestana === 'unidades' && <th scope="col">Decimales</th>}
                      {pestana === 'impuestos' && (
                        <th scope="col" className="tbl_numero">
                          Tasa
                        </th>
                      )}
                      <th scope="col" className="tbl_numero">
                        Productos
                      </th>
                      {pestana !== 'impuestos' && <th scope="col">Estado</th>}
                      {editable && (
                        <th scope="col">
                          <span className="gen_soloLectores">Acciones</span>
                        </th>
                      )}
                    </tr>
                  </thead>
                  <tbody>
                    {filas.map((r) => (
                      <tr key={r.id} className={r.activo ? undefined : 'pro_filaInactiva'}>
                        {(pestana === 'unidades' || pestana === 'impuestos') && <td className="pro_mono">{r.codigo}</td>}
                        <td>
                          <span className={r.nivel === 1 ? 'pro_subcategoria' : 'pro_nombre'}>{r.nombre}</span>
                          {r.nivel === 0 && r.subcategoriasTotal > 0 && (
                            <span className="pro_detalle">{plural(r.subcategoriasTotal, 'subcategoría', 'subcategorías')}</span>
                          )}
                        </td>
                        {pestana === 'unidades' && <td>{r.permiteDecimales ? 'Sí' : 'No'}</td>}
                        {pestana === 'impuestos' && <td className="tbl_numero">{r.porcentaje} %</td>}
                        {productos(r)}
                        {pestana !== 'impuestos' && (
                          <td>
                            <Estado activo={r.activo} />
                          </td>
                        )}
                        {accion(r)}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}
      </div>

      {editable && listas && formulario && (
        <ProductosAuxiliaresFormulario
          abierto
          tipo={formulario.tipo}
          registro={formulario.registro}
          listas={listas}
          alGuardar={guardado}
          alCerrar={() => setFormulario(null)}
        />
      )}
    </section>
  );
}
