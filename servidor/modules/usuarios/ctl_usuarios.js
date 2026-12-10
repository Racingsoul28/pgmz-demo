import { pool, transaccion } from '../../db/bd_conexion.js';
import { ErrorApi } from '../../utils/utl_errores.js';
import { ipCliente } from '../../utils/utl_peticion.js';
import { problemaContrasena } from '../../utils/utl_contrasena.js';
import * as sql from './sql_usuarios.js';

// GET /api/usuarios  →  { usuarios: [...] }
export async function listar(_req, res) {
  res.json({ usuarios: await sql.listarUsuarios(pool) });
}

// PATCH /api/usuarios/:id/estado  { activo: true|false }  →  { usuario }
export async function cambiarEstado(req, res) {
  const id = Number(req.params.id);
  const { activo } = req.body ?? {};
  if (!Number.isInteger(id) || id <= 0) throw new ErrorApi(404, 'El usuario no existe.');
  if (typeof activo !== 'boolean') throw new ErrorApi(400, 'Indica si el usuario queda activo o inactivo.', { campo: 'activo' });
  if (id === req.usuario.id && !activo) {
    throw new ErrorApi(400, 'No puedes desactivar tu propio usuario.', { codigo: 'propio_usuario' });
  }

  const usuario = await transaccion(async (c) => {
    const actual = await sql.bloquearUsuario(c, id);
    if (!actual) throw new ErrorApi(404, 'El usuario no existe.');
    if (actual.activo !== activo) {
      await sql.guardarEstado(c, { id, activo, idActor: req.usuario.id });
      await sql.registrarBitacora(c, {
        idActor: req.usuario.id,
        idSucursal: req.usuario.idSucursal,
        accion: activo ? 'usuario_activado' : 'usuario_desactivado',
        idRegistro: id,
        antes: { activo: actual.activo },
        despues: { activo },
        ip: ipCliente(req),
      });
    }
    return sql.obtenerUsuario(c, id);
  });

  res.json({ usuario });
}

// ---- Alta y edición de usuarios --------------------------------------------------

// Nombre de usuario: minúsculas sin tilde, números, punto, guion y guion bajo; empieza con letra.
const PATRON_USUARIO = /^[a-z][a-z0-9._-]{2,39}$/;
const PATRON_CORREO = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const texto = (v) => (typeof v === 'string' ? v.trim() : '');
const idValido = (v) => Number.isInteger(v) && v > 0;

// Error de validación con un mensaje por campo: { campos: { usuario: '...', ... } }.
function errorCampos(estado, campos, mensaje = 'Revisa los campos marcados.') {
  return new ErrorApi(estado, mensaje, { campos, campo: Object.keys(campos)[0] });
}

// Valida los datos del alta (creando) o de la edición. Devuelve los valores limpios o lanza 400
// con todos los campos que fallan. En la edición la contraseña es opcional (solo si se restablece).
function validarDatos(cuerpo, { creando }) {
  const campos = {};
  const v = {
    usuario: texto(cuerpo.usuario).toLowerCase(),
    nombre: texto(cuerpo.nombre).replace(/\s+/g, ' '),
    correo: texto(cuerpo.correo).toLowerCase() || null,
    contrasena: typeof cuerpo.contrasena === 'string' ? cuerpo.contrasena : '',
    idTipo: cuerpo.idTipo,
    idSucursal: cuerpo.idSucursal,
  };

  if (!v.usuario) campos.usuario = 'Indica el nombre de usuario.';
  else if (!PATRON_USUARIO.test(v.usuario)) {
    campos.usuario = 'De 3 a 40 caracteres: letras sin tilde, números, punto, guion o guion bajo; empieza con letra.';
  }
  if (!v.nombre) campos.nombre = 'Indica el nombre completo.';
  else if (v.nombre.length > 120) campos.nombre = 'El nombre no puede pasar de 120 caracteres.';
  if (v.correo) {
    if (v.correo.length > 120) campos.correo = 'El correo no puede pasar de 120 caracteres.';
    else if (!PATRON_CORREO.test(v.correo)) campos.correo = 'El correo no tiene un formato válido.';
  }
  if (!idValido(v.idTipo)) campos.idTipo = 'Selecciona el tipo de usuario.';
  if (!idValido(v.idSucursal)) campos.idSucursal = 'Selecciona la sucursal.';
  if (!v.contrasena) {
    if (creando) campos.contrasena = 'Indica la contraseña temporal.';
  } else {
    const problema = problemaContrasena(v.contrasena, campos.usuario ? '' : v.usuario, 'La contraseña temporal');
    if (problema) campos.contrasena = problema;
  }
  if (!creando) {
    v.activo = cuerpo.activo;
    v.desbloquear = cuerpo.desbloquear === true;
    if (typeof v.activo !== 'boolean') campos.activo = 'Indica si el usuario queda activo o inactivo.';
  }

  if (Object.keys(campos).length) throw errorCampos(400, campos);
  return v;
}

