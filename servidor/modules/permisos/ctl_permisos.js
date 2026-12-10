import { pool, transaccion } from '../../db/bd_conexion.js';
import { ErrorApi } from '../../utils/utl_errores.js';
import { ipCliente } from '../../utils/utl_peticion.js';
import * as sql from './sql_permisos.js';

// Grupo y acción: minúsculas, números y guion bajo, empezando con letra (p. ej. ventas.anular).
const PATRON_PARTE = /^[a-z][a-z0-9_]*$/;
// Permiso que permite administrar permisos: nadie puede quitárselo a sí mismo.
const PERMISO_ADMINISTRAR = 'permisos.editar';
const PREFIJO_ACCESO = 'acceso_';

const texto = (v) => (typeof v === 'string' ? v.trim() : '');

// Error de validación con un mensaje por campo: { campos: { nombre: '...', ... } }.
// "campo" señala el primero para quien solo lea ese dato.
function errorCampos(estado, campos, mensaje = 'Revisa los campos marcados.') {
  return new ErrorApi(estado, mensaje, { campos, campo: Object.keys(campos)[0] });
}

// Valida el cuerpo de crear (con modulo y accion) o editar (sin ellos).
// Devuelve los valores limpios o lanza 400 con todos los campos que fallan.
function validar(cuerpo, { creando }) {
  const campos = {};
  const v = {
    nombre: texto(cuerpo.nombre),
    descripcion: texto(cuerpo.descripcion) || null,
    tipos: cuerpo.tipos ?? [],
  };

  if (creando) {
    v.modulo = texto(cuerpo.modulo).toLowerCase();
    v.accion = texto(cuerpo.accion).toLowerCase();
    v.codigo = `${v.modulo}.${v.accion}`;
    if (!v.modulo) campos.modulo = 'Indica el grupo.';
    else if (!PATRON_PARTE.test(v.modulo) || v.modulo.length > 40) {
      campos.modulo = 'Solo minúsculas sin tilde, números y guion bajo; empieza con letra (máx. 40).';
    }
    if (!v.accion) campos.accion = 'Indica la acción.';
    else if (!PATRON_PARTE.test(v.accion)) {
      campos.accion = 'Solo minúsculas sin tilde, números y guion bajo; empieza con letra.';
    } else if (v.codigo.length > 60) campos.accion = 'El código completo no puede pasar de 60 caracteres.';
  }

  if (!v.nombre) campos.nombre = 'Indica el nombre del permiso.';
  else if (v.nombre.length > 120) campos.nombre = 'El nombre no puede pasar de 120 caracteres.';
  if (v.descripcion && v.descripcion.length > 500) campos.descripcion = 'La descripción no puede pasar de 500 caracteres.';
  if (!Array.isArray(v.tipos) || !v.tipos.every((t) => Number.isInteger(t) && t > 0)) {
    campos.tipos = 'La lista de tipos de usuario no es válida.';
  } else {
    v.tipos = [...new Set(v.tipos)].sort((a, b) => a - b);
  }

  if (Object.keys(campos).length) throw errorCampos(400, campos);
  return v;
}

// Revisa en la base lo que no se puede validar solo con el cuerpo: duplicados y tipos.
async function validarEnBase(c, v, { idExcluir = null, revisarCodigo }) {
  const campos = {};
  if (revisarCodigo && (await sql.existeCodigo(c, v.codigo))) {
    campos.accion = `Ya existe un permiso con el código ${v.codigo}.`;
  }
  if (await sql.existeNombre(c, v.nombre, idExcluir)) campos.nombre = 'Ya existe un permiso con ese nombre.';
  if (Object.keys(campos).length) throw errorCampos(409, campos, 'Hay datos que ya existen en otro permiso.');

  if ((await sql.contarTiposActivos(c, v.tipos)) !== v.tipos.length) {
    const texto = 'Alguno de los tipos de usuario no existe o está inactivo.';
    throw errorCampos(400, { tipos: texto }, texto);
  }
}

