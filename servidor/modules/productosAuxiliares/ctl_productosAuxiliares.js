import { pool, transaccion } from '../../db/bd_conexion.js';
import { ErrorApi } from '../../utils/utl_errores.js';
import { ipCliente } from '../../utils/utl_peticion.js';
import * as sql from './sql_productosAuxiliares.js';

// Categorías, marcas y unidades de medida de los productos. Los impuestos solo se consultan
// (los fija la ley y los usan los cálculos de ventas).
//
// Reglas:
//   - No se borran: se desactivan. Un registro inactivo no se ofrece al crear o editar productos,
//     pero los productos que ya lo tienen lo conservan.
//   - No se desactiva mientras lo usen productos activos (ni una categoría con subcategorías activas).
//   - Categorías de dos niveles como máximo: una subcategoría cuelga de una categoría principal activa,
//     y una categoría con subcategorías no puede pasar a ser subcategoría.
//   - Una unidad que ya usa algún producto no cambia «permite decimales» (las existencias y los
//     documentos ya registrados dependen de ello).

const ETIQUETAS = {
  categorias: { uno: 'categoría', articulo: 'La categoría', accion: 'categoria' },
  marcas: { uno: 'marca', articulo: 'La marca', accion: 'marca' },
  unidades: { uno: 'unidad', articulo: 'La unidad', accion: 'unidad' },
};

const PATRON_CODIGO_UNIDAD = /^[A-Z0-9]{1,10}$/;

const texto = (v) => (typeof v === 'string' ? v.trim().replace(/\s+/g, ' ') : '');
const plural = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;

function errorCampos(estado, campos, mensaje = 'Revisa los campos marcados.') {
  return new ErrorApi(estado, mensaje, { campos, campo: Object.keys(campos)[0] });
}

function leerTipo(valor) {
  if (!Object.hasOwn(sql.TIPOS, valor)) throw new ErrorApi(404, 'No existe ese tipo de dato.');
  return valor;
}

function leerId(valor, tipo) {
  const id = Number(valor);
  if (!Number.isInteger(id) || id <= 0) throw new ErrorApi(404, `${ETIQUETAS[tipo].articulo} no existe.`);
  return id;
}

// Datos que se comparan para saber si cambió algo (y si otro lo modificó mientras se editaba).
function editables(tipo, o) {
  if (tipo === 'categorias') return { nombre: String(o.nombre ?? ''), idCategoriaPadre: o.idCategoriaPadre ?? null, activo: o.activo };
  if (tipo === 'marcas') return { nombre: String(o.nombre ?? ''), activo: o.activo };
  return { codigo: String(o.codigo ?? ''), nombre: String(o.nombre ?? ''), permiteDecimales: o.permiteDecimales, activo: o.activo };
}

// Valida el cuerpo. Devuelve los valores limpios o lanza 400 con cada campo que falla.
function validar(tipo, cuerpo, { creando }) {
  const campos = {};
  const v = { nombre: texto(cuerpo.nombre), activo: creando ? true : cuerpo.activo };
  const largo = tipo === 'unidades' ? 40 : 80;
  if (!v.nombre) campos.nombre = `Indica el nombre de la ${ETIQUETAS[tipo].uno}.`;
  else if (v.nombre.length > largo) campos.nombre = `El nombre no puede pasar de ${largo} caracteres.`;

  if (tipo === 'categorias') {
    const padre = cuerpo.idCategoriaPadre;
    v.idCategoriaPadre = padre === null || padre === undefined || padre === '' ? null : Number(padre);
    if (v.idCategoriaPadre !== null && (!Number.isInteger(v.idCategoriaPadre) || v.idCategoriaPadre <= 0)) {
      campos.idCategoriaPadre = 'Elige una categoría principal de la lista.';
    }
  }
  if (tipo === 'unidades') {
    v.codigo = texto(cuerpo.codigo).toUpperCase();
    v.permiteDecimales = cuerpo.permiteDecimales ?? false;
    if (!v.codigo) campos.codigo = 'Indica el código de la unidad.';
    else if (!PATRON_CODIGO_UNIDAD.test(v.codigo)) campos.codigo = 'De 1 a 10 letras sin tilde o números (ej. LB, KG, DOC).';
    if (typeof v.permiteDecimales !== 'boolean') campos.permiteDecimales = 'Indica si la unidad permite decimales.';
  }
  if (typeof v.activo !== 'boolean') campos.activo = 'Indica si queda activo o inactivo.';
  if (Object.keys(campos).length) throw errorCampos(400, campos);
  return v;
}

