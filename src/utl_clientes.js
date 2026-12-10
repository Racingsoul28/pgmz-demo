import { errorCorreo, errorIdentidad, errorLargo, errorRtn, errorTelefono, limpio, soloDigitos, textoIdentidad, textoRtn } from './utl_validacion.js';

// Datos y validaciones del aplicativo Clientes (el servidor revisa lo mismo).

// Orden de los campos (para enfocar el primero con error).
export const CAMPOS_CLIENTE = [
  'nombre', 'rtn', 'identidad', 'telefono', 'correo', 'direccion', 'esExonerado',
  'permiteCredito', 'limiteCredito', 'diasCredito', 'observacion', 'activo',
];

export const CLIENTE_VACIO = {
  nombre: '',
  rtn: '',
  identidad: '',
  telefono: '',
  correo: '',
  direccion: '',
  permiteCredito: false,
  limiteCredito: '',
  diasCredito: '',
  esExonerado: false,
  observacion: '',
  activo: true,
};

// Plazo sugerido al activar el crédito.
export const DIAS_CREDITO_SUGERIDOS = '15';

// Cliente guardado → valores del formulario (texto, salvo las casillas).
export const datosDe = (c) => ({
  nombre: c.nombre,
  rtn: textoRtn(c.rtn),
  identidad: textoIdentidad(c.identidad),
  telefono: c.telefono,
  correo: c.correo,
  direccion: c.direccion,
  permiteCredito: c.permiteCredito,
  limiteCredito: c.permiteCredito ? String(c.limiteCredito) : '',
  diasCredito: c.permiteCredito ? String(c.diasCredito) : '',
  esExonerado: c.esExonerado,
  observacion: c.observacion,
  activo: c.activo,
});

const numero = (v) => Number(String(v).trim().replace(',', '.'));

// Formulario → lo que espera la API (normalizado: así también se comparan los cambios).
export const aEnviar = (d) => ({
  nombre: limpio(d.nombre),
  rtn: soloDigitos(d.rtn),
  identidad: soloDigitos(d.identidad),
  telefono: limpio(d.telefono),
  correo: limpio(d.correo).toLowerCase(),
  direccion: String(d.direccion ?? '').trim(),
  permiteCredito: d.permiteCredito,
  limiteCredito: d.permiteCredito ? numero(d.limiteCredito) : 0,
  diasCredito: d.permiteCredito ? numero(d.diasCredito) : 0,
  esExonerado: d.esExonerado,
  observacion: String(d.observacion ?? '').trim(),
  activo: d.activo,
});

// Mensaje de error de un campo o '' si está bien.
//   otros → clientes ya registrados (RTN o identidad repetidos); idActual se excluye
export function validarCampoCliente(campo, d, otros = [], idActual = null) {
  const ajenos = otros.filter((c) => c.id !== idActual);
  switch (campo) {
    case 'nombre': {
      const v = limpio(d.nombre);
      if (!v) return 'Indica el nombre del cliente.';
      return v.length > 150 ? 'El nombre no puede pasar de 150 caracteres.' : '';
    }
    case 'rtn': {
      const problema = errorRtn(d.rtn);
      if (problema) return problema;
      if (d.esExonerado && !soloDigitos(d.rtn)) return 'Un cliente exonerado del ISV debe tener RTN.';
      const otro = soloDigitos(d.rtn) && ajenos.find((c) => c.rtn === soloDigitos(d.rtn));
      return otro ? `El cliente «${otro.nombre}» ya tiene ese RTN.` : '';
    }
    case 'identidad': {
      const problema = errorIdentidad(d.identidad);
      if (problema) return problema;
      const otro = soloDigitos(d.identidad) && ajenos.find((c) => c.identidad === soloDigitos(d.identidad));
      return otro ? `El cliente «${otro.nombre}» ya tiene esa identidad.` : '';
    }
    case 'telefono':
      return errorTelefono(d.telefono);
    case 'correo':
      return errorCorreo(d.correo);
    case 'direccion':
      return errorLargo(d.direccion, 300, 'La dirección');
    case 'limiteCredito': {
      if (!d.permiteCredito) return '';
      const v = String(d.limiteCredito).trim().replace(',', '.');
      return /^\d{1,7}(\.\d{1,2})?$/.test(v) && Number(v) > 0 ? '' : 'Indica el límite de crédito en lempiras, mayor que cero (hasta 2 decimales).';
    }
    case 'diasCredito': {
      if (!d.permiteCredito) return '';
      const v = String(d.diasCredito).trim();
      return /^\d{1,3}$/.test(v) && Number(v) >= 1 && Number(v) <= 365 ? '' : 'Un número entero de días, de 1 a 365.';
    }
    case 'observacion':
      return errorLargo(d.observacion, 1000, 'La nota');
    default:
      return '';
  }
}

export function validarCliente(d, otros, idActual) {
  const errores = {};
  for (const campo of CAMPOS_CLIENTE) {
    const problema = validarCampoCliente(campo, d, otros, idActual);
    if (problema) errores[campo] = problema;
  }
  return errores;
}

// Quita tildes y pasa a minúsculas (para buscar y comparar nombres).
export const normal = (t) => String(t ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
