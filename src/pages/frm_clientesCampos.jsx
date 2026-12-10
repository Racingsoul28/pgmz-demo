import { formatoDinero } from '../utl_formato.js';
import { DIAS_CREDITO_SUGERIDOS } from '../utl_clientes.js';

// Campos de un cliente, compartidos por «Agregar cliente» (frm_clientesAgregar) y su pestaña
// (frm_clientesEditar). Cada campo lleva name para enfocar el primero con error.
//   idBase   → prefijo de ids (useId del formulario)
//   datos    → valores en pantalla (utl_clientes.datosDe);  errores → { campo: mensaje }
//   alCambiar(campo, valor);  alSalir(campo) → valida al salir del campo
//   soloLectura → campos deshabilitados
//   saldo    → lo que debe hoy (para avisar si se quita el crédito o se baja el límite)
export default function ClienteCampos({ idBase, datos, errores, alCambiar, alSalir, soloLectura, saldo = 0 }) {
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
  const casilla = (campo) => ({
    name: campo,
    type: 'checkbox',
    checked: datos[campo],
    disabled: soloLectura,
    ...marca(campo),
  });
  const obligatorio = !soloLectura && <span className="inp_requerido">*</span>;
  const opcional = !soloLectura && <span className="pro_opcional">(opcional)</span>;

  const limite = Number(String(datos.limiteCredito).replace(',', '.'));
  const avisoCredito =
    saldo > 0 && !datos.permiteCredito
      ? `Debe ${formatoDinero(saldo)}: sin crédito ya no se le podrá fiar, pero lo que debe se mantiene.`
      : saldo > 0 && datos.permiteCredito && limite > 0 && limite < saldo
        ? `Debe ${formatoDinero(saldo)}, más que el límite: no se le podrá fiar hasta que abone.`
        : '';

  return (
    <>
      <fieldset className="pro_seccion">
        <legend>Identificación</legend>
        <label className="inp_campo">
          <span>Nombre {obligatorio}</span>
          <input {...props('nombre')} maxLength={150} placeholder="María López" />
          {mensaje('nombre', 'Como sale en la factura. Puede ser una persona o un negocio.')}
        </label>
        <div className="pro_fila">
          <label className="inp_campo">
            <span>RTN {opcional}</span>
            <input {...props('rtn')} maxLength={20} inputMode="numeric" placeholder="0801-1990-123456" className="pro_mono" />
            {mensaje('rtn', 'Para facturas con RTN. 14 dígitos.')}
          </label>
          <label className="inp_campo">
            <span>Identidad {opcional}</span>
            <input {...props('identidad')} maxLength={20} inputMode="numeric" placeholder="0801-1990-12345" className="pro_mono" />
            {mensaje('identidad', 'Número de DNI. 13 dígitos.')}
          </label>
        </div>
        <label className="pro_casilla">
          <input {...casilla('esExonerado')} onChange={(e) => alCambiar('esExonerado', e.target.checked)} />
          <span>
            Exonerado del ISV
            <span className="inp_ayuda pro_casillaAyuda">Se le factura sin impuesto. Requiere RTN.</span>
          </span>
        </label>
        {errores.esExonerado && mensaje('esExonerado')}
      </fieldset>

      <fieldset className="pro_seccion">
        <legend>Comunicación</legend>
        <div className="pro_fila">
          <label className="inp_campo">
            <span>Teléfono {opcional}</span>
            <input {...props('telefono')} type="tel" maxLength={30} placeholder="9999-9999" />
            {mensaje('telefono')}
          </label>
          <label className="inp_campo">
            <span>Correo {opcional}</span>
            <input {...props('correo')} type="email" maxLength={120} placeholder="maria@correo.com" />
            {mensaje('correo')}
          </label>
        </div>
        <label className="inp_campo">
          <span>Dirección {opcional}</span>
          <textarea {...props('direccion')} rows={2} maxLength={300} placeholder="Colonia, calle, referencia" />
          {mensaje('direccion')}
        </label>
      </fieldset>

      <fieldset className="pro_seccion">
        <legend>Crédito</legend>
        <label className="pro_casilla">
          <input
            {...casilla('permiteCredito')}
            onChange={(e) => {
              alCambiar('permiteCredito', e.target.checked);
              if (e.target.checked && !String(datos.diasCredito).trim()) alCambiar('diasCredito', DIAS_CREDITO_SUGERIDOS);
            }}
          />
          <span>
            Se le puede vender al crédito («fiado»)
            <span className="inp_ayuda pro_casillaAyuda">Ventas no permitirá fiarle más del límite.</span>
          </span>
        </label>
        {datos.permiteCredito && (
          <div className="pro_fila">
            <label className="inp_campo">
              <span>Límite de crédito {obligatorio}</span>
              <input
                {...props('limiteCredito')}
                onChange={(e) => alCambiar('limiteCredito', e.target.value.replace(',', '.'))}
                inputMode="decimal"
                maxLength={11}
                placeholder="0.00"
              />
              {mensaje('limiteCredito', 'Lo máximo que puede deber, en lempiras.')}
            </label>
            <label className="inp_campo">
              <span>Plazo en días {obligatorio}</span>
              <input {...props('diasCredito')} inputMode="numeric" maxLength={3} placeholder={DIAS_CREDITO_SUGERIDOS} />
              {mensaje('diasCredito', 'Para pagar cada venta al crédito.')}
            </label>
          </div>
        )}
        {avisoCredito && <p className="inp_ayuda pro_avisoCampo">{avisoCredito}</p>}
      </fieldset>

      <fieldset className="pro_seccion">
        <legend>Otros</legend>
        <label className="inp_campo">
          <span>Nota {opcional}</span>
          <textarea {...props('observacion')} rows={2} maxLength={1000} placeholder="Referencias, preferencias, horario…" />
          {mensaje('observacion')}
        </label>
      </fieldset>
    </>
  );
}
