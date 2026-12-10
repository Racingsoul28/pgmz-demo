import { pool, transaccion } from '../../db/bd_conexion.js';
import { ErrorApi } from '../../utils/utl_errores.js';
import { ipCliente } from '../../utils/utl_peticion.js';
import * as sql from './sql_usuariosTipos.js';

// Permiso que permite administrar tipos y permisos: nadie puede quitárselo a sí mismo.
const PERMISO_ADMINISTRAR = 'usuarios.permisos';
const MAX_NOMBRE = 60;
const MAX_DESCRIPCION = 500;

const texto = (v) => (typeof v === 'string' ? v.trim() : '');
const idValido = (v) => Number.isInteger(v) && v > 0;
const plural = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;

// Error de validación con un mensaje por campo: { campos: { nombre: '...', ... } }.
function errorCampos(estado, campos, mensaje = 'Revisa los campos marcados.') {
  return new ErrorApi(estado, mensaje, { campos, campo: Object.keys(campos)[0] });
}

// Valida el cuerpo de crear o editar. Devuelve los valores limpios o lanza 400 con los campos que fallan.
//   crear:  { nombre, descripcion?, permisos?: [idPermiso] }
//   editar: { nombre, descripcion?, activo, permisos: [idPermiso] }
function validar(cuerpo, { creando }) {
  const campos = {};
  const v = {
    nombre: texto(cuerpo.nombre).replace(/\s+/g, ' '),
    descripcion: texto(cuerpo.descripcion) || null,
    permisos: cuerpo.permisos ?? (creando ? [] : undefined),
  };

  if (!v.nombre) campos.nombre = 'Indica el nombre del tipo de usuario.';
  else if (v.nombre.length < 3) campos.nombre = 'El nombre debe tener al menos 3 caracteres.';
  else if (v.nombre.length > MAX_NOMBRE) campos.nombre = `El nombre no puede pasar de ${MAX_NOMBRE} caracteres.`;
  else if (!/\p{L}/u.test(v.nombre)) campos.nombre = 'El nombre debe tener letras.';
  if (v.descripcion && v.descripcion.length > MAX_DESCRIPCION) {
    campos.descripcion = `La descripción no puede pasar de ${MAX_DESCRIPCION} caracteres.`;
  }
  if (!Array.isArray(v.permisos) || !v.permisos.every(idValido)) {
    campos.permisos = 'La lista de permisos no es válida.';
  } else {
    v.permisos = [...new Set(v.permisos)].sort((a, b) => a - b);
  }
  if (!creando) {
    v.activo = cuerpo.activo;
    if (typeof v.activo !== 'boolean') campos.activo = 'Indica si el tipo queda activo o inactivo.';
  }

  if (Object.keys(campos).length) throw errorCampos(400, campos);
  return v;
}

// Nombre repetido (409) y permisos inexistentes o inactivos (400).
async function validarEnBase(c, v, idExcluir = null) {
  if (await sql.existeNombre(c, v.nombre, idExcluir)) {
    throw errorCampos(409, { nombre: `Ya existe un tipo de usuario llamado «${v.nombre}».` }, 'Ya existe un tipo con ese nombre.');
  }
  if ((await sql.contarPermisosActivos(c, v.permisos)) !== v.permisos.length) {
    const mensaje = 'Alguno de los permisos no existe o está inactivo. Recarga la pantalla e inténtalo de nuevo.';
    throw errorCampos(400, { permisos: mensaje }, mensaje);
  }
}

// El UNIQUE de tbl_usuarios_tipos.nombre saltó porque otro lo guardó al mismo tiempo.
async function conNombreUnico(v, fn) {
  try {
    return await fn();
  } catch (err) {
    if (err.code === '23505') throw errorCampos(409, { nombre: `Ya existe un tipo de usuario llamado «${v.nombre}».` });
    throw err;
  }
}

// GET /api/usuarios-tipos  →  { tipos: [tipo] }
//   tipo: { id, nombre, descripcion, activo, creadoEn, actualizadoEn, usuarios, usuariosActivos, permisos: [idPermiso] }
// Todos los tipos, también los inactivos. permisos = ids de los permisos activos de su perfil.
export async function listar(_req, res) {
  res.json({ tipos: await sql.listarTipos(pool) });
}

// GET /api/usuarios-tipos/:id  →  { tipo }
export async function obtener(req, res) {
  const id = Number(req.params.id);
  const tipo = idValido(id) ? await sql.obtenerTipo(pool, id) : null;
  if (!tipo) throw new ErrorApi(404, 'El tipo de usuario no existe.');
  res.json({ tipo });
}

