import { useEffect, useId, useRef, useState } from 'react';
import { crearProducto, listarProductos } from '../api/api_productos.js';
import { formatoDinero } from '../utl_formato.js';
import {
  CAMPOS_PRODUCTO,
  PRODUCTO_VACIO,
  aEnviar,
  avisoCodigoBarras,
  nombreCompleto,
  validarCampoProducto,
  validarProducto,
} from '../utl_productos.js';
import ProductoCampos from './frm_productosCampos.jsx';

const CAMPOS_ALTA = ['nombre', 'presentacion', 'idMarca', 'idCategoria', 'idUnidad', 'idImpuesto', 'codigoBarras', 'precio', 'diasAlertaCaducidad'];

// Valores iniciales: unidad «UND» e impuesto 15 % si existen.
function inicial(listas) {
  const und = listas.unidades.find((u) => u.codigo === 'UND' && u.activo);
  const isv = listas.impuestos.find((i) => i.codigo === 'ISV15' && i.activo);
  return { ...PRODUCTO_VACIO, idUnidad: und ? String(und.id) : '', idImpuesto: isv ? String(isv.id) : '', codigoBarras: '', precio: '' };
}

// Ventana modal para agregar un producto (no abre pestaña). El código interno lo genera el sistema.
//   listas       → { categorias, marcas, unidades, impuestos }
//   sucursal     → nombre de la sucursal de la sesión (el precio inicial es el de ella)
//   puedePrecios → con productos.precios se pide el precio inicial
//   alGuardar(producto, { seguir })  → seguir = true con «Agregar y seguir» (la ventana queda abierta)
//   alCerrar
export default function ProductoAgregar({ abierto, listas, sucursal, puedePrecios, alGuardar, alCerrar }) {
  const ref = useRef(null);
  const id = useId();
  const [datos, setDatos] = useState(() => inicial(listas));
  const [errores, setErrores] = useState({});
  const [mensaje, setMensaje] = useState('');
  const [ultimo, setUltimo] = useState(null); // producto agregado con «Agregar y seguir»
  const [parecidos, setParecidos] = useState([]);
  const [guardando, setGuardando] = useState(false);

  useEffect(() => {
    const dialogo = ref.current;
    if (abierto && !dialogo.open) {
      setDatos(inicial(listas));
      setErrores({});
      setMensaje('');
      setUltimo(null);
      setParecidos([]);
      dialogo.showModal();
    }
    if (!abierto && dialogo.open) dialogo.close();
  }, [abierto, listas]);

  const campos = puedePrecios ? CAMPOS_ALTA : CAMPOS_ALTA.filter((c) => c !== 'precio');
  const contexto = { unidades: listas.unidades };

  function cambiar(campo, valor) {
    setDatos((d) => ({ ...d, [campo]: valor }));
    setErrores(({ [campo]: _quitado, ...resto }) => resto);
    if (campo === 'nombre' || campo === 'presentacion') setParecidos([]);
  }

  function revisar(campo) {
    if (!datos[campo]) return;
    const problema = validarCampoProducto(campo, datos, contexto);
    if (problema) setErrores((e) => ({ ...e, [campo]: problema }));
    // Productos que ya se llaman parecido (no impide guardar: puede ser otra marca o presentación).
    if ((campo === 'nombre' || campo === 'presentacion') && datos.nombre.trim().length >= 3) {
      const buscar = nombreCompleto({ nombre: datos.nombre.trim(), presentacion: datos.presentacion.trim() });
      listarProductos({ buscar, estado: 'todos', porPagina: 5 })
        .then((r) => setParecidos(r.productos))
        .catch(() => setParecidos([]));
    }
  }

  function mostrarErrores(errs, texto) {
    setErrores(errs);
    setMensaje(texto);
    const primero = CAMPOS_PRODUCTO.find((c) => errs[c]);
    if (primero) requestAnimationFrame(() => ref.current.querySelector(`[name="${primero}"]`)?.focus());
  }

  async function guardar(seguir) {
    const locales = validarProducto(datos, contexto, campos);
    if (Object.keys(locales).length) return mostrarErrores(locales, 'Revisa los campos marcados.');
    setGuardando(true);
    setMensaje('');
    try {
      const { activo: _a, ...generales } = aEnviar(datos);
      const producto = await crearProducto({
        ...generales,
        codigoBarras: datos.codigoBarras.trim() || undefined,
        ...(puedePrecios && { precio: datos.precio.trim() }),
      });
      alGuardar(producto, { seguir });
      if (seguir) {
        // Queda lista para el siguiente: se conservan la clasificación y el control de caducidad.
        setDatos((d) => ({ ...inicial(listas), idCategoria: d.idCategoria, idMarca: d.idMarca, idUnidad: d.idUnidad, idImpuesto: d.idImpuesto, controlaCaducidad: d.controlaCaducidad, diasAlertaCaducidad: d.diasAlertaCaducidad }));
        setErrores({});
        setParecidos([]);
        setUltimo(producto);
        requestAnimationFrame(() => ref.current.querySelector('[name="nombre"]')?.focus());
      }
    } catch (err) {
      mostrarErrores(err.detalles?.campos ?? (err.campo ? { [err.campo]: err.message } : {}), err.message);
    } finally {
      setGuardando(false);
    }
  }

  const aviso = !errores.codigoBarras && avisoCodigoBarras(datos.codigoBarras);
  const marca = (campo) => (errores[campo] ? { 'aria-invalid': 'true', 'aria-describedby': `${id}-${campo}-error` } : {});
  const error = (campo) =>
    errores[campo] && (
      <span id={`${id}-${campo}-error`} className="inp_errorCampo">
        {errores[campo]}
      </span>
    );

  return (
    <dialog
      ref={ref}
      className="dlg_dialogo dlg_formulario pro_dialogo"
      aria-labelledby={`${id}-titulo`}
      onCancel={(e) => {
        e.preventDefault();
        if (!guardando) alCerrar();
      }}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          guardar(false);
        }}
        noValidate
      >
        <h2 id={`${id}-titulo`} className="dlg_titulo">
          Agregar producto
        </h2>
        <div className="dlg_cuerpo pro_formulario">
          {ultimo && !mensaje && (
            <p className="gen_aviso" role="status">
              Se agregó <span className="pro_mono">{ultimo.codigo}</span> «{nombreCompleto(ultimo)}». Puedes seguir con el siguiente.
            </p>
          )}
          {mensaje && (
            <p className="inp_error" role="alert">
              {mensaje}
            </p>
          )}
          <ProductoCampos
            idBase={id}
            datos={datos}
            errores={errores}
            listas={listas}
            alCambiar={cambiar}
            alSalir={revisar}
            soloLectura={guardando}
            compacto
            extra={
              <fieldset className="pro_seccion">
                <legend>Venta</legend>
                <div className="pro_fila">
                  <label className="inp_campo">
                    <span>
                      Código de barras <span className="pro_opcional">(opcional)</span>
                    </span>
                    <input
                      name="codigoBarras"
                      value={datos.codigoBarras}
                      onChange={(e) => cambiar('codigoBarras', e.target.value)}
                      onBlur={() => revisar('codigoBarras')}
                      // El lector de códigos «escribe» el código y termina con Enter: no debe enviar el formulario.
                      onKeyDown={(e) => e.key === 'Enter' && e.preventDefault()}
                      disabled={guardando}
                      maxLength={50}
                      autoComplete="off"
                      placeholder="Escanéalo o escríbelo"
                      className="pro_mono"
                      {...marca('codigoBarras')}
                    />
                    {error('codigoBarras') || (aviso && <span className="inp_ayuda pro_avisoCampo">{aviso}</span>)}
                  </label>
                  {puedePrecios && (
                    <label className="inp_campo">
                      <span>
                        Precio de venta <span className="inp_requerido">*</span>
                      </span>
                      <input
                        name="precio"
                        value={datos.precio}
                        onChange={(e) => cambiar('precio', e.target.value.replace(',', '.'))}
                        onBlur={() => revisar('precio')}
                        disabled={guardando}
                        inputMode="decimal"
                        maxLength={12}
                        autoComplete="off"
                        placeholder="0.00"
                        {...marca('precio')}
                      />
                      {error('precio') || (
                        <span className="inp_ayuda">
                          En {sucursal}, ISV incluido
                          {datos.precio && !validarCampoProducto('precio', datos) ? `: ${formatoDinero(Number(datos.precio))}` : ''}.
                        </span>
                      )}
                    </label>
                  )}
                </div>
                {!puedePrecios && (
                  <p className="inp_ayuda">
                    Quedará sin precio: no se podrá vender hasta que alguien con permiso para cambiar precios lo registre.
                  </p>
                )}
              </fieldset>
            }
          />
          {parecidos.length > 0 && (
            <div className="pro_parecidos" role="status">
              <p>Ya hay productos con un nombre parecido (revisa que no sea el mismo):</p>
              <ul>
                {parecidos.map((p) => (
                  <li key={p.id}>
                    <span className="pro_mono">{p.codigo}</span> {nombreCompleto(p)}
                    {p.marca && ` · ${p.marca.nombre}`}
                    {!p.activo && ' (inactivo)'}
                  </li>
                ))}
              </ul>
            </div>
          )}
          <p className="inp_ayuda">
            <span className="inp_requerido">*</span> Campo obligatorio · El código interno (P00001…) lo asigna el sistema.
          </p>
        </div>
        <div className="dlg_acciones">
          <button type="button" className="btn_secundario" onClick={alCerrar} disabled={guardando}>
            {ultimo ? 'Cerrar' : 'Cancelar'}
          </button>
          <button type="button" className="btn_secundario" onClick={() => guardar(true)} disabled={guardando}>
            Agregar y seguir
          </button>
          <button type="submit" className="btn_primario" disabled={guardando}>
            {guardando ? 'Guardando…' : 'Agregar producto'}
          </button>
        </div>
      </form>
    </dialog>
  );
}
