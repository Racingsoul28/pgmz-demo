// Utilidades compartidas por las pantallas que muestran permisos.
//
// Jerarquía por nombre (ver database/init/sql_07_migPermisos.sql):
//   1. Módulo      grupo 'modulos'        código 'modulos.acceso_<modulo>'
//   2. Aplicativo  grupo '<modulo>'       código '<modulo>.acceso_<aplicativo>' (u otro permiso del módulo)
//   3. Acción      grupo '<aplicativo>'   código '<aplicativo>.<accion>'
// El servidor entrega en cada permiso su "nivel" (1, 2, 3 o null si es huérfano) e "idPadre".
import { modulos } from './cfg_modulos.js';

export const PREFIJO_ACCESO = 'acceso_';

// Nombre visible de cada grupo (columna "modulo" de tbl_permisos). Los que no están en la
// lista se toman de cfg_modulos o se muestran con mayúscula inicial.
const nombresGrupo = {
  modulos: 'Módulos',
  ...Object.fromEntries(modulos.flatMap((m) => [[m.ruta, m.nombre], ...m.aplicativos.map((a) => [a.ruta, a.nombre])])),
  caja: 'Caja',
};
export const nombreGrupo = (g) => nombresGrupo[g] ?? g.charAt(0).toUpperCase() + g.slice(1);

// Orden de los grupos: Módulos; luego cada módulo seguido de sus aplicativos, en el orden del
// menú (cfg_modulos); al final los demás, por nombre.
const ordenGrupos = new Map([['modulos', 0]]);
for (const m of modulos) {
  ordenGrupos.set(m.ruta, ordenGrupos.size);
  for (const a of m.aplicativos) ordenGrupos.set(a.ruta, ordenGrupos.size);
}
export const compararGrupos = (a, b) =>
  (ordenGrupos.get(a) ?? Infinity) - (ordenGrupos.get(b) ?? Infinity) || a.localeCompare(b, 'es');

// Qué es un grupo, para el subtítulo y la sangría: { nivel, texto }
export function describirGrupo(g) {
  if (g === 'modulos') return { nivel: 1, texto: 'Acceso a los módulos del menú' };
  const modulo = modulos.find((m) => m.ruta === g);
  if (modulo) return { nivel: 2, texto: 'Acceso a sus aplicativos y permisos del módulo' };
  const padre = modulos.find((m) => m.aplicativos.some((a) => a.ruta === g));
  if (padre) return { nivel: 3, texto: `Acciones del aplicativo, en ${padre.nombre}` };
  return { nivel: null, texto: '' };
}

// Agrupa una lista de permisos en [{ grupo, permisos: [...] }], con los grupos en orden jerárquico.
export function agruparPermisos(permisos) {
  const grupos = new Map();
  for (const p of permisos) {
    if (!grupos.has(p.modulo)) grupos.set(p.modulo, []);
    grupos.get(p.modulo).push(p);
  }
  return [...grupos]
    .sort(([a], [b]) => compararGrupos(a, b))
    .map(([grupo, lista]) => ({ grupo, permisos: lista }));
}

// Permisos de arriba de uno (padre, abuelo…) según idPadre. "porId" es un Map id → permiso.
// Si un padre no está en la lista (p. ej. está inactivo), la cadena incluye { id, falta: true }.
export function cadenaPadres(permiso, porId) {
  const cadena = [];
  let id = permiso.idPadre;
  while (id && cadena.length < 3) {
    const padre = porId.get(id);
    if (!padre) {
      cadena.push({ id, falta: true });
      break;
    }
    cadena.push(padre);
    id = padre.idPadre;
  }
  return cadena;
}

// Texto "Depende de …" de un permiso, o el motivo por el que no tiene efecto.
export function textoDependencia(permiso, porId) {
  if (permiso.nivel === null || permiso.nivel === undefined) {
    return { sinEfecto: true, texto: 'Sin efecto: su grupo no es un módulo ni un aplicativo.' };
  }
  const cadena = cadenaPadres(permiso, porId);
  if (cadena.some((p) => p.falta)) {
    return { sinEfecto: true, texto: 'Sin efecto: depende de un permiso inactivo.' };
  }
  if (cadena.length === 0) return null;
  return { sinEfecto: false, texto: `Depende de ${cadena.map((p) => `«${p.nombre}»`).join(' › ')}` };
}

// Dónde quedaría un permiso nuevo "grupo.accion" según la jerarquía (mismas reglas que el
// servidor, con los permisos que se conocen). Devuelve:
//   { nivel, padre, texto }            si es válido (padre: permiso de arriba, o null en nivel 1)
//   { error: { campo, mensaje } }      si no sigue la jerarquía
export function ubicarPermiso(grupo, accion, permisos) {
  if (!grupo || !accion) return null;
  const esAcceso = accion.startsWith(PREFIJO_ACCESO);
  const destino = accion.slice(PREFIJO_ACCESO.length);
  const porCodigo = new Map(permisos.map((p) => [p.codigo, p]));
  const accesoModulo = (g) => porCodigo.get(`modulos.${PREFIJO_ACCESO}${g}`);
  const accesoAplicativo = (g) =>
    permisos.find((p) => p.modulo !== 'modulos' && p.codigo === `${p.modulo}.${PREFIJO_ACCESO}${g}` && accesoModulo(p.modulo));

  function problemaDestino(tipo) {
    if (!destino) return `Escribe el nombre del ${tipo} después de «${PREFIJO_ACCESO}».`;
    if (destino === 'modulos') return '«modulos» está reservado para los accesos a módulos.';
    if (accesoModulo(destino)) return `Ya existe un módulo llamado «${destino}»; un ${tipo} no puede llamarse igual.`;
    const app = accesoAplicativo(destino);
    if (app) return `Ya existe un aplicativo llamado «${destino}» (${app.codigo}).`;
    return null;
  }
  const error = (campo, mensaje) => ({ error: { campo, mensaje } });

  if (grupo === 'modulos') {
    if (!esAcceso) return error('accion', `En el grupo «modulos» solo van accesos a módulos: «${PREFIJO_ACCESO}<módulo>».`);
    const problema = problemaDestino('módulo');
    if (problema) return error('accion', problema);
    return { nivel: 1, padre: null, texto: `Acceso al módulo «${destino}». Habilita su botón en el menú.` };
  }

  const modulo = accesoModulo(grupo);
  if (modulo) {
    if (esAcceso) {
      const problema = problemaDestino('aplicativo');
      if (problema) return error('accion', problema);
      return { nivel: 2, padre: modulo, texto: `Acceso al aplicativo «${destino}» dentro de ${nombreGrupo(grupo)}.` };
    }
    return { nivel: 2, padre: modulo, texto: `Permiso del módulo ${nombreGrupo(grupo)}.` };
  }

  const aplicativo = accesoAplicativo(grupo);
  if (aplicativo) {
    if (esAcceso) {
      return error('accion', `Las acciones de un aplicativo no pueden empezar con «${PREFIJO_ACCESO}».`);
    }
    return { nivel: 3, padre: aplicativo, texto: `Acción del aplicativo ${nombreGrupo(grupo)}.` };
  }

  return error(
    'modulo',
    `«${grupo}» no es un módulo ni un aplicativo. Crea primero su acceso: «modulos.${PREFIJO_ACCESO}${grupo}» ` +
      `o «<módulo>.${PREFIJO_ACCESO}${grupo}».`,
  );
}
