// Validación y utilidades de las pantallas de productos.
// El servidor vuelve a validar todo (backend/src/modules/productos/val_productos.js y ctl_productos.js).
import { config } from './cfg_general.js';
import { arbolCategorias } from './utl_productosAuxiliares.js';

const PATRON_CODIGO_BARRAS = /^[0-9A-Za-z.\-]{3,50}$/;
const PATRON_NUMERO = /^\d+(\.\d+)?$/;
const MAX_PRECIO = 9_999_999.99;
const MAX_CANTIDAD = 999_999_999.999;

// Orden de los campos en pantalla: el foco va al primero que tenga error.
export const CAMPOS_PRODUCTO = [
  'nombre',
  'presentacion',
  'idMarca',
  'idCategoria',
  'idUnidad',
  'idImpuesto',
  'codigoBarras',
  'precio',
  'descripcion',
  'controlaExistencia',
  'controlaCaducidad',
  'diasAlertaCaducidad',
  'stockMinimoBase',
  'activo',
];

// Datos generales (los de edición). Los selects usan '' para «sin elegir».
export const PRODUCTO_VACIO = {
  nombre: '',
  presentacion: '',
  descripcion: '',
  idCategoria: '',
  idMarca: '',
  idUnidad: '',
  idImpuesto: '',
  controlaExistencia: true,
  controlaCaducidad: false,
  diasAlertaCaducidad: '',
  stockMinimoBase: '',
  activo: true,
};

const limpio = (v) => String(v ?? '').trim().replace(/\s+/g, ' ');
const decimales = (texto) => (String(texto).split('.')[1] ?? '').length;
const id = (v) => (v === '' || v == null ? null : Number(v));
const numeroOVacio = (v) => (v === '' || v == null ? '' : String(v));

// Datos editables de un producto tal como los manda el servidor.
export function datosDe(p) {
  return {
    nombre: p.nombre,
    presentacion: p.presentacion,
    descripcion: p.descripcion,
    idCategoria: numeroOVacio(p.idCategoria),
    idMarca: numeroOVacio(p.idMarca),
    idUnidad: numeroOVacio(p.idUnidad),
    idImpuesto: numeroOVacio(p.idImpuesto),
    controlaExistencia: p.controlaExistencia,
    controlaCaducidad: p.controlaCaducidad,
    diasAlertaCaducidad: numeroOVacio(p.diasAlertaCaducidad),
    stockMinimoBase: p.stockMinimoBase ? String(p.stockMinimoBase) : '',
    activo: p.activo,
  };
}

// Datos para enviar al servidor (números como números, textos recortados).
export function aEnviar(d) {
  return {
    nombre: limpio(d.nombre),
    presentacion: limpio(d.presentacion),
    descripcion: String(d.descripcion ?? '').trim(),
    idCategoria: id(d.idCategoria),
    idMarca: id(d.idMarca),
    idUnidad: id(d.idUnidad),
    idImpuesto: id(d.idImpuesto),
    controlaExistencia: d.controlaExistencia,
    controlaCaducidad: d.controlaExistencia && d.controlaCaducidad,
    diasAlertaCaducidad: d.controlaExistencia && d.controlaCaducidad && limpio(d.diasAlertaCaducidad) !== '' ? Number(d.diasAlertaCaducidad) : null,
    stockMinimoBase: d.controlaExistencia && limpio(d.stockMinimoBase) !== '' ? Number(d.stockMinimoBase) : 0,
    activo: d.activo,
  };
}

// Dígito verificador de un código EAN-8, UPC-A (12), EAN-13 o GTIN-14.
//   true/false si el código es de ese tipo; null si no aplica (otros formatos).
export function digitoVerificadorValido(codigo) {
  const c = String(codigo ?? '').trim();
  if (!/^\d+$/.test(c) || ![8, 12, 13, 14].includes(c.length)) return null;
  const digitos = [...c].map(Number);
  const control = digitos.pop();
  const suma = digitos.reverse().reduce((s, d, i) => s + d * (i % 2 === 0 ? 3 : 1), 0);
  return (10 - (suma % 10)) % 10 === control;
}

// Aviso (no bloquea) cuando un código parece EAN/UPC pero su último dígito no cuadra.
export const avisoCodigoBarras = (codigo) =>
  digitoVerificadorValido(codigo) === false ? 'El dígito verificador no cuadra: revisa que esté bien escrito (se puede guardar igual).' : '';

