import { DIAS, diaLargo } from '../utl_proveedores.js';

// Campos de un proveedor, compartidos por «Agregar proveedor» (frm_proveedoresAgregar) y su
// pestaña (frm_proveedoresEditar). Cada campo lleva name para enfocar el primero con error.
//   idBase   → prefijo de ids (useId del formulario)
//   datos    → valores en pantalla (utl_proveedores.datosDe);  errores → { campo: mensaje }
//   alCambiar(campo, valor);  alSalir(campo) → valida al salir del campo
//   soloLectura → campos deshabilitados
//   compacto → para la ventana de alta: sin días de visita ni nota
export default function ProveedorCampos({ idBase, datos, errores, alCambiar, alSalir, soloLectura, compacto }) {
  const marca = (campo) => (errores[campo] ? { 'aria-invalid': 'true', 'aria-describedby': `${idBase}-${campo}-error` } : {});
  const mensaje = (campo, ayuda) =>
    errores[campo] ? (
      <span id={`${idBase}-${campo}-error`} className="inp_errorCampo">
        {errores[campo]}
      </span>
    ) : ayuda && !soloLectura ? (
      <span className="inp_ayuda">{ayuda}</span>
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
  const opcional = !soloLectura && <span className="pro_opcional">(opcional)</span>;

  function alternarDia(dia, marcado) {
    const dias = marcado ? [...datos.diasVisita, dia] : datos.diasVisita.filter((d) => d !== dia);
    alCambiar('diasVisita', DIAS.filter((d) => dias.includes(d)));
  }

  return (
    <>
      <fieldset className="pro_seccion">
        <legend>Identificación</legend>
        <label className="inp_campo">
          <span>Nombre {obligatorio}</span>
          <input {...props('nombre')} maxLength={150} placeholder="Distribuidora La Económica" />
          {mensaje('nombre', 'Como lo conocen en la tienda.')}
        </label>
        <div className="pro_fila">
          <label className="inp_campo">
            <span>Razón social {opcional}</span>
            <input {...props('razonSocial')} maxLength={150} placeholder="Distribuidora La Económica S. de R.L." />
            {mensaje('razonSocial', 'Nombre legal, como sale en sus facturas.')}
          </label>
          <label className="inp_campo">
            <span>RTN {opcional}</span>
            <input {...props('rtn')} maxLength={20} inputMode="numeric" placeholder="0801-1990-123456" className="pro_mono" />
            {mensaje('rtn', '14 dígitos; los guiones son opcionales.')}
          </label>
        </div>
      </fieldset>

      <fieldset className="pro_seccion">
        <legend>Comunicación</legend>
        <div className="pro_fila">
          <label className="inp_campo">
            <span>Teléfono {opcional}</span>
            <input {...props('telefono')} type="tel" maxLength={30} placeholder="2222-2222" />
            {mensaje('telefono')}
          </label>
          <label className="inp_campo">
            <span>Correo {opcional}</span>
            <input {...props('correo')} type="email" maxLength={120} placeholder="ventas@proveedor.com" />
            {mensaje('correo')}
          </label>
        </div>
        <label className="inp_campo">
          <span>Dirección {opcional}</span>
          <textarea {...props('direccion')} rows={2} maxLength={300} placeholder="Colonia, calle, ciudad" />
          {mensaje('direccion')}
        </label>
      </fieldset>

      <fieldset className="pro_seccion">
        <legend>Compras</legend>
        <label className="inp_campo pro_campoCorto">
          <span>Días de crédito {opcional}</span>
          <input {...props('diasCredito')} inputMode="numeric" maxLength={3} placeholder="0" />
          {mensaje('diasCredito', 'Plazo para pagarle cada compra. Vacío o 0 = de contado.')}
        </label>
        {!compacto && (
          <>
            <div className="inp_campo" role="group" aria-labelledby={`${idBase}-dias`} {...marca('diasVisita')}>
              <span id={`${idBase}-dias`}>Días de visita {opcional}</span>
              <div className="prv_dias">
                {DIAS.map((d) => (
                  <label key={d} className="prv_dia" title={diaLargo(d)}>
                    <input
                      type="checkbox"
                      name={d === DIAS[0] ? 'diasVisita' : undefined}
                      checked={datos.diasVisita.includes(d)}
                      onChange={(e) => alternarDia(d, e.target.checked)}
                      disabled={soloLectura}
                    />
                    <span aria-hidden="true">{d}</span>
                    <span className="gen_soloLectores">{diaLargo(d)}</span>
                  </label>
                ))}
              </div>
              {mensaje('diasVisita', 'Cuándo pasa el vendedor a tomar el pedido.')}
            </div>
            <label className="inp_campo">
              <span>Nota {opcional}</span>
              <textarea {...props('observacion')} rows={3} maxLength={1000} placeholder="Condiciones, pedido mínimo, horario de entrega…" />
              {mensaje('observacion')}
            </label>
          </>
        )}
      </fieldset>
    </>
  );
}
