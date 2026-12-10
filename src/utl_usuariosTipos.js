// Validaciones de los tipos de usuario, compartidas por la ventana de alta y la pestaña de edición.
// Son las mismas que aplica el servidor (que además revisa duplicados con los datos más recientes).

export const MAX_NOMBRE_TIPO = 60;
export const MAX_DESCRIPCION_TIPO = 500;

// Compara nombres sin distinguir mayúsculas ni espacios de más.
const claveNombre = (texto) => texto.trim().replace(/\s+/g, ' ').toLowerCase();

// Mensaje de error de un campo o '' si está bien.
//   opciones: { tipos: lista ya cargada (para avisar de nombres repetidos), idPropio: al editar }
export function validarCampoTipo(campo, datos, { tipos = [], idPropio = null } = {}) {
  if (campo === 'nombre') {
    const nombre = datos.nombre.trim().replace(/\s+/g, ' ');
    if (!nombre) return 'Indica el nombre del tipo de usuario.';
    if (nombre.length < 3) return 'El nombre debe tener al menos 3 caracteres.';
    if (nombre.length > MAX_NOMBRE_TIPO) return `El nombre no puede pasar de ${MAX_NOMBRE_TIPO} caracteres.`;
    if (!/\p{L}/u.test(nombre)) return 'El nombre debe tener letras.';
    const repetido = tipos.find((t) => t.id !== idPropio && claveNombre(t.nombre) === claveNombre(nombre));
    if (repetido) return `Ya existe un tipo de usuario llamado «${repetido.nombre}».`;
  }
  if (campo === 'descripcion' && datos.descripcion.trim().length > MAX_DESCRIPCION_TIPO) {
    return `La descripción no puede pasar de ${MAX_DESCRIPCION_TIPO} caracteres.`;
  }
  return '';
}

// Valida varios campos y devuelve { campo: mensaje } solo con los que fallan.
export function validarTipo(campos, datos, opciones) {
  const errores = {};
  for (const campo of campos) {
    const problema = validarCampoTipo(campo, datos, opciones);
    if (problema) errores[campo] = problema;
  }
  return errores;
}