// Usuario y correo no se repiten. Lanza 409 con los campos que chocan.
async function revisarRepetidos(c, v, idExcluir = null) {
  const repetidos = {};
  if (await sql.existeUsuario(c, v.usuario, idExcluir)) repetidos.usuario = `El usuario «${v.usuario}» ya existe.`;
  if (v.correo && (await sql.existeCorreo(c, v.correo, idExcluir))) repetidos.correo = 'Ese correo ya lo usa otro usuario.';
  if (Object.keys(repetidos).length) throw errorCampos(409, repetidos, 'Hay datos que ya existen en otro usuario.');
}

// El UNIQUE de tbl_usuarios.usuario saltó porque otro lo guardó al mismo tiempo.
async function conUsuarioUnico(v, fn) {
  try {
    return await fn();
  } catch (err) {
    if (err.code === '23505') throw errorCampos(409, { usuario: `El usuario «${v.usuario}» ya existe.` });
    throw err;
  }
}

// GET /api/usuarios/catalogos  →  { tipos: [{ id, nombre, descripcion }], sucursales: [{ id, codigo, nombre, esPrincipal }] }
export async function catalogos(_req, res) {
  res.json(await sql.listarCatalogos(pool));
}

// GET /api/usuarios/:id  →  { usuario }
export async function obtener(req, res) {
  const id = Number(req.params.id);
  const usuario = Number.isInteger(id) && id > 0 ? await sql.obtenerUsuario(pool, id) : null;
  if (!usuario) throw new ErrorApi(404, 'El usuario no existe.');
  res.json({ usuario });
}

// POST /api/usuarios  { usuario, nombre, correo?, contrasena, idTipo, idSucursal }  →  201 { usuario }
// La contraseña es temporal: el usuario debe cambiarla al primer ingreso.
export async function crear(req, res) {
  const v = validarDatos(req.body ?? {}, { creando: true });

  const usuario = await transaccion(async (c) => {
    await revisarRepetidos(c, v);

    const inactivos = {};
    if (!(await sql.tipoActivo(c, v.idTipo))) inactivos.idTipo = 'El tipo de usuario no existe o está inactivo.';
    if (!(await sql.sucursalActiva(c, v.idSucursal))) inactivos.idSucursal = 'La sucursal no existe o está inactiva.';
    if (Object.keys(inactivos).length) throw errorCampos(400, inactivos);

    const id = await conUsuarioUnico(v, () => sql.crearUsuario(c, { ...v, idActor: req.usuario.id }));
    await sql.registrarBitacora(c, {
      idActor: req.usuario.id,
      idSucursal: req.usuario.idSucursal,
      accion: 'usuario_creado',
      idRegistro: id,
      // Nunca se guarda la contraseña en la bitácora.
      despues: { usuario: v.usuario, nombre: v.nombre, correo: v.correo, idTipo: v.idTipo, idSucursal: v.idSucursal },
      ip: ipCliente(req),
    });
    return sql.obtenerUsuario(c, id);
  });

  res.status(201).json({ usuario });
}

// Datos que se pueden editar, para comparar y para la bitácora.
const EDITABLES = ['usuario', 'nombre', 'correo', 'idTipo', 'idSucursal', 'activo'];
const editables = (o) => Object.fromEntries(EDITABLES.map((k) => [k, k === 'correo' ? o.correo || null : o[k]]));