// Mensaje de error de un campo, o '' si está bien.
//   contexto: { unidades } para saber si la unidad elegida permite decimales
export function validarCampoProducto(campo, d, { unidades = [] } = {}) {
  const v = limpio(d[campo]);
  const unidad = unidades.find((u) => String(u.id) === String(d.idUnidad));
  switch (campo) {
    case 'nombre':
      if (!v) return 'Indica el nombre del producto.';
      return v.length > 150 ? 'El nombre no puede pasar de 150 caracteres.' : '';
    case 'presentacion':
      return v.length > 60 ? 'La presentación no puede pasar de 60 caracteres.' : '';
    case 'descripcion':
      return String(d.descripcion ?? '').trim().length > 1000 ? 'La descripción no puede pasar de 1000 caracteres.' : '';
    case 'idCategoria':
      return v ? '' : 'Elige la categoría.';
    case 'idUnidad':
      return v ? '' : 'Elige la unidad de medida.';
    case 'idImpuesto':
      return v ? '' : 'Elige el impuesto.';
    case 'codigoBarras':
      if (!v) return '';
      return PATRON_CODIGO_BARRAS.test(v) ? '' : 'De 3 a 50 caracteres: números, letras sin tilde, punto o guion (sin espacios).';
    case 'precio': {
      if (!v) return 'Indica el precio de venta.';
      if (!PATRON_NUMERO.test(v) || Number(v) <= 0) return 'El precio debe ser un número mayor que cero (ej. 32.50).';
      if (decimales(v) > 2) return 'El precio lleva como máximo 2 decimales (centavos).';
      return Number(v) > MAX_PRECIO ? 'El precio es demasiado alto.' : '';
    }
    case 'diasAlertaCaducidad':
      if (!d.controlaCaducidad || !v) return '';
      return /^\d{1,3}$/.test(v) && Number(v) <= 365 ? '' : 'Un número entero de días, de 0 a 365 (vacío = el valor general).';
    case 'stockMinimoBase':
      if (!d.controlaExistencia || !v) return '';
      if (!PATRON_NUMERO.test(v) || decimales(v) > 3 || Number(v) > MAX_CANTIDAD) return 'Una cantidad de 0 en adelante, con hasta 3 decimales.';
      return unidad && !unidad.permiteDecimales && !Number.isInteger(Number(v))
        ? `La unidad «${unidad.nombre}» no permite decimales: usa un número entero.`
        : '';
    default:
      return '';
  }
}

// { campo: mensaje } con los campos que fallan. campos = los que se revisan.
export function validarProducto(d, contexto, campos = CAMPOS_PRODUCTO) {
  const errores = {};
  for (const c of campos) {
    const problema = validarCampoProducto(c, d, contexto);
    if (problema) errores[c] = problema;
  }
  return errores;
}

// Factor de un código de barras: '' si está bien.
export function validarFactor(valor, permiteDecimales) {
  const v = limpio(valor);
  if (!v) return '';
  if (!PATRON_NUMERO.test(v) || Number(v) <= 0 || Number(v) > 99_999) return 'Una cantidad mayor que cero (ej. 12 para una caja de 12).';
  if (decimales(v) > 3) return 'Como máximo 3 decimales.';
  return !permiteDecimales && !Number.isInteger(Number(v)) ? 'La unidad del producto no permite decimales: usa un número entero.' : '';
}

// Opciones de los selects: solo las activas, más la que ya tenga el producto (aunque esté inactiva).
//   [{ id, texto, activo }]
export function opcionesCategorias(categorias, idActual) {
  return arbolCategorias(categorias)
    .filter((c) => c.activo || String(c.id) === String(idActual))
    .map((c) => ({ id: c.id, texto: c.padre ? `${c.padre.nombre} › ${c.nombre}` : c.nombre, activo: c.activo }));
}

export function opcionesSimples(lista, idActual, texto = (x) => x.nombre) {
  return lista.filter((x) => x.activo || String(x.id) === String(idActual)).map((x) => ({ id: x.id, texto: texto(x), activo: x.activo }));
}

const formatoCantidad = new Intl.NumberFormat(config.locale, { maximumFractionDigits: 3 });
// "12", "1.5"; con unidad: "1.5 LB"
export const textoCantidad = (n, unidad) => `${formatoCantidad.format(n ?? 0)}${unidad ? ` ${unidad}` : ''}`;

// "Leche entera 1 L"
export const nombreCompleto = (p) => [p.nombre, p.presentacion].filter(Boolean).join(' ');

// Margen sobre el precio sin ISV, en %: (precio sin ISV − costo) / precio sin ISV. null si no hay costo.
export function margen(precio, costo, porcentajeImpuesto) {
  if (!precio || !costo || costo <= 0) return null;
  const neto = precio / (1 + (porcentajeImpuesto ?? 0) / 100);
  return ((neto - costo) / neto) * 100;
}

const formatoPorcentaje = new Intl.NumberFormat(config.locale, { maximumFractionDigits: 1 });
export const textoMargen = (m) => (m === null ? '' : `${formatoPorcentaje.format(m)} %`);

// Precio escrito en pantalla: '' si está bien, o el problema.
export const validarPrecio = (texto) => validarCampoProducto('precio', { precio: texto });
