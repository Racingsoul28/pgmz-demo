import { useEffect, useId, useRef, useState } from 'react';
import { crearAuxiliar, editarAuxiliar } from '../api/api_productosAuxiliares.js';
import {
  CAMPOS_AUXILIAR,
  TIPOS_AUXILIARES,
  aEnviar,
  bloqueoDesactivar,
  datosDe,
  plural,
  vacio,
  validarAuxiliar,
  validarCampoAuxiliar,
} from '../utl_productosAuxiliares.js';

// Ventana modal para agregar o editar una categoría, marca o unidad (son registros pequeños:
// no abren pestaña propia).
//   tipo      → 'categorias' | 'marcas' | 'unidades'
//   registro  → el que se edita; null para agregar
//   listas    → { categorias, marcas, unidades } cargadas (repetidos y categorías principales)
//   alGuardar → recibe la respuesta del servidor ({ registro, ...todas las listas })
//   alCerrar  → se cierra sin guardar
export default function ProductosAuxiliaresFormulario({ abierto, tipo, registro, listas, alGuardar, alCerrar }) {
  const ref = useRef(null);
  const id = useId();
  const [base, setBase] = useState(null); // registro como estaba al abrir (o tras cargar los datos actuales)
  const [datos, setDatos] = useState(() => vacio(tipo));
  const [errores, setErrores] = useState({});
  const [mensaje, setMensaje] = useState('');
  const [conflicto, setConflicto] = useState(null);
  const [guardando, setGuardando] = useState(false);

  useEffect(() => {
    const dialogo = ref.current;
    if (abierto && !dialogo.open) {
      setBase(registro);
      setDatos(registro ? datosDe(tipo, registro) : vacio(tipo));
      setErrores({});
      setMensaje('');
      setConflicto(null);
      dialogo.showModal();
    }
    if (!abierto && dialogo.open) dialogo.close();
  }, [abierto, tipo, registro]);

  const nombres = TIPOS_AUXILIARES[tipo];
  const editando = Boolean(base);
  const lista = listas[tipo] ?? [];
  const bloqueo = editando ? bloqueoDesactivar(tipo, base) : '';
  const sinCambios = editando && JSON.stringify(aEnviar(tipo, datos)) === JSON.stringify(aEnviar(tipo, datosDe(tipo, base)));

  // Categorías que pueden ser principales: activas, sin categoría principal y distintas de esta.
  // Si la guardada ya no cumple (p. ej. se desactivó), se muestra igual para no perderla.
  const principales =
    tipo === 'categorias'
      ? listas.categorias
          .filter((c) => c.idCategoriaPadre === null && c.id !== base?.id && (c.activo || c.id === base?.idCategoriaPadre))
          .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'))
      : [];
  const tieneSubcategorias = tipo === 'categorias' && base?.subcategoriasTotal > 0;
  const decimalesFijos = tipo === 'unidades' && base?.productosTotal > 0;

  function cambiar(campo, valor) {
    setDatos((d) => ({ ...d, [campo]: valor }));
    setErrores(({ [campo]: _quitado, ...resto }) => resto);
  }

  function revisar(campo) {
    if (!datos[campo]) return;
    const problema = validarCampoAuxiliar(tipo, campo, datos, lista, base?.id ?? null);
    if (problema) setErrores((e) => ({ ...e, [campo]: problema }));
  }

  function mostrarErrores(campos, texto) {
    setErrores(campos);
    setMensaje(texto);
    const primero = CAMPOS_AUXILIAR[tipo].find((c) => campos[c]);
    if (primero) requestAnimationFrame(() => ref.current.querySelector(`[name="${primero}"]`)?.focus());
  }

  async function guardar(e) {
    e.preventDefault();
    if (sinCambios) return alCerrar();
    const locales = validarAuxiliar(tipo, datos, lista, base?.id ?? null);
    if (editando && base.activo && !datos.activo && bloqueo) locales.activo = `No se puede desactivar: ${bloqueo}`;
    if (Object.keys(locales).length) return mostrarErrores(locales, 'Revisa los campos marcados.');

    setGuardando(true);
    setMensaje('');
    try {
      const enviar = aEnviar(tipo, datos);
      const respuesta = editando
        ? await editarAuxiliar(tipo, base.id, { ...enviar, original: aEnviar(tipo, datosDe(tipo, base)) })
        : await crearAuxiliar(tipo, (({ activo: _a, ...resto }) => resto)(enviar));
      alGuardar(respuesta);
    } catch (err) {
      if (err.codigo === 'modificado') {
        setConflicto(err.detalles.registro);
        setMensaje(err.message);
      } else {
        mostrarErrores(err.detalles?.campos ?? (err.campo ? { [err.campo]: err.message } : {}), err.message);
      }
    } finally {
      setGuardando(false);
    }
  }

  function cargarActuales() {
    setBase(conflicto);
    setDatos(datosDe(tipo, conflicto));
    setConflicto(null);
    setErrores({});
    setMensaje('');
  }

  const marca = (campo) => (errores[campo] ? { 'aria-invalid': 'true', 'aria-describedby': `${id}-${campo}-error` } : {});
  const error = (campo) =>
    errores[campo] ? (
      <span id={`${id}-${campo}-error`} className="inp_errorCampo">
        {errores[campo]}
      </span>
    ) : null;
  const texto = (campo, extra) => ({
    name: campo,
    value: datos[campo],
    disabled: guardando,
    onChange: (e) => cambiar(campo, e.target.value),
    onBlur: () => revisar(campo),
    autoComplete: 'off',
    ...marca(campo),
    ...extra,
  });

  return (
    <dialog
      ref={ref}
      className="dlg_dialogo dlg_formulario"
      aria-labelledby={`${id}-titulo`}
      onCancel={(e) => {
        e.preventDefault();
        if (!guardando) alCerrar();
      }}
    >
      <form onSubmit={guardar} noValidate>
        <h2 id={`${id}-titulo`} className="dlg_titulo">
          {editando ? `Editar ${nombres.uno}` : nombres.agregar}
        </h2>
        <div className="dlg_cuerpo pro_formulario">
          {mensaje && (
            <div className="inp_error pro_mensaje" role="alert">
              <span>{mensaje}</span>
              {conflicto && (
                <button type="button" className="btn_secundario" onClick={cargarActuales}>
                  Cargar datos actuales
                </button>
              )}
            </div>
          )}

          {tipo === 'unidades' && (
            <label className="inp_campo pro_campoCorto">
              <span>
                Código <span className="inp_requerido">*</span>
              </span>
              <input {...texto('codigo', { maxLength: 10, placeholder: 'DOC' })} onChange={(e) => cambiar('codigo', e.target.value.toUpperCase())} />
              {error('codigo')}
            </label>
          )}

          <label className="inp_campo">
            <span>
              Nombre <span className="inp_requerido">*</span>
            </span>
            <input
              {...texto('nombre', {
                maxLength: tipo === 'unidades' ? 40 : 80,
                placeholder: { categorias: 'Gaseosas', marcas: 'Dos Pinos', unidades: 'Docena' }[tipo],
              })}
            />
            {error('nombre')}
          </label>

          {tipo === 'categorias' && (
            <label className="inp_campo">
              <span>
                Categoría principal <span className="pro_opcional">(opcional)</span>
              </span>
              <select {...texto('idCategoriaPadre')} disabled={guardando || tieneSubcategorias}>
                <option value="">Ninguna: es una categoría principal</option>
                {principales.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.nombre}
                    {!c.activo ? ' (inactiva)' : ''}
                  </option>
                ))}
              </select>
              {error('idCategoriaPadre')}
              <span className="inp_ayuda">
                {tieneSubcategorias
                  ? `Tiene ${plural(base.subcategoriasTotal, 'subcategoría', 'subcategorías')}, así que sigue siendo principal.`
                  : 'Elige una para que esta sea una subcategoría (por ejemplo, Gaseosas dentro de Bebidas).'}
              </span>
            </label>
          )}

          {tipo === 'unidades' && (
            <>
              <label className="pro_casilla">
                <input
                  type="checkbox"
                  name="permiteDecimales"
                  checked={datos.permiteDecimales}
                  disabled={guardando || decimalesFijos}
                  onChange={(e) => cambiar('permiteDecimales', e.target.checked)}
                  {...marca('permiteDecimales')}
                />
                <span>
                  Permite decimales
                  <span className="inp_ayuda pro_casillaAyuda">
                    {decimalesFijos
                      ? `La usan ${plural(base.productosTotal, 'producto', 'productos')}: ya no se puede cambiar.`
                      : 'Para lo que se vende por peso o medida (1.5 libras, 0.75 litros).'}
                  </span>
                </span>
              </label>
              {error('permiteDecimales')}
            </>
          )}

          {editando && (
            <>
              <label className="pro_casilla">
                <input
                  type="checkbox"
                  name="activo"
                  checked={datos.activo}
                  disabled={guardando || (base.activo && datos.activo && Boolean(bloqueo))}
                  onChange={(e) => cambiar('activo', e.target.checked)}
                  {...marca('activo')}
                />
                <span>
                  {nombres.activa}
                  <span className="inp_ayuda pro_casillaAyuda">
                    {base.activo && bloqueo
                      ? `No se puede desactivar: ${bloqueo}`
                      : 'Si se desactiva, no se ofrece al crear o editar productos; los que ya la tienen la conservan.'}
                  </span>
                </span>
              </label>
              {error('activo')}
              <p className="inp_ayuda pro_uso">
                {base.productosTotal === 0
                  ? 'Ningún producto la usa todavía.'
                  : `La usan ${plural(base.productosTotal, 'producto', 'productos')}` +
                    (base.productos !== base.productosTotal ? ` (${base.productos} activos).` : '.')}
              </p>
            </>
          )}

          <p className="inp_ayuda">
            <span className="inp_requerido">*</span> Campo obligatorio
          </p>
        </div>
        <div className="dlg_acciones">
          <button type="button" className="btn_secundario" onClick={alCerrar} disabled={guardando}>
            Cancelar
          </button>
          <button type="submit" className="btn_primario" disabled={guardando || conflicto !== null}>
            {guardando ? 'Guardando…' : editando ? 'Guardar cambios' : nombres.agregar}
          </button>
        </div>
      </form>
    </dialog>
  );
}