// POST /api/usuarios-tipos  { nombre, descripcion?, permisos?: [idPermiso] }  →  201 { tipo }
// Se crea activo. permisos: los que reciben sus usuarios (p. ej. copiados de otro tipo).
export async function crear(req, res) {
  const v = validar(req.body ?? {}, { creando: true });

  const tipo = await transaccion(async (c) => {
    await validarEnBase(c, v);
    const id = await conNombreUnico(v, () => sql.crearTipo(c, { ...v, idActor: req.usuario.id }));
    await sql.reemplazarPermisos(c, id, v.permisos);
    await sql.registrarBitacora(c, {
      idActor: req.usuario.id,
      idSucursal: req.usuario.idSucursal,
      accion: 'tipo_usuario_creado',
      idRegistro: id,
      despues: { nombre: v.nombre, descripcion: v.descripcion, permisos: v.permisos },
      ip: ipCliente(req),
    });
    return sql.obtenerTipo(c, id);
  });

  res.status(201).json({ tipo });
}

// Datos editables, para comparar y para la bitácora.
const EDITABLES = ['nombre', 'descripcion', 'activo', 'permisos'];
const editables = (o) => ({
  nombre: o.nombre,
  descripcion: o.descripcion || null,
  activo: o.activo,
  permisos: [...(o.permisos ?? [])].sort((a, b) => a - b),
});
const igual = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// PATCH /api/usuarios-tipos/:id  { nombre, descripcion?, activo, permisos: [idPermiso], original }  →  { tipo }
// original: los datos editables como estaban al abrir la pantalla. Si alguien los cambió mientras tanto
// responde 409 (codigo "modificado", detalles.tipo = datos actuales) para no pisar esos cambios.
// No se desactiva un tipo con usuarios activos (no podrían iniciar sesión) y nadie le quita
// usuarios.permisos a su propio tipo si con eso se queda sin poder administrar permisos.
export async function editar(req, res) {
  const id = Number(req.params.id);
  if (!idValido(id)) throw new ErrorApi(404, 'El tipo de usuario no existe.');
  const cuerpo = req.body ?? {};
  const v = validar(cuerpo, { creando: false });

  const tipo = await transaccion(async (c) => {
    const actual = await sql.bloquearTipo(c, id);
    if (!actual) throw new ErrorApi(404, 'El tipo de usuario no existe.');
    const antes = editables(actual);

    if (cuerpo.original && !igual(editables(cuerpo.original), antes)) {
      throw new ErrorApi(409, 'Otra persona modificó este tipo de usuario mientras lo editabas. Carga los datos actuales y vuelve a hacer tus cambios.', {
        codigo: 'modificado',
        tipo: await sql.obtenerTipo(c, id),
      });
    }

    await validarEnBase(c, v, id);

    if (actual.activo && !v.activo) {
      const activos = await sql.contarUsuariosActivos(c, id);
      if (activos > 0) {
        throw errorCampos(400, {
          activo: `Tiene ${plural(activos, 'usuario activo', 'usuarios activos')}: cámbialos a otro tipo o desactívalos antes; si no, no podrían iniciar sesión.`,
        });
      }
    }

    const despues = editables(v);
    const cambiados = EDITABLES.filter((k) => !igual(antes[k], despues[k]));
    if (cambiados.length) {
      await conNombreUnico(v, () => sql.guardarTipo(c, { id, ...v, idActor: req.usuario.id }));
      if (cambiados.includes('permisos')) {
        await sql.reemplazarPermisos(c, id, v.permisos);
        // La vista aplica la jerarquía: también se pierde si se quita el acceso a Usuarios o a Administración.
        if (!(await sql.usuarioTienePermiso(c, req.usuario.id, PERMISO_ADMINISTRAR))) {
          const mensaje =
            'No puedes guardar estos permisos: tu propio tipo de usuario perdería «Asignar tipos y permisos» ' +
            '(o el acceso a Usuarios o a Administración que necesita) y te quedarías sin poder administrarlos.';
          throw errorCampos(400, { permisos: mensaje }, mensaje);
        }
      }
      await sql.registrarBitacora(c, {
        idActor: req.usuario.id,
        idSucursal: req.usuario.idSucursal,
        accion: 'tipo_usuario_editado',
        idRegistro: id,
        antes: Object.fromEntries(cambiados.map((k) => [k, antes[k]])),
        despues: Object.fromEntries(cambiados.map((k) => [k, despues[k]])),
        ip: ipCliente(req),
      });
    }
    return sql.obtenerTipo(c, id);
  });

  res.json({ tipo });
}
