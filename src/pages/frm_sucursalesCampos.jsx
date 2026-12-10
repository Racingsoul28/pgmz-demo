import { ejemploFactura } from '../utl_sucursales.js';

// Campos de una sucursal, compartidos por «Agregar sucursal» (frm_sucursalesAgregar) y su edición
// (frm_sucursalesEditar). Cada campo lleva name para que el formulario pueda enfocar el primero con error.
//   idBase        → prefijo de ids (useId del formulario)
//   datos         → valores en pantalla;  errores → { campo: mensaje }
//   departamentos → opciones del campo Departamento (las manda el servidor)
//   alCambiar(campo, valor);  alSalir(campo) → valida al salir del campo
//   soloLectura   → muestra los campos deshabilitados
//   avisoEstablecimiento → texto extra bajo el código de establecimiento (p. ej. si cambió)
export default function SucursalCampos({ idBase, datos, errores, departamentos, alCambiar, alSalir, soloLectura, avisoEstablecimiento }) {
  const marca = (campo) =>
    errores[campo] ? { 'aria-invalid': 'true', 'aria-describedby': `${idBase}-${campo}-error` } : {};
  const mensaje = (campo) =>
    errores[campo] ? (
      <span id={`${idBase}-${campo}-error`} className="inp_errorCampo">
        {errores[campo]}
      </span>
    ) : null;
  const props = (campo) => ({
    name: campo,
    value: datos[campo],
    disabled: soloLectura,
    onChange: (e) => alCambiar(campo, e.target.value),
    onBlur: () => alSalir?.(campo),
    autoComplete: 'off',
    ...marca(campo),
  });
  const obligatorio = !soloLectura && <span className="inp_requerido">*</span>;
  const opcional = !soloLectura && <span className="suc_opcional">(opcional)</span>;
  // Si el valor guardado ya no está en la lista, se muestra igual para no perderlo.
  const conocido = !datos.departamento || departamentos.includes(datos.departamento);

  return (
    <>
      <fieldset className="suc_seccion">
        <legend>Identificación</legend>
        <div className="suc_fila suc_filaCodigo">
          <label className="inp_campo">
            <span>Código {obligatorio}</span>
            <input {...props('codigo')} onChange={(e) => alCambiar('codigo', e.target.value.toUpperCase())} maxLength={10} placeholder="SUC02" />
            {mensaje('codigo')}
          </label>
          <label className="inp_campo">
            <span>Nombre {obligatorio}</span>
            <input {...props('nombre')} maxLength={120} placeholder="Sucursal centro" />
            {mensaje('nombre')}
          </label>
        </div>
      </fieldset>

      <fieldset className="suc_seccion">
        <legend>Datos fiscales</legend>
        <label className="inp_campo suc_establecimiento">
          <span>Código de establecimiento (SAR) {obligatorio}</span>
          <input {...props('codigoEstablecimiento')} inputMode="numeric" maxLength={3} placeholder="001" />
          {mensaje('codigoEstablecimiento')}
          <span className="inp_ayuda">
            Primer bloque del número de factura:{' '}
            <code className="suc_factura">{ejemploFactura(datos.codigoEstablecimiento.trim())}</code>
          </span>
          {avisoEstablecimiento && <span className="inp_ayuda suc_avisoCampo">{avisoEstablecimiento}</span>}
        </label>
      </fieldset>

      <fieldset className="suc_seccion">
        <legend>Ubicación y contacto</legend>
        <div className="suc_fila">
          <label className="inp_campo">
            <span>Departamento {opcional}</span>
            <select {...props('departamento')}>
              <option value="">Sin indicar</option>
              {!conocido && <option value={datos.departamento}>{datos.departamento}</option>}
              {departamentos.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
            {mensaje('departamento')}
          </label>
          <label className="inp_campo">
            <span>Municipio {opcional}</span>
            <input {...props('municipio')} maxLength={60} placeholder="San Pedro Sula" />
            {mensaje('municipio')}
          </label>
        </div>
        <label className="inp_campo">
          <span>Dirección {opcional}</span>
          <textarea {...props('direccion')} rows={2} maxLength={300} placeholder="Barrio, calle, referencias" />
          {mensaje('direccion')}
        </label>
        <div className="suc_fila">
          <label className="inp_campo">
            <span>Teléfono {opcional}</span>
            <input {...props('telefono')} type="tel" maxLength={30} placeholder="2550-0000" />
            {mensaje('telefono')}
          </label>
          <label className="inp_campo">
            <span>Correo {opcional}</span>
            <input {...props('correo')} type="email" maxLength={120} placeholder="sucursal@correo.com" />
            {mensaje('correo')}
          </label>
        </div>
      </fieldset>
    </>
  );
}
