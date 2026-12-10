// Reglas de captura de cada parámetro y su validación.
// La base solo guarda el tipo de dato (texto, numero, booleano, fecha, json); los límites de cada
// clave viven aquí y se mandan al frontend junto con la lista, así ambos usan las mismas reglas.
//
//   requerido   → no puede quedar vacío
//   maxLargo    → caracteres máximos (texto y json)
//   patron      → expresión regular (texto) + mensajePatron
//   correo      → formato de correo electrónico
//   opciones    → lista cerrada [{ valor, nombre }]
//   min / max   → límites (numero); entero → sin decimales; unidad → texto junto al campo
//
// El orden de las claves es el orden en pantalla dentro de cada grupo.

const NUMERO_ENTERO = (min, max, unidad) => ({ requerido: true, entero: true, min, max, unidad });

export const REGLAS = {
  sistema_nombre: { requerido: true, maxLargo: 60 },
  negocio_nombre: { requerido: true, maxLargo: 120 },
  negocio_razon_social: { maxLargo: 150 },
  negocio_rtn: { patron: '^\\d{14}$', mensajePatron: 'El RTN tiene 14 dígitos, sin guiones ni espacios.', maxLargo: 14 },
  negocio_telefono: { patron: '^[0-9+()\\- ]+$', mensajePatron: 'Solo números, espacios, guiones, paréntesis y «+».', maxLargo: 30 },
  negocio_correo: { correo: true, maxLargo: 120 },

  regional_locale: {
    requerido: true,
    opciones: [
      { valor: 'es-HN', nombre: 'Español (Honduras)' },
      { valor: 'es-GT', nombre: 'Español (Guatemala)' },
      { valor: 'es-SV', nombre: 'Español (El Salvador)' },
      { valor: 'es-NI', nombre: 'Español (Nicaragua)' },
      { valor: 'es-CR', nombre: 'Español (Costa Rica)' },
      { valor: 'es-MX', nombre: 'Español (México)' },
    ],
  },
  regional_zona_horaria: {
    requerido: true,
    opciones: [
      { valor: 'America/Tegucigalpa', nombre: 'Honduras (UTC−6)' },
      { valor: 'America/Guatemala', nombre: 'Guatemala (UTC−6)' },
      { valor: 'America/El_Salvador', nombre: 'El Salvador (UTC−6)' },
      { valor: 'America/Managua', nombre: 'Nicaragua (UTC−6)' },
      { valor: 'America/Costa_Rica', nombre: 'Costa Rica (UTC−6)' },
      { valor: 'America/Mexico_City', nombre: 'Ciudad de México (UTC−6)' },
    ],
  },

  ventas_mensaje_factura: { maxLargo: 200 },

  inventario_dias_alerta_caducidad: NUMERO_ENTERO(0, 365, 'días'),

  facturacion_alerta_numeros: NUMERO_ENTERO(0, 100000, 'números'),
  facturacion_alerta_dias: NUMERO_ENTERO(0, 365, 'días'),
  facturacion_dias_anular: NUMERO_ENTERO(0, 365, 'días'),

  seguridad_minutos_inactividad: NUMERO_ENTERO(1, 480, 'minutos'),
  seguridad_duracion_sesion_horas: NUMERO_ENTERO(1, 24, 'horas'),
  seguridad_intentos_bloqueo: NUMERO_ENTERO(1, 20, 'intentos'),
  seguridad_minutos_bloqueo: NUMERO_ENTERO(1, 1440, 'minutos'),
};

// Límites generales por tipo de dato para las claves que no tengan reglas propias.
const POR_TIPO = {
  texto: { maxLargo: 500 },
  json: { maxLargo: 4000 },
};

export const reglasDe = (clave, tipoDato) => ({ ...POR_TIPO[tipoDato], ...REGLAS[clave] });

const CORREO = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const FECHA = /^\d{4}-\d{2}-\d{2}$/;

// Revisa un valor: { valor } normalizado como se guarda, o { error } con el mensaje para el usuario.
export function revisarValor(valor, tipoDato, reglas) {
  if (tipoDato === 'booleano') {
    if (valor === true || valor === 'true') return { valor: 'true' };
    if (valor === false || valor === 'false') return { valor: 'false' };
    return { error: 'Elige Sí o No.' };
  }

  const texto = typeof valor === 'string' ? valor.trim() : typeof valor === 'number' ? String(valor) : null;
  if (texto === null) return { error: 'El valor no es válido.' };
  if (texto === '') {
    if (reglas.requerido) return { error: 'Este parámetro no puede quedar vacío.' };
    return { valor: '' };
  }

  switch (tipoDato) {
    case 'numero': {
      const n = Number(texto);
      if (!/^-?\d+(\.\d+)?$/.test(texto) || !Number.isFinite(n)) return { error: 'Escribe un número.' };
      if (reglas.entero && !Number.isInteger(n)) return { error: 'Escribe un número entero, sin decimales.' };
      if (reglas.min !== undefined && n < reglas.min) return { error: `El mínimo es ${reglas.min}.` };
      if (reglas.max !== undefined && n > reglas.max) return { error: `El máximo es ${reglas.max}.` };
      return { valor: String(n) };
    }
    case 'fecha': {
      const d = new Date(`${texto}T00:00:00Z`);
      if (!FECHA.test(texto) || Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== texto) {
        return { error: 'Escribe una fecha válida.' };
      }
      return { valor: texto };
    }
    case 'json':
      try {
        JSON.parse(texto);
      } catch {
        return { error: 'El contenido no es JSON válido.' };
      }
      break;
    default:
      break;
  }

  if (reglas.maxLargo && texto.length > reglas.maxLargo) {
    return { error: `No puede pasar de ${reglas.maxLargo} caracteres.` };
  }
  if (reglas.opciones && !reglas.opciones.some((o) => o.valor === texto)) return { error: 'Elige una opción de la lista.' };
  if (reglas.correo && !CORREO.test(texto)) return { error: 'Escribe un correo válido, por ejemplo tienda@correo.com.' };
  if (reglas.patron && !new RegExp(reglas.patron).test(texto)) return { error: reglas.mensajePatron ?? 'El formato no es válido.' };
  return { valor: texto };
}

// Orden en pantalla dentro de cada grupo: el de REGLAS; las claves sin reglas propias van al final.
const POSICION = new Map(Object.keys(REGLAS).map((clave, i) => [clave, i]));
export const posicionDe = (clave) => POSICION.get(clave) ?? Number.MAX_SAFE_INTEGER;