// Reglas que dependen de los datos guardados. actual = null al crear.
async function revisarReglas(c, tipo, v, actual) {
  const campos = {};
  const desactivando = actual ? actual.activo && !v.activo : false;

  if (tipo === 'categorias') {
    if (v.idCategoriaPadre !== null) {
      const padre = await sql.obtener(c, 'categorias', v.idCategoriaPadre);
      if (!padre) campos.idCategoriaPadre = 'La categoría principal elegida no existe.';
      else if (actual && padre.id === actual.id) campos.idCategoriaPadre = 'Una categoría no puede ser subcategoría de sí misma.';
      else if (padre.idCategoriaPadre !== null) {
        campos.idCategoriaPadre = `«${padre.nombre}» ya es una subcategoría: elige una categoría principal.`;
      } else if (!padre.activo && (!actual || actual.idCategoriaPadre !== padre.id || v.activo)) {
        campos.idCategoriaPadre = `«${padre.nombre}» está inactiva: actívala primero o elige otra.`;
      } else if (actual && actual.subcategoriasTotal > 0) {
        campos.idCategoriaPadre = `Tiene ${plural(actual.subcategoriasTotal, 'subcategoría', 'subcategorías')}: no puede pasar a ser subcategoría.`;
      }
    }
    if (desactivando && actual.subcategorias > 0) {
      campos.activo = `Tiene ${plural(actual.subcategorias, 'subcategoría activa', 'subcategorías activas')}: desactívalas o muévelas antes.`;
    }
  }

  if (tipo === 'unidades' && actual && actual.permiteDecimales !== v.permiteDecimales && actual.productosTotal > 0) {
    campos.permiteDecimales =
      `La usan ${plural(actual.productosTotal, 'producto', 'productos')}: no se puede cambiar si permite decimales. ` +
      'Crea otra unidad si la necesitas.';
  }

  if (desactivando && !campos.activo && actual.productos > 0) {
    campos.activo = `La usan ${plural(actual.productos, 'producto activo', 'productos activos')}: cámbialos de ${ETIQUETAS[tipo].uno} o desactívalos antes.`;
  }
  if (Object.keys(campos).length) throw errorCampos(400, campos);
}

async function revisarRepetidos(c, tipo, v, idExcluir = null) {
  const r = await sql.buscarRepetidos(c, tipo, v, idExcluir);
  const campos = {};
  if (r.nombre) {
    campos.nombre =
      tipo === 'categorias' && v.idCategoriaPadre !== null
        ? 'Ya existe una subcategoría con ese nombre en esa categoría.'
        : `Ya existe una ${ETIQUETAS[tipo].uno} con ese nombre.`;
  }
  if (r.codigo) campos.codigo = `La unidad «${r.codigo}» ya usa el código ${v.codigo}.`;
  if (Object.keys(campos).length) throw errorCampos(409, campos, `Hay datos que ya usa otra ${ETIQUETAS[tipo].uno}.`);
}

// GET /api/productos-auxiliares  →  { categorias, marcas, unidades, impuestos }
export async function listar(_req, res) {
  res.json(await sql.listarTodo(pool));
}

// POST /api/productos-auxiliares/:tipo  (categorias | marcas | unidades)
//   categorias: { nombre, idCategoriaPadre? }   marcas: { nombre }   unidades: { codigo, nombre, permiteDecimales }
//   →  201 { registro, ...todas las listas }
export async function crear(req, res) {
  const tipo = leerTipo(req.params.tipo);
  const v = validar(tipo, req.body ?? {}, { creando: true });
  const idActor = req.usuario.id;
  const { tabla } = sql.TIPOS[tipo];

  const registro = await transaccion(async (c) => {
    await c.query(`LOCK TABLE ${tabla} IN SHARE ROW EXCLUSIVE MODE`); // nombres únicos sin carreras
    await revisarReglas(c, tipo, v, null);
    await revisarRepetidos(c, tipo, v);
    const id = await sql.crear(c, tipo, v, idActor);
    await sql.registrarBitacora(c, {
      idActor,
      idSucursal: req.usuario.idSucursal,
      accion: `${ETIQUETAS[tipo].accion}_creada`,
      tabla,
      idRegistro: id,
      despues: v,
      ip: ipCliente(req),
    });
    return sql.obtener(c, tipo, id);
  });

  res.status(201).json({ registro, ...(await sql.listarTodo(pool)) });
}

// PATCH /api/productos-auxiliares/:tipo/:id  { ...los mismos datos, activo, original }
//   →  { registro, ...todas las listas }
// original: los datos como estaban al abrir la ventana; si otro los cambió responde 409
// (codigo "modificado", detalles.registro = datos actuales).
export async function editar(req, res) {
  const tipo = leerTipo(req.params.tipo);
  const id = leerId(req.params.id, tipo);
  const cuerpo = req.body ?? {};
  const v = validar(tipo, cuerpo, { creando: false });
  const idActor = req.usuario.id;
  const { tabla } = sql.TIPOS[tipo];

  const registro = await transaccion(async (c) => {
    await c.query(`LOCK TABLE ${tabla} IN SHARE ROW EXCLUSIVE MODE`);
    const actual = await sql.bloquear(c, tipo, id);
    if (!actual) throw new ErrorApi(404, `${ETIQUETAS[tipo].articulo} no existe.`);
    const antes = editables(tipo, actual);

    if (cuerpo.original && JSON.stringify(editables(tipo, cuerpo.original)) !== JSON.stringify(antes)) {
      throw new ErrorApi(
        409,
        `Otra persona modificó esta ${ETIQUETAS[tipo].uno} mientras la editabas. Revisa los datos actuales y vuelve a hacer tus cambios.`,
        { codigo: 'modificado', registro: actual },
      );
    }

    await revisarReglas(c, tipo, v, actual);
    await revisarRepetidos(c, tipo, v, id);

    const despues = editables(tipo, v);
    const cambiados = Object.keys(antes).filter((k) => antes[k] !== despues[k]);
    if (cambiados.length) {
      await sql.guardar(c, tipo, id, v, idActor);
      await sql.registrarBitacora(c, {
        idActor,
        idSucursal: req.usuario.idSucursal,
        accion: `${ETIQUETAS[tipo].accion}_editada`,
        tabla,
        idRegistro: id,
        antes: Object.fromEntries(cambiados.map((k) => [k, antes[k]])),
        despues: Object.fromEntries(cambiados.map((k) => [k, despues[k]])),
        ip: ipCliente(req),
      });
    }
    return sql.obtener(c, tipo, id);
  });

  res.json({ registro, ...(await sql.listarTodo(pool)) });
}
