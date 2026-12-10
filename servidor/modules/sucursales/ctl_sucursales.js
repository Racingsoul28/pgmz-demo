import { pool, transaccion } from '../../db/bd_conexion.js';
import { ErrorApi } from '../../utils/utl_errores.js';
import { ipCliente } from '../../utils/utl_peticion.js';
import * as sql from './sql_sucursales.js';

// Departamentos de Honduras (lista cerrada del campo «Departamento»).
export const DEPARTAMENTOS = [
  'Atlántida', 'Choluteca', 'Colón', 'Comayagua', 'Copán', 'Cortés', 'El Paraíso', 'Francisco Morazán',
  'Gracias a Dios', 'Intibucá', 'Islas de la Bahía', 'La Paz', 'Lempira', 'Ocotepeque', 'Olancho',
  'Santa Bárbara', 'Valle', 'Yoro',
];

const PATRON_CODIGO = /^[A-Z0-9_-]{2,10}$/;
const PATRON_ESTABLECIMIENTO = /^\d{3}$/;
const PATRON_TELEFONO = /^[0-9+()\- ]+$/;
const PATRON_CORREO = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Datos que se comparan para saber si cambió algo (y si otro la modificó mientras se editaba).
const CAMPOS = ['codigo', 'nombre', 'codigoEstablecimiento', 'direccion', 'municipio', 'departamento', 'telefono', 'correo', 'esPrincipal', 'activo'];
const editables = (o) => Object.fromEntries(CAMPOS.map((k) => [k, typeof o[k] === 'boolean' ? o[k] : String(o[k] ?? '')]));

const texto = (v) => (typeof v === 'string' ? v.trim().replace(/\s+/g, ' ') : '');

function errorCampos(estado, campos, mensaje = 'Revisa los campos marcados.') {
  return new ErrorApi(estado, mensaje, { campos, campo: Object.keys(campos)[0] });
}

// Valida el cuerpo de crear o editar. Devuelve los valores limpios o lanza 400 con cada campo que falla.
function validar(cuerpo, { creando }) {
  const v = {
    codigo: texto(cuerpo.codigo).toUpperCase(),
    nombre: texto(cuerpo.nombre),
    codigoEstablecimiento: texto(cuerpo.codigoEstablecimiento),
    direccion: typeof cuerpo.direccion === 'string' ? cuerpo.direccion.trim() : '',
    municipio: texto(cuerpo.municipio),
    departamento: texto(cuerpo.departamento),
    telefono: texto(cuerpo.telefono),
    correo: texto(cuerpo.correo).toLowerCase(),
    esPrincipal: cuerpo.esPrincipal ?? false,
    activo: creando ? true : cuerpo.activo,
  };
  const campos = {};
  if (!v.codigo) campos.codigo = 'Indica el código de la sucursal.';
  else if (!PATRON_CODIGO.test(v.codigo)) campos.codigo = 'De 2 a 10 letras sin tilde, números, guion o guion bajo (ej. SUC02).';
  if (!v.nombre) campos.nombre = 'Indica el nombre de la sucursal.';
  else if (v.nombre.length > 120) campos.nombre = 'El nombre no puede pasar de 120 caracteres.';
  if (!v.codigoEstablecimiento) campos.codigoEstablecimiento = 'Indica el código de establecimiento del SAR.';
  else if (!PATRON_ESTABLECIMIENTO.test(v.codigoEstablecimiento)) {
    campos.codigoEstablecimiento = 'Son 3 dígitos, por ejemplo 001.';
  }
  if (v.direccion.length > 300) campos.direccion = 'La dirección no puede pasar de 300 caracteres.';
  if (v.municipio.length > 60) campos.municipio = 'El municipio no puede pasar de 60 caracteres.';
  if (v.departamento && !DEPARTAMENTOS.includes(v.departamento)) campos.departamento = 'Elige un departamento de la lista.';
  if (v.telefono && (v.telefono.length > 30 || !PATRON_TELEFONO.test(v.telefono))) {
    campos.telefono = 'Solo números, espacios, guiones, paréntesis y «+» (máx. 30).';
  }
  if (v.correo && (v.correo.length > 120 || !PATRON_CORREO.test(v.correo))) {
    campos.correo = 'Escribe un correo válido, por ejemplo tienda@correo.com.';
  }
  if (typeof v.esPrincipal !== 'boolean') campos.esPrincipal = 'Indica si es la sucursal principal.';
  if (typeof v.activo !== 'boolean') campos.activo = 'Indica si la sucursal queda activa o inactiva.';
  if (Object.keys(campos).length) throw errorCampos(400, campos);
  return v;
}

async function revisarRepetidos(c, v, idExcluir = null) {
  const r = await sql.buscarRepetidos(c, v, idExcluir);
  const campos = {};
  if (r.codigo) campos.codigo = `La sucursal «${r.codigo}» ya usa el código ${v.codigo}.`;
  if (r.nombre) campos.nombre = 'Ya existe una sucursal con ese nombre.';
  if (r.codigoEstablecimiento) {
    campos.codigoEstablecimiento = `La sucursal «${r.codigoEstablecimiento}» ya usa el establecimiento ${v.codigoEstablecimiento}.`;
  }
  if (Object.keys(campos).length) throw errorCampos(409, campos, 'Hay datos que ya usa otra sucursal.');
}

// Detalle para la pantalla de edición: la sucursal con sus usuarios y cajas.
async function detalle(c, id) {
  const sucursal = await sql.obtenerSucursal(c, id);
  if (!sucursal) return null;
  const [usuarios, cajas] = await Promise.all([sql.usuariosDeSucursal(c, id), sql.cajasDeSucursal(c, id)]);
  return { ...sucursal, listaUsuarios: usuarios, listaCajas: cajas };
}

