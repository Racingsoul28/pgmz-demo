// Reglas de los datos de un usuario, compartidas por Agregar y Editar usuario.
// Son las mismas que valida el servidor (backend/src/modules/usuarios/ctl_usuarios.js).

export const MIN_CONTRASENA = 8;
export const MAX_CONTRASENA = 72;
const PATRON_USUARIO = /^[a-z][a-z0-9._-]{2,39}$/;
const PATRON_CORREO = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Nombre de usuario mientras se escribe: minúsculas sin tildes ni espacios.
export const aUsuario = (texto) =>
  texto
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9._-]/g, '');

// Valida un campo. d: datos del formulario (textos). usuarios: lista cargada, para avisar de repetidos.
// idPropio: al editar, el propio usuario no cuenta como repetido.
// contrasenaOpcional: al editar, la contraseña solo se valida si se escribió.
// Devuelve el mensaje o null.
export function validarCampoUsuario(campo, d, { usuarios = [], idPropio = null, contrasenaOpcional = false } = {}) {
  const usuario = d.usuario.trim();
  const correo = d.correo.trim().toLowerCase();
  const otros = usuarios.filter((u) => u.id !== idPropio);
  switch (campo) {
    case 'nombre':
      return d.nombre.trim() ? null : 'Indica el nombre completo.';
    case 'usuario':
      if (!usuario) return 'Indica el nombre de usuario.';
      if (!PATRON_USUARIO.test(usuario)) return 'De 3 a 40 caracteres y debe empezar con una letra.';
      if (otros.some((u) => u.usuario.toLowerCase() === usuario)) return `El usuario «${usuario}» ya existe.`;
      return null;
    case 'correo':
      if (!correo) return null; // opcional
      if (!PATRON_CORREO.test(correo)) return 'El correo no tiene un formato válido.';
      if (otros.some((u) => u.correo?.trim().toLowerCase() === correo)) return 'Ese correo ya lo usa otro usuario.';
      return null;
    case 'idTipo':
      return d.idTipo ? null : 'Selecciona el tipo de usuario.';
    case 'idSucursal':
      return d.idSucursal ? null : 'Selecciona la sucursal.';
    case 'contrasena': {
      const c = d.contrasena;
      if (!c) return contrasenaOpcional ? null : 'Indica la contraseña temporal.';
      if (c.length < MIN_CONTRASENA) return `Debe tener al menos ${MIN_CONTRASENA} caracteres.`;
      if (c.length > MAX_CONTRASENA) return `No puede tener más de ${MAX_CONTRASENA} caracteres.`;
      if (!/\p{L}/u.test(c) || !/\d/.test(c)) return 'Debe tener letras y números.';
      if (usuario && c.toLowerCase().includes(usuario)) return 'No puede contener el nombre de usuario.';
      return null;
    }
    case 'confirmar':
      if (!d.contrasena && contrasenaOpcional) return null;
      if (!d.confirmar) return 'Vuelve a escribir la contraseña.';
      return d.confirmar === d.contrasena ? null : 'Las contraseñas no coinciden.';
    default:
      return null;
  }
}

// Valida los campos indicados. Devuelve { campo: mensaje } con los que fallan, en ese orden.
export function validarUsuario(campos, d, opciones) {
  const e = {};
  for (const campo of campos) {
    const problema = validarCampoUsuario(campo, d, opciones);
    if (problema) e[campo] = problema;
  }
  return e;
}

// Estado que se muestra de un usuario: el más importante gana.
export function estadoUsuario(u) {
  if (!u.activo) return { texto: 'Inactivo', clase: 'usr_estadoInactivo' };
  if (u.bloqueado) return { texto: 'Bloqueado', clase: 'usr_estadoBloqueado' };
  if (u.debeCambiarContrasena) return { texto: 'Cambio de contraseña pendiente', clase: 'usr_estadoPendiente' };
  return { texto: 'Activo', clase: 'usr_estadoActivo' };
}
