import { useId, useState } from 'react';
import { agregarCodigoBarras, editarCodigoBarras, quitarCodigoBarras } from '../api/api_productos.js';
import DialogoConfirmar from '../components/cmp_dialogoConfirmar.jsx';
import { avisoCodigoBarras, textoCantidad, validarCampoProducto, validarFactor } from '../utl_productos.js';

// Tarjeta «Códigos de barras» de la pestaña de un producto (frm_productosEditar).
// Cada cambio se guarda al momento. El factor indica cuántas unidades representa el código
// (caja de 12 = 12): al escanearlo en Ventas o Compras se cuentan esas unidades.
//   producto  → con listaCodigos y unidad
//   editable  → con productos.editar
//   alGuardar(producto actualizado, texto del aviso)
export default function ProductoCodigos({ producto, editable, alGuardar }) {
  const id = useId();
  const [nuevo, setNuevo] = useState({ codigoBarras: '', factor: '', esPrincipal: false });
  const [errores, setErrores] = useState({});
  const [editando, setEditando] = useState(null); // { id, factor } del código cuyo factor se cambia
  const [porQuitar, setPorQuitar] = useState(null);
  const [ocupado, setOcupado] = useState(false);
  const [mensaje, setMensaje] = useState('');
  const unidad = producto.unidad;
  const codigos = producto.listaCodigos;

  async function ejecutar(accion, texto) {
    setOcupado(true);
    setMensaje('');
    try {
      const p = await accion();
      alGuardar(p, texto);
      return true;
    } catch (err) {
      if (err.detalles?.campos) setErrores(err.detalles.campos);
      setMensaje(err.message);
      return false;
    } finally {
      setOcupado(false);
    }
  }

  async function agregar(e) {
    e.preventDefault();
    const errs = {};
    const codigo = nuevo.codigoBarras.trim();
    if (!codigo) errs.codigoBarras = 'Escribe o escanea el código de barras.';
    else {
      const problema = validarCampoProducto('codigoBarras', nuevo);
      if (problema) errs.codigoBarras = problema;
      else if (codigos.some((c) => c.codigoBarras === codigo)) errs.codigoBarras = 'Este producto ya tiene ese código.';
    }
    const factor = validarFactor(nuevo.factor, unidad.permiteDecimales);
    if (factor) errs.factor = factor;
    setErrores(errs);
    if (Object.keys(errs).length) return;
    const ok = await ejecutar(
      () => agregarCodigoBarras(producto.id, { codigoBarras: codigo, factor: nuevo.factor.trim() || 1, esPrincipal: nuevo.esPrincipal }),
      `Se agregó el código ${codigo}.`,
    );
    if (ok) {
      setNuevo({ codigoBarras: '', factor: '', esPrincipal: false });
      setErrores({});
    }
  }

  async function guardarFactor(c) {
    const problema = validarFactor(editando.factor, unidad.permiteDecimales);
    if (problema) return setErrores({ [`factor-${c.id}`]: problema });
    const factor = Number(editando.factor.trim() || 1);
    if (factor === c.factor) return setEditando(null);
    const ok = await ejecutar(() => editarCodigoBarras(producto.id, c.id, { factor, esPrincipal: c.esPrincipal }), `Se cambió el factor del código ${c.codigoBarras}.`);
    if (ok) setEditando(null);
  }

  const marcarPrincipal = (c) =>
    ejecutar(() => editarCodigoBarras(producto.id, c.id, { factor: c.factor, esPrincipal: true }), `${c.codigoBarras} es ahora el código principal.`);

  async function quitar() {
    const c = porQuitar;
    await ejecutar(() => quitarCodigoBarras(producto.id, c.id), `Se quitó el código ${c.codigoBarras}.`);
    setPorQuitar(null);
  }

  const aviso = !errores.codigoBarras && avisoCodigoBarras(nuevo.codigoBarras);
  const marca = (campo) => (errores[campo] ? { 'aria-invalid': 'true', 'aria-describedby': `${id}-${campo}-error` } : {});
  const error = (campo) =>
    errores[campo] && (
      <span id={`${id}-${campo}-error`} className="inp_errorCampo">
        {errores[campo]}
      </span>
    );

  return (
    <section className="lay_tarjeta" aria-labelledby={`${id}-titulo`}>
      <div className="lay_tarjetaCabecera">
        <h2 id={`${id}-titulo`}>Códigos de barras</h2>
        <p>El principal es el que se imprime en etiquetas. El factor es cuántas unidades representa.</p>
      </div>
      {mensaje && (
        <p className="inp_error pro_mensajeTarjeta" role="alert">
          {mensaje}
        </p>
      )}

      {codigos.length === 0 ? (
        <p className="lay_tarjetaVacio">Sin códigos de barras: se vende buscándolo por nombre o por su código {producto.codigo}.</p>
      ) : (
        <ul className="pro_listaSimple">
          {codigos.map((c) => (
            <li key={c.id}>
              <span className="pro_codigoDatos">
                <span className="pro_mono pro_nombre">{c.codigoBarras}</span>
                {editando?.id === c.id ? (
                  <span className="pro_factorEdicion">
                    <label className="inp_campo">
                      <span className="gen_soloLectores">Factor de {c.codigoBarras}</span>
                      <input
                        value={editando.factor}
                        onChange={(e) => setEditando({ id: c.id, factor: e.target.value })}
                        inputMode="decimal"
                        maxLength={9}
                        autoFocus
                        disabled={ocupado}
                        {...marca(`factor-${c.id}`)}
                      />
                    </label>
                    <button type="button" className="btn_secundario pro_boton" onClick={() => guardarFactor(c)} disabled={ocupado}>
                      Guardar
                    </button>
                    <button type="button" className="btn_enlace" onClick={() => setEditando(null)} disabled={ocupado}>
                      Cancelar
                    </button>
                  </span>
                ) : (
                  <span className="pro_detalle">
                    {c.factor === 1 ? `1 ${unidad.codigo}` : `Representa ${textoCantidad(c.factor, unidad.codigo)}`}
                    {digitoAviso(c.codigoBarras)}
                  </span>
                )}
                {error(`factor-${c.id}`)}
              </span>
              <span className="pro_codigoAcciones">
                {c.esPrincipal ? (
                  <span className="pro_etiqueta pro_etiquetaPrincipal">Principal</span>
                ) : (
                  editable && (
                    <button type="button" className="btn_enlace" onClick={() => marcarPrincipal(c)} disabled={ocupado}>
                      Hacer principal
                    </button>
                  )
                )}
                {editable && editando?.id !== c.id && (
                  <>
                    <button
                      type="button"
                      className="btn_enlace"
                      onClick={() => {
                        setErrores({});
                        setEditando({ id: c.id, factor: String(c.factor) });
                      }}
                      disabled={ocupado}
                      aria-label={`Cambiar el factor de ${c.codigoBarras}`}
                    >
                      Factor
                    </button>
                    <button type="button" className="btn_enlace pro_quitar" onClick={() => setPorQuitar(c)} disabled={ocupado} aria-label={`Quitar ${c.codigoBarras}`}>
                      Quitar
                    </button>
                  </>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}

      {editable && (
        <form className="pro_codigoNuevo" onSubmit={agregar} noValidate>
          <div className="pro_codigoCampos">
            <label className="inp_campo">
              <span>Agregar código</span>
              <input
                name="codigoBarras"
                value={nuevo.codigoBarras}
                onChange={(e) => {
                  setNuevo((n) => ({ ...n, codigoBarras: e.target.value }));
                  setErrores(({ codigoBarras: _q, ...r }) => r);
                }}
                className="pro_mono"
                maxLength={50}
                autoComplete="off"
                placeholder="Escanéalo o escríbelo"
                disabled={ocupado}
                {...marca('codigoBarras')}
              />
            </label>
            <label className="inp_campo pro_campoFactor">
              <span>Factor</span>
              <input
                name="factor"
                value={nuevo.factor}
                onChange={(e) => {
                  setNuevo((n) => ({ ...n, factor: e.target.value }));
                  setErrores(({ factor: _q, ...r }) => r);
                }}
                inputMode="decimal"
                maxLength={9}
                placeholder="1"
                disabled={ocupado}
                {...marca('factor')}
              />
            </label>
            <button type="submit" className="btn_secundario pro_codigoBoton" disabled={ocupado}>
              Agregar
            </button>
          </div>
          {error('codigoBarras') || (aviso && <span className="inp_ayuda pro_avisoCampo">{aviso}</span>)}
          {error('factor')}
          {codigos.length > 0 && (
            <label className="pro_casilla">
              <input type="checkbox" checked={nuevo.esPrincipal} onChange={(e) => setNuevo((n) => ({ ...n, esPrincipal: e.target.checked }))} disabled={ocupado} />
              <span>Que sea el código principal</span>
            </label>
          )}
        </form>
      )}

      <DialogoConfirmar
        abierto={porQuitar !== null}
        titulo={`¿Quitar el código ${porQuitar?.codigoBarras ?? ''}?`}
        textoConfirmar="Quitar código"
        peligroso
        ocupado={ocupado}
        alConfirmar={quitar}
        alCancelar={() => setPorQuitar(null)}
      >
        <p>Al escanearlo ya no se encontrará este producto.</p>
        {porQuitar?.esPrincipal && codigos.length > 1 && <p>Es el principal: el siguiente código pasará a ser el principal.</p>}
      </DialogoConfirmar>
    </section>
  );
}

const digitoAviso = (codigo) => (avisoCodigoBarras(codigo) ? ' · Dígito verificador dudoso' : '');
