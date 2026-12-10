// Reglas de contraseña compartidas: cambio de contraseña y alta de usuarios.
export const MIN_CONTRASENA = 8;
export const MAX_CONTRASENA = 72; // límite de bcrypt

// Devuelve el problema de la contraseña o null si cumple las reglas.
// etiqueta: cómo se nombra en el mensaje ("La contraseña nueva", "La contraseña temporal"…).
export function problemaContrasena(contrasena, usuario, etiqueta = 'La contraseña') {
  if (contrasena.length < MIN_CONTRASENA) return `${etiqueta} debe tener al menos ${MIN_CONTRASENA} caracteres.`;
  if (contrasena.length > MAX_CONTRASENA) return `${etiqueta} no puede tener más de ${MAX_CONTRASENA} caracteres.`;
  if (!/\p{L}/u.test(contrasena) || !/\d/.test(contrasena)) return `${etiqueta} debe tener letras y números.`;
  if (usuario && contrasena.toLowerCase().includes(usuario.toLowerCase())) {
    return `${etiqueta} no puede contener el nombre de usuario.`;
  }
  return null;
}
