// Validación y formato de los parámetros en pantalla.
// Las reglas de cada parámetro llegan del servidor (backend/src/modules/parametros/val_parametros.js),
// que vuelve a revisar todo al guardar; aquí solo se adelanta el aviso.

const CORREO = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const FECHA = /^\d{4}-\d{2}-\d{2}$/;

// { valor } normalizado como lo guarda el servidor, o { error } con el mensaje.
export function revisarValor(valor, tipoDato, reglas = {}) {
  if (tipoDato === 'booleano') {
    return valor === 'true' || valor === 'false' ? { valor } : { error: 'Elige Sí o No.' };
  }
  const texto = String(valor ?? '').trim();
  if (texto === '') return reglas.requerido ? { error: 'Este parámetro no puede quedar vacío.' } : { valor: '' };

  if (tipoDato === 'numero') {
    const n = Number(texto);
    if (!/^-?\d+(\.\d+)?$/.test(texto) || !Number.isFinite(n)) return { error: 'Escribe un número.' };
    if (reglas.entero && !Number.isInteger(n)) return { error: 'Escribe un número entero, sin decimales.' };
    if (reglas.min !== undefined && n < reglas.min) return { error: `El mínimo es ${reglas.min}.` };
    if (reglas.max !== undefined && n > reglas.max) return { error: `El máximo es ${reglas.max}.` };
    return { valor: String(n) };
  }
  if (tipoDato === 'fecha') {
    const d = new Date(`${texto}T00:00:00Z`);
    if (!FECHA.test(texto) || Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== texto) {
      return { error: 'Escribe una fecha válida.' };
    }
    return { valor: texto };
  }
  if (tipoDato === 'json') {
    try {
      JSON.parse(texto);
    } catch {
      return { error: 'El contenido no es JSON válido.' };
    }
  }
  if (reglas.maxLargo && texto.length > reglas.maxLargo) return { error: `No puede pasar de ${reglas.maxLargo} caracteres.` };
  if (reglas.opciones && !reglas.opciones.some((o) => o.valor === texto)) return { error: 'Elige una opción de la lista.' };
  if (reglas.correo && !CORREO.test(texto)) return { error: 'Escribe un correo válido, por ejemplo tienda@correo.com.' };
  if (reglas.patron && !new RegExp(reglas.patron).test(texto)) return { error: reglas.mensajePatron ?? 'El formato no es válido.' };
  return { valor: texto };
}

// Texto para mostrar un valor guardado: Sí/No, el nombre de la opción, la unidad, "Sin definir".
export function textoValor(valor, tipoDato, reglas = {}) {
  if (tipoDato === 'booleano') return valor === 'true' ? 'Sí' : 'No';
  if (valor === '' || valor === null || valor === undefined) return 'Sin definir';
  const opcion = reglas.opciones?.find((o) => o.valor === valor);
  if (opcion) return opcion.nombre;
  if (tipoDato === 'numero' && reglas.unidad) return `${valor} ${reglas.unidad}`;
  return valor;
}