const leerId = (v) => {
  const id = Number(v);
  if (!Number.isInteger(id) || id <= 0) throw new ErrorApi(404, 'La sucursal no existe.');
  return id;
};

// GET /api/sucursales  →  { sucursales: [...], departamentos: [...] }
export async function listar(_req, res) {
  res.json({ sucursales: await sql.listarSucursales(pool), departamentos: DEPARTAMENTOS });
}

// GET /api/sucursales/:id  →  { sucursal: { ..., listaUsuarios, listaCajas }, departamentos }
export async function obtener(req, res) {
  const sucursal = await detalle(pool, leerId(req.params.id));
  if (!sucursal) throw new ErrorApi(404, 'La sucursal no existe.');
  res.json({ sucursal, departamentos: DEPARTAMENTOS });
}

// POST /api/sucursales  { codigo, nombre, codigoEstablecimiento, direccion?, municipio?, departamento?,
//                         telefono?, correo?, esPrincipal? }  →  201 { sucursal }
// Si se marca como principal, la que lo era deja de serlo.
export async function crear(req, res) {
  const v = validar(req.body ?? {}, { creando: true });
  const idActor = req.usuario.id;

  const sucursal = await transaccion(async (c) => {
    await c.query('LOCK TABLE tbl_sucursales IN SHARE ROW EXCLUSIVE MODE'); // códigos únicos sin carreras
    await revisarRepetidos(c, v);
    const anterior = v.esPrincipal ? await sql.quitarPrincipal(c, { idExcluir: null, idActor }) : null;
    const id = await sql.crearSucursal(c, v, idActor);
    await sql.registrarBitacora(c, {
      idActor,
      idSucursal: req.usuario.idSucursal,
      accion: 'sucursal_creada',
      idRegistro: id,
      despues: { ...v, ...(anterior && { principalAnterior: anterior.id }) },
      ip: ipCliente(req),
    });
    return detalle(c, id);
  });

  res.status(201).json({ sucursal });
}

// PATCH /api/sucursales/:id  { ...los mismos datos, activo, original }  →  { sucursal }
// original: los datos como estaban al abrir la pantalla; si otro los cambió responde 409
// (codigo "modificado", detalles.sucursal = datos actuales).
// Reglas: siempre hay una principal (se cambia marcando otra), la principal no se desactiva y una
// sucursal con usuarios activos asignados tampoco. Al desactivarla se cierran sus sesiones abiertas.
export async function editar(req, res) {
  const id = leerId(req.params.id);
  const cuerpo = req.body ?? {};
  const v = validar(cuerpo, { creando: false });
  const idActor = req.usuario.id;

  const sucursal = await transaccion(async (c) => {
    await c.query('LOCK TABLE tbl_sucursales IN SHARE ROW EXCLUSIVE MODE');
    const actual = await sql.bloquearSucursal(c, id);
    if (!actual) throw new ErrorApi(404, 'La sucursal no existe.');
    const antes = editables(actual);

    if (cuerpo.original && JSON.stringify(editables(cuerpo.original)) !== JSON.stringify(antes)) {
      throw new ErrorApi(
        409,
        'Otra persona modificó esta sucursal mientras la editabas. Carga los datos actuales y vuelve a hacer tus cambios.',
        { codigo: 'modificado', sucursal: await detalle(c, id) },
      );
    }

    const reglas = {};
    if (actual.esPrincipal && !v.esPrincipal) {
      reglas.esPrincipal = 'Siempre debe haber una sucursal principal: para quitarle la marca, marca otra sucursal como principal.';
    }
    if (!v.activo) {
      if (v.esPrincipal) reglas.activo = 'La sucursal principal no se puede desactivar.';
      else if (actual.activo && actual.usuarios > 0) {
        reglas.activo =
          `Tiene ${actual.usuarios === 1 ? '1 usuario activo asignado' : `${actual.usuarios} usuarios activos asignados`}: ` +
          'cámbialos de sucursal o desactívalos antes de desactivarla.';
      } else if (actual.activo && id === req.sesion.idSucursal) {
        reglas.activo = 'No puedes desactivar la sucursal en la que tienes la sesión abierta.';
      }
    }
    if (Object.keys(reglas).length) throw errorCampos(400, reglas);

    await revisarRepetidos(c, v, id);

    const despues = editables(v);
    const cambiados = Object.keys(antes).filter((k) => antes[k] !== despues[k]);
    if (cambiados.length) {
      const anterior = v.esPrincipal && !actual.esPrincipal ? await sql.quitarPrincipal(c, { idExcluir: id, idActor }) : null;
      await sql.guardarSucursal(c, id, v, idActor);
      const sesionesCerradas = actual.activo && !v.activo ? await sql.cerrarSesionesDeSucursal(c, id) : 0;
      await sql.registrarBitacora(c, {
        idActor,
        idSucursal: req.usuario.idSucursal,
        accion: 'sucursal_editada',
        idRegistro: id,
        antes: Object.fromEntries(cambiados.map((k) => [k, antes[k]])),
        despues: {
          ...Object.fromEntries(cambiados.map((k) => [k, despues[k]])),
          ...(anterior && { principalAnterior: anterior.id }),
          ...(sesionesCerradas && { sesionesCerradas }),
        },
        ip: ipCliente(req),
      });
    }
    return detalle(c, id);
  });

  res.json({ sucursal });
}