// PATCH /api/usuarios/:id
//   { usuario, nombre, correo?, idTipo, idSucursal, activo, contrasena?, desbloquear?, original }  →  { usuario }
// original: los datos editables como estaban al abrir la pantalla. Si alguien los cambió mientras tanto
// responde 409 (codigo "modificado", detalles.usuario = datos actuales) para no pisar esos cambios.
// contrasena: si viene, se asigna como temporal nueva (debe cambiarla al ingresar) y se desbloquea.
export async function editar(req, res) {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) throw new ErrorApi(404, 'El usuario no existe.');
  const cuerpo = req.body ?? {};
  const v = validarDatos(cuerpo, { creando: false });
  const esPropio = id === req.usuario.id;

  const usuario = await transaccion(async (c) => {
    const actual = await sql.bloquearParaEditar(c, id);
    if (!actual) throw new ErrorApi(404, 'El usuario no existe.');
    const antes = editables(actual);

    if (cuerpo.original && JSON.stringify(editables(cuerpo.original)) !== JSON.stringify(antes)) {
      throw new ErrorApi(409, 'Otra persona modificó este usuario mientras lo editabas. Carga los datos actuales y vuelve a hacer tus cambios.', {
        codigo: 'modificado',
        usuario: await sql.obtenerUsuario(c, id),
      });
    }

    // Sobre uno mismo: no quitarse el acceso ni los permisos. La contraseña propia se cambia en su pantalla.
    if (esPropio) {
      const propios = {};
      if (!v.activo) propios.activo = 'No puedes desactivar tu propio usuario.';
      if (v.idTipo !== actual.idTipo) propios.idTipo = 'No puedes cambiar tu propio tipo de usuario.';
      if (v.contrasena) propios.contrasena = 'Tu propia contraseña se cambia desde «Cambiar contraseña».';
      if (Object.keys(propios).length) throw errorCampos(400, propios);
    }

    await revisarRepetidos(c, v, id);

    // El tipo y la sucursal deben estar activos solo si se cambian (los actuales pueden haberse desactivado).
    const inactivos = {};
    if (v.idTipo !== actual.idTipo && !(await sql.tipoActivo(c, v.idTipo))) {
      inactivos.idTipo = 'El tipo de usuario no existe o está inactivo.';
    }
    if (v.idSucursal !== actual.idSucursal && !(await sql.sucursalActiva(c, v.idSucursal))) {
      inactivos.idSucursal = 'La sucursal no existe o está inactiva.';
    }
    if (Object.keys(inactivos).length) throw errorCampos(400, inactivos);

    const despues = editables(v);
    const cambiados = EDITABLES.filter((k) => antes[k] !== despues[k]);
    if (cambiados.length) {
      await conUsuarioUnico(v, () => sql.guardarUsuario(c, { id, ...v, idActor: req.usuario.id }));
      if (v.idSucursal !== actual.idSucursal) await sql.cambiarSucursalAutorizada(c, id, actual.idSucursal, v.idSucursal);
    }
    const desbloqueado = !v.contrasena && v.desbloquear && actual.bloqueado;
    if (v.contrasena) await sql.restablecerContrasena(c, id, v.contrasena);
    else if (desbloqueado) await sql.desbloquear(c, id);

    if (cambiados.length || v.contrasena || desbloqueado) {
      await sql.registrarBitacora(c, {
        idActor: req.usuario.id,
        idSucursal: req.usuario.idSucursal,
        accion: 'usuario_editado',
        idRegistro: id,
        antes: Object.fromEntries(cambiados.map((k) => [k, antes[k]])),
        // Nunca se guarda la contraseña: solo que se restableció.
        despues: {
          ...Object.fromEntries(cambiados.map((k) => [k, despues[k]])),
          ...(v.contrasena && { contrasenaRestablecida: true }),
          ...(desbloqueado && { desbloqueado: true }),
        },
        ip: ipCliente(req),
      });
    }
    return sql.obtenerUsuario(c, id);
  });

  res.json({ usuario });
}

// GET /api/usuarios/:id/permisos  →  { heredados: [...], adicionales: [...] }
// heredados: permisos activos de su tipo de usuario. adicionales: asignados solo a él (con vigencia).
export async function permisos(req, res) {
  const id = Number(req.params.id);
  const existe = Number.isInteger(id) && id > 0 && (await sql.obtenerUsuario(pool, id));
  if (!existe) throw new ErrorApi(404, 'El usuario no existe.');
  res.json(await sql.listarPermisosUsuario(pool, id));
}

