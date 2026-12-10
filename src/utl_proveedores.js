import { errorCorreo, errorLargo, errorRtn, errorTelefono, limpio, soloDigitos, textoRtn } from './utl_validacion.js';

// Datos y validaciones del aplicativo Proveedores (el servidor revisa lo mismo).

// Días de visita en el orden en que se guardan («Lun, Jue»). El servidor manda la misma lista.
export const DIAS = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];
const DIAS_LARGOS = { Lun: 'lunes', Mar: 'martes', Mié: 'miércoles', Jue: 'jueves', Vie: 'viernes', Sáb: 'sábado', Dom: 'domingo' };
export const diaLargo = (d) => DIAS_LARGOS[d] ?? d;

// Orden de los campos (para enfocar el primero con error).
export const CAMPOS_PROVEEDOR = ['nombre', 'razonSocial', 'rtn', 'telefono', 'correo', 'direccion', 'diasCredito', 'diasVisita', 'observacion', 'activo'];

export const PROVEEDOR_VACIO = {
  nombre: '',
  razonSocial: '',
  rtn: '',
  telefono: '',
  correo: '',
  direccion: '',
  diasCredito: '',
  diasVisita: [],
  observacion: '',
  activo: true,
};

const listaDias = (texto) => String(texto ?? '').split(',').map((d) => d.trim()).filter((d) => DIAS.includes(d));

// Proveedor guardado → valores del formulario (texto, salvo activo y los días).
export const datosDe = (p) => ({
  nombre: p.nombre,
  razonSocial: p.razonSocial,
  rtn: textoRtn(p.rtn),
  telefono: p.telefono,
  correo: p.correo,
  direccion: p.direccion,
  diasCredito: p.diasCredito ? String(p.diasCredito) : '',
  diasVisita: listaDias(p.diasVisita),
  observacion: p.observacion,
  activo: p.activo,
});

// Formulario → lo que espera la API (normalizado: así también se comparan los cambios).
export const aEnviar = (d) => ({
  nombre: limpio(d.nombre),
  razonSocial: limpio(d.razonSocial),
  rtn: soloDigitos(d.rtn),
  telefono: limpio(d.telefono),
  correo: limpio(d.correo).toLowerCase(),
  direccion: String(d.direccion ?? '').trim(),
  diasCredito: d.diasCredito === '' ? 0 : Number(d.diasCredito),
  diasVisita: DIAS.filter((x) => d.diasVisita.includes(x)).join(', '),
  observacion: String(d.observacion ?? '').trim(),
  activo: d.activo,
});

// Mensaje de error de un campo o '' si está bien.
//   otros → proveedores ya registrados (para avisar de nombre o RTN repetidos); idActual se excluye
export function validarCampoProveedor(campo, d, otros = [], idActual = null) {
  const ajenos = otros.filter((p) => p.id !== idActual);
  switch (campo) {
    case 'nombre': {
      const v = limpio(d.nombre);
      if (!v) return 'Indica el nombre del proveedor.';
      if (v.length > 150) return 'El nombre no puede pasar de 150 caracteres.';
      if (ajenos.some((p) => p.nombre.toLowerCase() === v.toLowerCase())) return 'Ya existe un proveedor con ese nombre.';
      return '';
    }
    case 'razonSocial':
      return errorLargo(d.razonSocial, 150, 'La razón social');
    case 'rtn': {
      const problema = errorRtn(d.rtn);
      if (problema) return problema;
      const otro = soloDigitos(d.rtn) && ajenos.find((p) => p.rtn === soloDigitos(d.rtn));
      return otro ? `El proveedor «${otro.nombre}» ya tiene ese RTN.` : '';
    }
    case 'telefono':
      return errorTelefono(d.telefono);
    case 'correo':
      return errorCorreo(d.correo);
    case 'direccion':
      return errorLargo(d.direccion, 300, 'La dirección');
    case 'diasCredito': {
      const v = String(d.diasCredito).trim();
      if (!v) return '';
      return /^\d{1,3}$/.test(v) && Number(v) <= 365 ? '' : 'Un número entero de días, de 0 a 365 (vacío o 0 = de contado).';
    }
    case 'observacion':
      return errorLargo(d.observacion, 1000, 'La nota');
    default:
      return '';
  }
}

export function validarProveedor(d, otros, idActual) {
  const errores = {};
  for (const campo of CAMPOS_PROVEEDOR) {
    const problema = validarCampoProveedor(campo, d, otros, idActual);
    if (problema) errores[campo] = problema;
  }
  return errores;
}

// Textos para la lista y los resúmenes.
export const textoCredito = (dias) => (dias > 0 ? `${dias} días de crédito` : 'De contado');
export function textoVisita(diasVisita) {
  const dias = listaDias(diasVisita);
  if (dias.length === 0) return '';
  if (dias.length === 7) return 'Todos los días';
  return dias.join(', ');
}