// Revisa que el permiso nuevo siga la jerarquía por nombre (ver sql_07_migPermisos.sql):
//   modulos.acceso_<modulo>        → acceso a un módulo
//   <modulo>.acceso_<aplicativo>   → acceso a un aplicativo del módulo
//   <modulo>.<permiso>             → otro permiso del módulo
//   <aplicativo>.<accion>          → acción dentro del aplicativo
async function validarJerarquia(c, v) {
  const esAcceso = v.accion.startsWith(PREFIJO_ACCESO);
  const destino = v.accion.slice(PREFIJO_ACCESO.length);
  const campos = {};

  // Un acceso nuevo (a módulo o a aplicativo) no puede repetir el nombre de otro módulo o aplicativo.
  async function revisarDestino(tipo) {
    if (!destino) return `Escribe el nombre del ${tipo} después de «${PREFIJO_ACCESO}».`;
    if (destino === 'modulos') return '«modulos» está reservado para los accesos a módulos.';
    const g = await sql.grupoDePermiso(c, destino);
    if (g.esModulo) return `Ya existe un módulo llamado «${destino}»; un ${tipo} no puede llamarse igual.`;
    if (g.accesoAplicativo) return `Ya existe un aplicativo llamado «${destino}» (${g.accesoAplicativo}).`;
    return null;
  }

  if (v.modulo === 'modulos') {
    campos.accion = esAcceso
      ? await revisarDestino('módulo')
      : `En el grupo «modulos» solo van accesos a módulos: «${PREFIJO_ACCESO}<módulo>», por ejemplo ${PREFIJO_ACCESO}operacion.`;
  } else {
    const g = await sql.grupoDePermiso(c, v.modulo);
    if (g.esModulo) {
      if (esAcceso) campos.accion = await revisarDestino('aplicativo');
    } else if (g.accesoAplicativo) {
      if (esAcceso) {
        campos.accion = `Las acciones de un aplicativo no pueden empezar con «${PREFIJO_ACCESO}»: ese prefijo es para los accesos de un módulo.`;
      }
    } else {
      campos.modulo =
        `«${v.modulo}» no es un módulo ni un aplicativo. Crea primero su acceso: ` +
        `«modulos.${PREFIJO_ACCESO}${v.modulo}» si es un módulo, o «<módulo>.${PREFIJO_ACCESO}${v.modulo}» si es un aplicativo.`;
    }
  }

  for (const k of Object.keys(campos)) if (!campos[k]) delete campos[k];
  if (Object.keys(campos).length) {
    throw errorCampos(400, campos, 'El permiso no sigue la jerarquía de módulos, aplicativos y acciones.');
  }
}

// GET /api/permisos  →  { permisos: [...], tipos: [{ id, nombre, descripcion }] }
export async function listar(_req, res) {
  const [permisos, tipos] = await Promise.all([sql.listarPermisos(pool), sql.listarTipos(pool)]);
  res.json({ permisos, tipos });
}

// POST /api/permisos  { modulo, accion, nombre, descripcion?, tipos?: [idTipo] }  →  201 { permiso }
// El código se arma como "modulo.accion".
export async function crear(req, res) {
  const v = validar(req.body ?? {}, { creando: true });

  const permiso = await transaccion(async (c) => {
    await validarEnBase(c, v, { revisarCodigo: true });
    await validarJerarquia(c, v);
    const id = await sql.crearPermiso(c, v);
    await sql.asignarATipos(c, id, v.tipos);
    await sql.registrarBitacora(c, {
      idActor: req.usuario.id,
      idSucursal: req.usuario.idSucursal,
      accion: 'permiso_creado',
      idRegistro: id,
      despues: { codigo: v.codigo, modulo: v.modulo, nombre: v.nombre, descripcion: v.descripcion, tipos: v.tipos },
      ip: ipCliente(req),
    });
    return sql.obtenerPermiso(c, id);
  });

  res.status(201).json({ permiso });
}

// PATCH /api/permisos/:id  { nombre, descripcion?, tipos: [idTipo] }  →  { permiso }
// El código (grupo y acción) no se cambia: el sistema lo usa para revisar el permiso.
// "tipos" son los tipos de usuario activos que deben tenerlo; los inactivos no se tocan.
export async function editar(req, res) {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) throw new ErrorApi(404, 'El permiso no existe.');
  const v = validar(req.body ?? {}, { creando: false });

  const permiso = await transaccion(async (c) => {
    const actual = await sql.bloquearPermiso(c, id);
    if (!actual) throw new ErrorApi(404, 'El permiso no existe.');
    await validarEnBase(c, v, { idExcluir: id, revisarCodigo: false });

    const antes = { nombre: actual.nombre, descripcion: actual.descripcion, tipos: actual.tipos };
    const despues = { nombre: v.nombre, descripcion: v.descripcion, tipos: v.tipos };
    if (JSON.stringify(antes) !== JSON.stringify(despues)) {
      await sql.guardarPermiso(c, { id, nombre: v.nombre, descripcion: v.descripcion });
      await sql.reemplazarTipos(c, id, v.tipos);

      // Con la jerarquía, también se pierde al quitarle a tu tipo el acceso a Permisos o a Administración.
      if (!(await sql.usuarioTienePermiso(c, req.usuario.id, PERMISO_ADMINISTRAR))) {
        const texto =
          actual.codigo === PERMISO_ADMINISTRAR
            ? 'No puedes quitarle este permiso a tu propio tipo de usuario: te quedarías sin poder administrar permisos.'
            : 'No puedes quitarle este acceso a tu propio tipo de usuario: perderías «Crear y editar permisos» y te quedarías sin poder administrarlos.';
        throw errorCampos(400, { tipos: texto }, texto);
      }

      await sql.registrarBitacora(c, {
        idActor: req.usuario.id,
        idSucursal: req.usuario.idSucursal,
        accion: 'permiso_editado',
        idRegistro: id,
        antes,
        despues,
        ip: ipCliente(req),
      });
    }
    return sql.obtenerPermiso(c, id);
  });

  res.json({ permiso });
}
