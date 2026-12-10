// Acceso a módulos y aplicativos según la jerarquía de permisos por nombre:
//   módulo      → 'modulos.acceso_<modulo>'
//   aplicativo  → '<modulo>.acceso_<aplicativo>'  (además del acceso a su módulo)
// Las rutas de cfg_modulos.js son los nombres que usan los permisos.
//
// Esto solo decide qué se muestra. Quien protege de verdad es el servidor: revisa los
// permisos en cada petición, así que cambiar la página desde las herramientas del
// desarrollador no da acceso a ningún dato ni acción.
import { buscarAplicativo, buscarModulo } from './cfg_modulos.js';

export const permisoModulo = (modulo) => `modulos.acceso_${modulo.ruta}`;
export const permisoAplicativo = (aplicativo) => `${aplicativo.modulo.ruta}.acceso_${aplicativo.ruta}`;

const requisitoModulo = (m) => ({ codigo: permisoModulo(m), nombre: `Acceso a ${m.nombre.toLowerCase()}` });
const requisitoAplicativo = (a) => ({ codigo: permisoAplicativo(a), nombre: `Acceso a ${a.nombre.toLowerCase()}` });

// Qué hace falta para abrir una ruta ('' = Inicio, 'usuarios', 'usuarios/editar/5'...).
//   { permitido, nombre, faltan: [{ codigo, nombre }] }
// Las rutas que no son de un módulo ni de un aplicativo (Inicio) siempre se permiten.
export function revisarAcceso(ruta, tienePermiso) {
  const primera = ruta.split('/')[0];
  const modulo = buscarModulo(primera);
  const aplicativo = !modulo && buscarAplicativo(primera);

  let requisitos = [];
  let nombre = '';
  if (modulo) {
    requisitos = [requisitoModulo(modulo)];
    nombre = modulo.nombre;
  } else if (aplicativo) {
    requisitos = [requisitoModulo(aplicativo.modulo), requisitoAplicativo(aplicativo)];
    nombre = aplicativo.nombre;
  }
  const faltan = requisitos.filter((r) => !tienePermiso(r.codigo));
  return { permitido: faltan.length === 0, nombre, faltan };
}

// Texto para la ventana o la pantalla de "sin acceso".
export function mensajeSinAcceso({ nombre, faltan }) {
  const lista = faltan.map((f) => `«${f.nombre}»`).join(' y ');
  return `No tienes acceso a ${nombre}${lista ? `: te falta ${lista}` : ''}.`;
}
