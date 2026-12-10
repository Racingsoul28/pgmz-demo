// Validación de los datos de productos, códigos de barras y precios.
// La pantalla valida lo mismo (frontend/src/utl_productos.js); aquí es la revisión definitiva.

export const MAX_PRECIO = 9_999_999.99;
export const MAX_CANTIDAD = 999_999_999.999;
export const PATRON_CODIGO_BARRAS = /^[0-9A-Za-z.\-]{3,50}$/;

const texto = (v) => (typeof v === 'string' ? v.trim().replace(/\s+/g, ' ') : '');
const textoLargo = (v) => (typeof v === 'string' ? v.trim() : '');

// Número desde la petición: acepta número o texto ("12.50"). Devuelve NaN si no es válido.
export function leerNumero(v) {
  if (typeof v === 'number') return v;
  if (typeof v === 'string' && /^\s*-?\d+(\.\d+)?\s*$/.test(v)) return Number(v);
  return Number.NaN;
}

const decimales = (n) => (String(n).split('.')[1] ?? '').length;

function leerId(v) {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isInteger(n) && n > 0 ? n : Number.NaN;
}

// Datos generales de un producto. Devuelve { v, campos } (campos = errores por campo).
export function validarProducto(cuerpo, { creando }) {
  const v = {
    nombre: texto(cuerpo.nombre),
    descripcion: textoLargo(cuerpo.descripcion),
    presentacion: texto(cuerpo.presentacion),
    idCategoria: leerId(cuerpo.idCategoria),
    idMarca: leerId(cuerpo.idMarca),
    idUnidad: leerId(cuerpo.idUnidad),
    idImpuesto: leerId(cuerpo.idImpuesto),
    controlaExistencia: cuerpo.controlaExistencia ?? true,
    controlaCaducidad: cuerpo.controlaCaducidad ?? false,
    diasAlertaCaducidad: cuerpo.diasAlertaCaducidad === '' || cuerpo.diasAlertaCaducidad == null ? null : leerNumero(cuerpo.diasAlertaCaducidad),
    stockMinimoBase: cuerpo.stockMinimoBase === '' || cuerpo.stockMinimoBase == null ? 0 : leerNumero(cuerpo.stockMinimoBase),
    activo: creando ? true : cuerpo.activo,
  };
  const campos = {};
  if (!v.nombre) campos.nombre = 'Indica el nombre del producto.';
  else if (v.nombre.length > 150) campos.nombre = 'El nombre no puede pasar de 150 caracteres.';
  if (v.presentacion.length > 60) campos.presentacion = 'La presentación no puede pasar de 60 caracteres.';
  if (v.descripcion.length > 1000) campos.descripcion = 'La descripción no puede pasar de 1000 caracteres.';
  if (!v.idCategoria) campos.idCategoria = 'Elige la categoría.';
  else if (Number.isNaN(v.idCategoria)) campos.idCategoria = 'Elige una categoría de la lista.';
  if (Number.isNaN(v.idMarca)) campos.idMarca = 'Elige una marca de la lista.';
  if (!v.idUnidad) campos.idUnidad = 'Elige la unidad de medida.';
  else if (Number.isNaN(v.idUnidad)) campos.idUnidad = 'Elige una unidad de la lista.';
  if (!v.idImpuesto) campos.idImpuesto = 'Elige el impuesto.';
  else if (Number.isNaN(v.idImpuesto)) campos.idImpuesto = 'Elige un impuesto de la lista.';
  if (typeof v.controlaExistencia !== 'boolean') campos.controlaExistencia = 'Indica si se controlan sus existencias.';
  if (typeof v.controlaCaducidad !== 'boolean') campos.controlaCaducidad = 'Indica si se controla su caducidad.';
  else if (v.controlaCaducidad && v.controlaExistencia === false) {
    campos.controlaCaducidad = 'Para controlar la caducidad también hay que controlar las existencias.';
  }
  if (!v.controlaCaducidad) v.diasAlertaCaducidad = null;
  else if (v.diasAlertaCaducidad !== null && (!Number.isInteger(v.diasAlertaCaducidad) || v.diasAlertaCaducidad < 0 || v.diasAlertaCaducidad > 365)) {
    campos.diasAlertaCaducidad = 'Un número entero de días, de 0 a 365 (vacío = el valor general).';
  }
  if (!Number.isFinite(v.stockMinimoBase) || v.stockMinimoBase < 0 || v.stockMinimoBase > MAX_CANTIDAD || decimales(v.stockMinimoBase) > 3) {
    campos.stockMinimoBase = 'Una cantidad de 0 en adelante, con hasta 3 decimales.';
  }
  if (!v.controlaExistencia) v.stockMinimoBase = 0;
  if (typeof v.activo !== 'boolean') campos.activo = 'Indica si el producto queda activo o inactivo.';
  return { v, campos };
}

// Precio de venta: número > 0, máximo 2 decimales. Devuelve { precio } o { error }.
export function validarPrecio(valor) {
  const precio = leerNumero(valor);
  if (valor === '' || valor == null) return { error: 'Indica el precio de venta.' };
  if (!Number.isFinite(precio) || precio <= 0) return { error: 'El precio debe ser mayor que cero.' };
  if (decimales(precio) > 2) return { error: 'El precio lleva como máximo 2 decimales (centavos).' };
  if (precio > MAX_PRECIO) return { error: 'El precio es demasiado alto.' };
  return { precio };
}

// Código de barras. Devuelve { codigoBarras } o { error }.
export function validarCodigoBarras(valor) {
  const codigoBarras = typeof valor === 'string' ? valor.trim() : '';
  if (!codigoBarras) return { error: 'Escribe o escanea el código de barras.' };
  if (!PATRON_CODIGO_BARRAS.test(codigoBarras)) {
    return { error: 'De 3 a 50 caracteres: números, letras sin tilde, punto o guion (sin espacios).' };
  }
  return { codigoBarras };
}

// Factor de un código de barras (cuántas unidades representa). Devuelve { factor } o { error }.
export function validarFactor(valor, permiteDecimales) {
  const factor = valor === '' || valor == null ? 1 : leerNumero(valor);
  if (!Number.isFinite(factor) || factor <= 0 || factor > 99_999) return { error: 'Una cantidad mayor que cero (ej. 12 para una caja de 12).' };
  if (decimales(factor) > 3) return { error: 'Como máximo 3 decimales.' };
  if (!permiteDecimales && !Number.isInteger(factor)) return { error: 'La unidad del producto no permite decimales: usa un número entero.' };
  return { factor };
}
