import { opcionesCategorias, opcionesSimples } from '../utl_productos.js';

// Campos generales de un producto, compartidos por «Agregar producto» (frm_productosAgregar) y su
// edición (frm_productosEditar). Cada campo lleva name para enfocar el primero con error.
//   idBase     → prefijo de ids (useId del formulario)
//   datos      → valores en pantalla;  errores → { campo: mensaje }
//   listas     → { categorias, marcas, unidades, impuestos } (frm_productosAuxiliares)
//   alCambiar(campo, valor);  alSalir(campo) → valida al salir del campo
//   soloLectura → campos deshabilitados
//   compacto   → para la ventana de alta: sin descripción, control de existencias ni mínimo
//   bloqueos   → { campo: motivo } de los campos que no se pueden cambiar (se muestran deshabilitados)
//   extra      → campos adicionales entre la clasificación y el inventario (código de barras y precio)
export default function ProductoCampos({ idBase, datos, errores, listas, alCambiar, alSalir, soloLectura, compacto, bloqueos = {}, extra }) {
  const marca = (campo) =>
    errores[campo] ? { 'aria-invalid': 'true', 'aria-describedby': `${idBase}-${campo}-error` } : {};
  const mensaje = (campo) =>
    errores[campo] ? (
      <span id={`${idBase}-${campo}-error`} className="inp_errorCampo">
        {errores[campo]}
      </span>
    ) : bloqueos[campo] && !soloLectura ? (
      <span className="inp_ayuda">{bloqueos[campo]}</span>
    ) : null;
  const props = (campo) => ({
    name: campo,
    value: datos[campo],
    disabled: soloLectura || Boolean(bloqueos[campo]),
    onChange: (e) => alCambiar(campo, e.target.value),
    onBlur: () => alSalir?.(campo),
    autoComplete: 'off',
    ...marca(campo),
  });
  const casilla = (campo) => ({
    name: campo,
    checked: datos[campo],
    disabled: soloLectura || Boolean(bloqueos[campo]),
    onChange: (e) => alCambiar(campo, e.target.checked),
    ...marca(campo),
  });
  const obligatorio = !soloLectura && <span className="inp_requerido">*</span>;
  const opcional = !soloLectura && <span className="pro_opcional">(opcional)</span>;
  const inactiva = (o) => (o.activo ? o.texto : `${o.texto} (inactiva)`);

  const categorias = opcionesCategorias(listas.categorias, datos.idCategoria);
  const marcas = opcionesSimples(listas.marcas, datos.idMarca);
  const unidades = opcionesSimples(listas.unidades, datos.idUnidad, (u) => `${u.nombre} (${u.codigo})`);
  const impuestos = opcionesSimples(listas.impuestos, datos.idImpuesto, (i) => `${i.nombre}`);
  const unidad = listas.unidades.find((u) => String(u.id) === String(datos.idUnidad));

  return (
    <>
      <fieldset className="pro_seccion">
        <legend>Identificación</legend>
        <label className="inp_campo">
          <span>Nombre {obligatorio}</span>
          <input {...props('nombre')} maxLength={150} placeholder="Leche entera" />
          {mensaje('nombre')}
        </label>
        <div className="pro_fila">
          <label className="inp_campo">
            <span>Presentación {opcional}</span>
            <input {...props('presentacion')} maxLength={60} placeholder="1 L, 400 g, 30 unidades" />
            {mensaje('presentacion')}
          </label>
          <label className="inp_campo">
            <span>Marca {opcional}</span>
            <select {...props('idMarca')}>
              <option value="">Sin marca</option>
              {marcas.map((o) => (
                <option key={o.id} value={o.id}>
                  {inactiva(o)}
                </option>
              ))}
            </select>
            {mensaje('idMarca')}
          </label>
        </div>
      </fieldset>

      <fieldset className="pro_seccion">
        <legend>Clasificación</legend>
        <label className="inp_campo">
          <span>Categoría {obligatorio}</span>
          <select {...props('idCategoria')}>
            <option value="">Elige una categoría</option>
            {categorias.map((o) => (
              <option key={o.id} value={o.id}>
                {inactiva(o)}
              </option>
            ))}
          </select>
          {mensaje('idCategoria')}
        </label>
        <div className="pro_fila">
          <label className="inp_campo">
            <span>Unidad de medida {obligatorio}</span>
            <select {...props('idUnidad')}>
              <option value="">Elige una unidad</option>
              {unidades.map((o) => (
                <option key={o.id} value={o.id}>
                  {inactiva(o)}
                </option>
              ))}
            </select>
            {mensaje('idUnidad') ??
              (unidad && !soloLectura && (
                <span className="inp_ayuda">
                  {unidad.permiteDecimales ? 'Se vende por peso o medida: admite decimales (1.5).' : 'Se vende por unidades enteras.'}
                </span>
              ))}
          </label>
          <label className="inp_campo">
            <span>Impuesto (ISV) {obligatorio}</span>
            <select {...props('idImpuesto')}>
              <option value="">Elige el impuesto</option>
              {impuestos.map((o) => (
                <option key={o.id} value={o.id}>
                  {inactiva(o)}
                </option>
              ))}
            </select>
            {mensaje('idImpuesto')}
          </label>
        </div>
      </fieldset>

      {extra}

      <fieldset className="pro_seccion">
        <legend>Inventario</legend>
        {!compacto && (
          <label className="pro_casilla">
            <input type="checkbox" {...casilla('controlaExistencia')} />
            <span>
              Controlar existencias
              <span className="inp_ayuda pro_casillaAyuda">
                {bloqueos.controlaExistencia && !soloLectura
                  ? bloqueos.controlaExistencia
                  : 'Desmárcalo solo para lo que no se almacena (recargas, servicios).'}
              </span>
            </span>
          </label>
        )}
        {!compacto && errores.controlaExistencia && mensaje('controlaExistencia')}
        <label className="pro_casilla">
          <input type="checkbox" {...casilla('controlaCaducidad')} disabled={soloLectura || Boolean(bloqueos.controlaCaducidad) || !datos.controlaExistencia} />
          <span>
            Controlar caducidad (por lotes)
            <span className="inp_ayuda pro_casillaAyuda">
              {bloqueos.controlaCaducidad && !soloLectura
                ? bloqueos.controlaCaducidad
                : 'Para lo que vence: lácteos, embutidos, pan. Al comprar se anota la fecha de vencimiento y se vende primero lo que vence antes.'}
            </span>
          </span>
        </label>
        {errores.controlaCaducidad && mensaje('controlaCaducidad')}
        {(datos.controlaCaducidad || !compacto) && (
          <div className="pro_fila">
            {datos.controlaCaducidad && datos.controlaExistencia && (
              <label className="inp_campo">
                <span>Días de aviso antes de vencer {opcional}</span>
                <input {...props('diasAlertaCaducidad')} inputMode="numeric" maxLength={3} placeholder="Valor general" />
                {mensaje('diasAlertaCaducidad')}
              </label>
            )}
            {!compacto && datos.controlaExistencia && (
              <label className="inp_campo">
                <span>Existencia mínima sugerida {opcional}</span>
                <input {...props('stockMinimoBase')} inputMode="decimal" maxLength={14} placeholder="0" />
                {mensaje('stockMinimoBase') ?? (!soloLectura && <span className="inp_ayuda">Se usa al empezar a manejarlo en una sucursal.</span>)}
              </label>
            )}
          </div>
        )}
      </fieldset>

      {!compacto && (
        <label className="inp_campo">
          <span>Descripción {opcional}</span>
          <textarea {...props('descripcion')} rows={2} maxLength={1000} placeholder="Notas internas sobre el producto" />
          {mensaje('descripcion')}
        </label>
      )}
    </>
  );
}
