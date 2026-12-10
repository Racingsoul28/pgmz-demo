// Validación y utilidades de las pantallas de sucursales.
// El servidor vuelve a validar todo (backend/src/modules/sucursales/ctl_sucursales.js).

const PATRON_CODIGO = /^[A-Z0-9_-]{2,10}$/;
const PATRON_ESTABLECIMIENTO = /^\d{3}$/;
const PATRON_TELEFONO = /^[0-9+()\- ]+$/;
const PATRON_CORREO = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Orden de los campos en pantalla: el foco va al primero que tenga error.
export const CAMPOS_SUCURSAL = [
  'codigo',
  'nombre',
  'codigoEstablecimiento',
  'departamento',
  'municipio',
  'direccion',
  'telefono',
  'correo',
];

export const SUCURSAL_VACIA = {
  codigo: '',
  nombre: '',
  codigoEstablecimiento: '',
  departamento: '',
  municipio: '',
  direccion: '',
  telefono: '',
  correo: '',
  esPrincipal: false,
  activo: true,
};

const limpio = (v) => String(v ?? '').trim().replace(/\s+/g, ' ');
const igual = (a, b) => limpio(a).toLowerCase() === limpio(b).toLowerCase();

// Datos editables de una sucursal tal como los manda el servidor.
export const datosDe = (s) => Object.fromEntries(Object.keys(SUCURSAL_VACIA).map((k) => [k, s[k]]));

// Datos para enviar al servidor (textos recortados, código en mayúsculas).
export function aEnviar(d) {
  return {
    ...d,
    codigo: limpio(d.codigo).toUpperCase(),
    nombre: limpio(d.nombre),
    codigoEstablecimiento: limpio(d.codigoEstablecimiento),
    departamento: limpio(d.departamento),
    municipio: limpio(d.municipio),
    direccion: String(d.direccion ?? '').trim(),
    telefono: limpio(d.telefono),
    correo: limpio(d.correo).toLowerCase(),
  };
}

// Mensaje de error de un campo, o '' si está bien.
//   sucursales → lista cargada, para avisar de repetidos;  idActual → la que se edita (no cuenta como repetida)
export function validarCampoSucursal(campo, d, { sucursales = [], idActual = null } = {}) {
  const v = limpio(d[campo]);
  const otras = sucursales.filter((s) => s.id !== idActual);
  switch (campo) {
    case 'codigo': {
      const codigo = v.toUpperCase();
      if (!codigo) return 'Indica el código de la sucursal.';
      if (!PATRON_CODIGO.test(codigo)) return 'De 2 a 10 letras sin tilde, números, guion o guion bajo (ej. SUC02).';
      const otra = otras.find((s) => s.codigo.toUpperCase() === codigo);
      return otra ? `La sucursal «${otra.nombre}» ya usa el código ${codigo}.` : '';
    }
    case 'nombre':
      if (!v) return 'Indica el nombre de la sucursal.';
      if (v.length > 120) return 'El nombre no puede pasar de 120 caracteres.';
      return otras.some((s) => igual(s.nombre, v)) ? 'Ya existe una sucursal con ese nombre.' : '';
    case 'codigoEstablecimiento': {
      if (!v) return 'Indica el código de establecimiento del SAR.';
      if (!PATRON_ESTABLECIMIENTO.test(v)) return 'Son 3 dígitos, por ejemplo 001.';
      const otra = otras.find((s) => s.codigoEstablecimiento === v);
      return otra ? `La sucursal «${otra.nombre}» ya usa el establecimiento ${v}.` : '';
    }
    case 'municipio':
      return v.length > 60 ? 'El municipio no puede pasar de 60 caracteres.' : '';
    case 'direccion':
      return String(d.direccion ?? '').trim().length > 300 ? 'La dirección no puede pasar de 300 caracteres.' : '';
    case 'telefono':
      return v && (v.length > 30 || !PATRON_TELEFONO.test(v))
        ? 'Solo números, espacios, guiones, paréntesis y «+» (máx. 30).'
        : '';
    case 'correo':
      return v && (v.length > 120 || !PATRON_CORREO.test(v)) ? 'Escribe un correo válido, por ejemplo tienda@correo.com.' : '';
    default:
      return '';
  }
}

// { campo: mensaje } con los campos que fallan.
export function validarSucursal(d, contexto) {
  const errores = {};
  for (const c of CAMPOS_SUCURSAL) {
    const problema = validarCampoSucursal(c, d, contexto);
    if (problema) errores[c] = problema;
  }
  return errores;
}

// Código sugerido para una sucursal nueva: SUC02, SUC03… (el siguiente libre).
export function siguienteCodigo(sucursales) {
  const usados = new Set(sucursales.map((s) => s.codigo.toUpperCase()));
  for (let n = sucursales.length + 1; n < 1000; n++) {
    const codigo = `SUC${String(n).padStart(2, '0')}`;
    if (!usados.has(codigo)) return codigo;
  }
  return '';
}

// Establecimiento sugerido: el siguiente número de 3 dígitos libre.
export function siguienteEstablecimiento(sucursales) {
  const usados = new Set(sucursales.map((s) => s.codigoEstablecimiento));
  for (let n = 0; n < 1000; n++) {
    const codigo = String(n).padStart(3, '0');
    if (!usados.has(codigo)) return codigo;
  }
  return '';
}

// Ejemplo del número de factura con este establecimiento: 000-001-01-00000001.
export const ejemploFactura = (establecimiento, puntoEmision = '001') =>
  `${PATRON_ESTABLECIMIENTO.test(establecimiento) ? establecimiento : '___'}-${puntoEmision}-01-00000001`;

// "San Pedro Sula, Cortés"
export const textoUbicacion = (s) => [s.municipio, s.departamento].filter(Boolean).join(', ');