// POST /api/usuarios/:id/permisos  { idPermiso, motivo, venceEn? }  →  201 { heredados, adicionales }
// Asigna un permiso adicional al usuario. motivo es obligatorio (queda como respaldo de por qué se dio).
// venceEn: fecha y hora ISO en el futuro; sin ella el permiso no vence.
// No se asigna si ya lo tiene por su tipo o como adicional vigente, ni a uno mismo.
export async function agregarPermiso(req, res) {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) throw new ErrorApi(404, 'El usuario no existe.');
  if (id === req.usuario.id) {
    throw new ErrorApi(400, 'No puedes asignarte permisos adicionales a ti mismo.', { codigo: 'propio_usuario' });
  }

  const cuerpo = req.body ?? {};
  const campos = {};
  const v = { idPermiso: cuerpo.idPermiso, motivo: texto(cuerpo.motivo).replace(/\s+/g, ' '), venceEn: null };
  if (!idValido(v.idPermiso)) campos.idPermiso = 'Selecciona el permiso.';
  if (!v.motivo) campos.motivo = 'Indica el motivo por el que se le da este permiso.';
  else if (v.motivo.length > 200) campos.motivo = 'El motivo no puede pasar de 200 caracteres.';
  if (cuerpo.venceEn != null && cuerpo.venceEn !== '') {
    const fecha = typeof cuerpo.venceEn === 'string' ? new Date(cuerpo.venceEn) : null;
    if (!fecha || Number.isNaN(fecha.getTime())) campos.venceEn = 'La fecha de vencimiento no es válida.';
    else if (fecha <= new Date()) campos.venceEn = 'La fecha de vencimiento debe ser futura.';
    else v.venceEn = fecha.toISOString();
  }
  if (Object.keys(campos).length) throw errorCampos(400, campos);

  const permisos = await transaccion(async (c) => {
    if (!(await sql.bloquearUsuario(c, id))) throw new ErrorApi(404, 'El usuario no existe.');
    const permiso = await sql.revisarPermisoAdicional(c, id, v.idPermiso);
    if (!permiso || !permiso.activo) throw errorCampos(400, { idPermiso: 'El permiso no existe o está inactivo.' });
    if (permiso.heredado) {
      throw errorCampos(409, { idPermiso: `Ya tiene «${permiso.nombre}» por su tipo de usuario.` }, 'Ya tiene ese permiso.');
    }
    if (permiso.adicional?.vigente) {
      throw errorCampos(409, { idPermiso: `Ya tiene «${permiso.nombre}» como permiso adicional.` }, 'Ya tiene ese permiso.');
    }

    await sql.asignarPermisoAdicional(c, { idUsuario: id, ...v, idActor: req.usuario.id });
    await sql.registrarBitacora(c, {
      idActor: req.usuario.id,
      idSucursal: req.usuario.idSucursal,
      accion: 'permiso_adicional_asignado',
      idRegistro: id,
      despues: { idPermiso: permiso.id, codigo: permiso.codigo, motivo: v.motivo, venceEn: v.venceEn },
      ip: ipCliente(req),
    });
    return sql.listarPermisosUsuario(c, id);
  });

  res.status(201).json(permisos);
}

// DELETE /api/usuarios/:id/permisos/:idPermiso  →  { heredados, adicionales }
// Retira un permiso adicional (vigente o vencido). Los heredados de su tipo no se retiran aquí:
// se cambian en la pantalla de Permisos o cambiando su tipo. No se aplica sobre uno mismo.
export async function retirarPermiso(req, res) {
  const id = Number(req.params.id);
  const idPermiso = Number(req.params.idPermiso);
  if (!idValido(id)) throw new ErrorApi(404, 'El usuario no existe.');
  if (!idValido(idPermiso)) throw new ErrorApi(404, 'El usuario no tiene ese permiso adicional.');
  if (id === req.usuario.id) {
    throw new ErrorApi(400, 'No puedes retirarte permisos adicionales a ti mismo.', { codigo: 'propio_usuario' });
  }

  const permisos = await transaccion(async (c) => {
    if (!(await sql.bloquearUsuario(c, id))) throw new ErrorApi(404, 'El usuario no existe.');
    const retirado = await sql.retirarPermisoAdicional(c, id, idPermiso);
    // Otra persona pudo retirarlo antes: se responde con los permisos actuales para refrescar la pantalla.
    if (!retirado) {
      throw new ErrorApi(404, 'El usuario ya no tiene ese permiso adicional.', {
        codigo: 'no_asignado',
        permisos: await sql.listarPermisosUsuario(c, id),
      });
    }
    await sql.registrarBitacora(c, {
      idActor: req.usuario.id,
      idSucursal: req.usuario.idSucursal,
      accion: 'permiso_adicional_retirado',
      idRegistro: id,
      antes: retirado,
      ip: ipCliente(req),
    });
    return sql.listarPermisosUsuario(c, id);
  });

  res.json(permisos);
}
