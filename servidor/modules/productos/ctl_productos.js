import { pool, transaccion } from '../../db/bd_conexion.js';
import { ErrorApi } from '../../utils/utl_errores.js';
import { ipCliente } from '../../utils/utl_peticion.js';
import * as sql from './sql_productos.js';
import { validarCodigoBarras, validarFactor, validarPrecio, validarProducto } from './val_productos.js';

// Productos y sus códigos de barras.
// Reglas:
//   - El código interno lo genera el sistema (P00001, P00002…) y no cambia.
//   - Al crear se puede registrar el precio de la sucursal de la sesión (requiere productos.precios).
//   - La categoría, marca, unidad e impuesto elegidos deben estar activos (salvo que el producto ya
//     los tuviera y no se cambien).
//   - Con movimientos de inventario ya no cambian la unidad ni el control de existencias o caducidad.
//   - No se desactiva un producto con existencias distintas de cero en alguna sucursal.
//   - Un código de barras pertenece a un solo producto; un producto tiene a lo sumo un código principal.

const POR_PAGINA = 50;
const MAX_POR_PAGINA = 200;

const plural = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;
const cantidad = (n) => new Intl.NumberFormat('es-HN', { maximumFractionDigits: 3 }).format(n);

function errorCampos(estado, campos, mensaje = 'Revisa los campos marcados.') {
  return new ErrorApi(estado, mensaje, { campos, campo: Object.keys(campos)[0] });
}

const leerId = (v, mensaje = 'El producto no existe.') => {
  const id = Number(v);
  if (!Number.isInteger(id) || id <= 0) throw new ErrorApi(404, mensaje);
  return id;
};

// Datos que se comparan para saber si cambió algo (y si otro lo modificó mientras se editaba).
const CAMPOS = [
  'nombre', 'descripcion', 'presentacion', 'idCategoria', 'idMarca', 'idUnidad', 'idImpuesto',
  'controlaExistencia', 'controlaCaducidad', 'diasAlertaCaducidad', 'stockMinimoBase', 'activo',
];
const editables = (o) =>
  Object.fromEntries(
    CAMPOS.map((k) => {
      const v = o[k];
      if (typeof v === 'boolean') return [k, v];
      if (v === null || v === undefined || v === '') return [k, null];
      return [k, typeof v === 'number' ? v : String(v)];
    }),
  );
// Para comparar números que llegan como texto ("2") con los guardados (2).
const normal = (o) => JSON.stringify(Object.fromEntries(Object.entries(o).map(([k, v]) => [k, typeof v === 'string' && /^-?\d+(\.\d+)?$/.test(v) && k !== 'nombre' ? Number(v) : v])));

// Detalle para la pantalla de edición.
async function detalle(c, id, idSucursal) {
  const producto = await sql.obtenerProducto(c, id, idSucursal);
  if (!producto) return null;
  const [codigos, precios, historial, existencias, proveedores, movimientos] = await Promise.all([
    sql.codigosDeProducto(c, id),
    sql.preciosDeProducto(c, id),
    sql.historialPrecios(c, id),
    sql.existenciasDeProducto(c, id),
    sql.proveedoresDeProducto(c, id),
    sql.contarMovimientos(c, id),
  ]);
  return {
    ...producto,
    listaCodigos: codigos,
    listaPrecios: precios,
    historialPrecios: historial,
    listaExistencias: existencias,
    listaProveedores: proveedores,
    movimientos,
  };
}

// Revisa que las opciones elegidas existan y estén activas. actual = producto guardado (al editar).
async function revisarOpciones(c, v, actual, campos) {
  const o = await sql.opcionesElegidas(c, v);
  const revisar = (campo, dato, nombre, idActual) => {
    if (v[campo] === null) return;
    if (!dato) campos[campo] = `La ${nombre} elegida no existe.`;
    else if (!dato.activo && idActual !== v[campo]) campos[campo] = `La ${nombre} «${dato.nombre}» está inactiva: elige otra.`;
  };
  revisar('idCategoria', o.categoria, 'categoría', actual?.idCategoria);
  revisar('idMarca', o.marca, 'marca', actual?.idMarca);
  revisar('idUnidad', o.unidad, 'unidad', actual?.idUnidad);
  if (v.idImpuesto !== null && !o.impuesto) campos.idImpuesto = 'El impuesto elegido no existe.';
  else if (o.impuesto && !o.impuesto.activo && actual?.idImpuesto !== v.idImpuesto) campos.idImpuesto = `El impuesto «${o.impuesto.nombre}» está inactivo.`;
  if (o.unidad && !o.unidad.permiteDecimales && !campos.stockMinimoBase && !Number.isInteger(v.stockMinimoBase)) {
    campos.stockMinimoBase = `La unidad «${o.unidad.nombre}» no permite decimales: usa un número entero.`;
  }
  return o;
}

// GET /api/productos?buscar=&categoria=&marca=&estado=activos|inactivos|todos&pagina=1&porPagina=50
//   →  { productos, total, pagina, porPagina, totales: { total, activos } }
// Precio y existencia son los de la sucursal de la sesión.
export async function listar(req, res) {
  const q = req.query;
  const pagina = Math.max(1, Number.parseInt(q.pagina, 10) || 1);
  const porPagina = Math.min(MAX_POR_PAGINA, Math.max(1, Number.parseInt(q.porPagina, 10) || POR_PAGINA));
  const id = (v) => {
    const n = Number(v);
    return Number.isInteger(n) && n > 0 ? n : null;
  };
  const estado = ['activos', 'inactivos', 'todos'].includes(q.estado) ? q.estado : 'activos';
  const buscar = typeof q.buscar === 'string' ? q.buscar.trim().slice(0, 80) : '';

  const [{ productos, total }, totales] = await Promise.all([
    sql.listarProductos(pool, {
      idSucursal: req.sesion.idSucursal,
      buscar,
      idCategoria: id(q.categoria),
      idMarca: id(q.marca),
      estado,
      limite: porPagina,
      desplazamiento: (pagina - 1) * porPagina,
    }),
    sql.totalProductos(pool),
  ]);
  res.json({ productos, total, pagina, porPagina, totales });
}

// GET /api/productos/:id  →  { producto: { ..., listaCodigos, listaPrecios, historialPrecios,
//                                           listaExistencias, listaProveedores, movimientos } }
export async function obtener(req, res) {
  const producto = await detalle(pool, leerId(req.params.id), req.sesion.idSucursal);
  if (!producto) throw new ErrorApi(404, 'El producto no existe.');
  res.json({ producto });
}

// POST /api/productos  { nombre, presentacion?, descripcion?, idCategoria, idMarca?, idUnidad, idImpuesto,
//                        controlaExistencia?, controlaCaducidad?, diasAlertaCaducidad?, stockMinimoBase?,
//                        codigoBarras?, precio? }  →  201 { producto }
// El precio es el de la sucursal de la sesión y requiere productos.precios.
export async function crear(req, res) {
  const cuerpo = req.body ?? {};
  const { v, campos } = validarProducto(cuerpo, { creando: true });
  const conPrecio = cuerpo.precio !== undefined && cuerpo.precio !== null && cuerpo.precio !== '';
  if (conPrecio && !req.usuario.permisos.has('productos.precios')) {
    throw new ErrorApi(403, 'No tienes permiso para registrar precios.', { codigo: 'sin_permiso', permisos: ['productos.precios'] });
  }
  const precio = conPrecio ? validarPrecio(cuerpo.precio) : null;
  if (precio?.error) campos.precio = precio.error;
  const codigo = cuerpo.codigoBarras ? validarCodigoBarras(cuerpo.codigoBarras) : null;
  if (codigo?.error) campos.codigoBarras = codigo.error;
  if (Object.keys(campos).length) throw errorCampos(400, campos);

  const idActor = req.usuario.id;
  const idSucursal = req.sesion.idSucursal;
  const producto = await transaccion(async (c) => {
    await c.query('LOCK TABLE tbl_productos IN SHARE ROW EXCLUSIVE MODE'); // códigos internos sin carreras
    const reglas = {};
    await revisarOpciones(c, v, null, reglas);
    if (codigo) {
      const dueno = await sql.duenoCodigoBarras(c, codigo.codigoBarras);
      if (dueno) reglas.codigoBarras = `Ese código ya es del producto «${dueno.nombre}».`;
    }
    if (Object.keys(reglas).length) throw errorCampos(reglas.codigoBarras && Object.keys(reglas).length === 1 ? 409 : 400, reglas);

    const codigoInterno = await sql.siguienteCodigo(c);
    const id = await sql.crearProducto(c, codigoInterno, v, idActor);
    if (codigo) await sql.agregarCodigo(c, id, { codigoBarras: codigo.codigoBarras, factor: 1, esPrincipal: true });
    if (precio) await sql.registrarPrecio(c, { idProducto: id, idSucursal, precio: precio.precio, idActor });
    await sql.registrarBitacora(c, {
      idActor,
      idSucursal: req.usuario.idSucursal,
      accion: 'producto_creado',
      idRegistro: id,
      despues: { codigo: codigoInterno, ...v, ...(codigo && { codigoBarras: codigo.codigoBarras }), ...(precio && { precio: precio.precio, idSucursal }) },
      ip: ipCliente(req),
    });
    return detalle(c, id, idSucursal);
  });

  res.status(201).json({ producto });
}

// PATCH /api/productos/:id  { ...los mismos datos generales, activo, original }  →  { producto }
// original: datos como estaban al abrir la pantalla; si otro los cambió responde 409
// (codigo "modificado", detalles.producto = datos actuales).
export async function editar(req, res) {
  const id = leerId(req.params.id);
  const cuerpo = req.body ?? {};
  const { v, campos } = validarProducto(cuerpo, { creando: false });
  if (Object.keys(campos).length) throw errorCampos(400, campos);
  const idActor = req.usuario.id;
  const idSucursal = req.sesion.idSucursal;

  const producto = await transaccion(async (c) => {
    if (!(await sql.bloquearProducto(c, id))) throw new ErrorApi(404, 'El producto no existe.');
    const actual = await sql.obtenerProducto(c, id, idSucursal);
    const antes = editables(actual);

    if (cuerpo.original && normal(editables(cuerpo.original)) !== normal(antes)) {
      throw new ErrorApi(
        409,
        'Otra persona modificó este producto mientras lo editabas. Carga los datos actuales y vuelve a hacer tus cambios.',
        { codigo: 'modificado', producto: await detalle(c, id, idSucursal) },
      );
    }

    const reglas = {};
    await revisarOpciones(c, v, actual, reglas);
    const movimientos = await sql.contarMovimientos(c, id);
    if (movimientos > 0) {
      const motivo = `Ya tiene ${plural(movimientos, 'movimiento', 'movimientos')} de inventario`;
      if (v.idUnidad !== actual.idUnidad) reglas.idUnidad = `${motivo}: la unidad ya no se puede cambiar.`;
      if (v.controlaExistencia !== actual.controlaExistencia) reglas.controlaExistencia = `${motivo}: esto ya no se puede cambiar.`;
      if (v.controlaCaducidad !== actual.controlaCaducidad) reglas.controlaCaducidad = `${motivo}: esto ya no se puede cambiar.`;
    }
    if (actual.activo && !v.activo) {
      const pendientes = await sql.existenciasPendientes(c, id);
      if (pendientes.length) {
        reglas.activo =
          'Tiene existencias: ' + pendientes.map((p) => `${cantidad(p.existencia)} en ${p.sucursal}`).join(', ') +
          '. Véndelas o ajústalas a cero antes de desactivarlo.';
      }
    }
    if (Object.keys(reglas).length) throw errorCampos(400, reglas);

    const despues = editables(v);
    const cambiados = Object.keys(antes).filter((k) => JSON.stringify(antes[k]) !== JSON.stringify(despues[k]));
    if (cambiados.length) {
      await sql.guardarProducto(c, id, v, idActor);
      await sql.registrarBitacora(c, {
        idActor,
        idSucursal: req.usuario.idSucursal,
        accion: 'producto_editado',
        idRegistro: id,
        antes: Object.fromEntries(cambiados.map((k) => [k, antes[k]])),
        despues: Object.fromEntries(cambiados.map((k) => [k, despues[k]])),
        ip: ipCliente(req),
      });
    }
    return detalle(c, id, idSucursal);
  });

  res.json({ producto });
}

// ---- Códigos de barras --------------------------------------------------------------
// POST /api/productos/:id/codigos  { codigoBarras, factor?, esPrincipal? }  →  201 { producto }
// El primer código de un producto siempre queda como principal.
export async function agregarCodigo(req, res) {
  const id = leerId(req.params.id);
  const cuerpo = req.body ?? {};
  const idSucursal = req.sesion.idSucursal;

  const producto = await transaccion(async (c) => {
    if (!(await sql.bloquearProducto(c, id))) throw new ErrorApi(404, 'El producto no existe.');
    const actual = await detalle(c, id, idSucursal);
    const campos = {};
    const codigo = validarCodigoBarras(cuerpo.codigoBarras);
    const factor = validarFactor(cuerpo.factor, actual.unidad.permiteDecimales);
    if (codigo.error) campos.codigoBarras = codigo.error;
    if (factor.error) campos.factor = factor.error;
    if (typeof (cuerpo.esPrincipal ?? false) !== 'boolean') campos.esPrincipal = 'Indica si es el código principal.';
    if (Object.keys(campos).length) throw errorCampos(400, campos);

    const dueno = await sql.duenoCodigoBarras(c, codigo.codigoBarras);
    if (dueno) {
      throw errorCampos(409, {
        codigoBarras: dueno.idProducto === id ? 'Este producto ya tiene ese código.' : `Ese código ya es del producto «${dueno.nombre}».`,
      });
    }
    const esPrincipal = actual.listaCodigos.length === 0 || cuerpo.esPrincipal === true;
    await sql.agregarCodigo(c, id, { codigoBarras: codigo.codigoBarras, factor: factor.factor, esPrincipal });
    await sql.registrarBitacora(c, {
      idActor: req.usuario.id,
      idSucursal: req.usuario.idSucursal,
      accion: 'producto_codigo_agregado',
      idRegistro: id,
      despues: { codigoBarras: codigo.codigoBarras, factor: factor.factor, esPrincipal },
      ip: ipCliente(req),
    });
    return detalle(c, id, idSucursal);
  });

  res.status(201).json({ producto });
}

// PATCH /api/productos/:id/codigos/:idCodigo  { factor, esPrincipal }  →  { producto }
// Para cambiar el código en sí, se quita y se agrega el nuevo.
export async function editarCodigo(req, res) {
  const id = leerId(req.params.id);
  const idCodigo = leerId(req.params.idCodigo, 'El código de barras no existe.');
  const cuerpo = req.body ?? {};
  const idSucursal = req.sesion.idSucursal;

  const producto = await transaccion(async (c) => {
    if (!(await sql.bloquearProducto(c, id))) throw new ErrorApi(404, 'El producto no existe.');
    const actual = await sql.obtenerProducto(c, id, idSucursal);
    const codigo = await sql.obtenerCodigo(c, id, idCodigo);
    if (!codigo) throw new ErrorApi(404, 'El código de barras no existe (pudo quitarlo otra persona).');
    const factor = validarFactor(cuerpo.factor, actual.unidad.permiteDecimales);
    const campos = {};
    if (factor.error) campos.factor = factor.error;
    if (typeof cuerpo.esPrincipal !== 'boolean') campos.esPrincipal = 'Indica si es el código principal.';
    else if (codigo.esPrincipal && !cuerpo.esPrincipal) {
      campos.esPrincipal = 'Siempre hay un código principal: para cambiarlo, marca otro código como principal.';
    }
    if (Object.keys(campos).length) throw errorCampos(400, campos);

    if (factor.factor !== codigo.factor || cuerpo.esPrincipal !== codigo.esPrincipal) {
      await sql.guardarCodigo(c, id, idCodigo, { factor: factor.factor, esPrincipal: cuerpo.esPrincipal });
      await sql.registrarBitacora(c, {
        idActor: req.usuario.id,
        idSucursal: req.usuario.idSucursal,
        accion: 'producto_codigo_editado',
        idRegistro: id,
        antes: { codigoBarras: codigo.codigoBarras, factor: codigo.factor, esPrincipal: codigo.esPrincipal },
        despues: { codigoBarras: codigo.codigoBarras, factor: factor.factor, esPrincipal: cuerpo.esPrincipal },
        ip: ipCliente(req),
      });
    }
    return detalle(c, id, idSucursal);
  });

  res.json({ producto });
}

// DELETE /api/productos/:id/codigos/:idCodigo  →  { producto }
export async function quitarCodigo(req, res) {
  const id = leerId(req.params.id);
  const idCodigo = leerId(req.params.idCodigo, 'El código de barras no existe.');
  const idSucursal = req.sesion.idSucursal;

  const producto = await transaccion(async (c) => {
    if (!(await sql.bloquearProducto(c, id))) throw new ErrorApi(404, 'El producto no existe.');
    const codigo = await sql.obtenerCodigo(c, id, idCodigo);
    if (!codigo) throw new ErrorApi(404, 'El código de barras no existe (pudo quitarlo otra persona).');
    await sql.quitarCodigo(c, id, idCodigo);
    await sql.registrarBitacora(c, {
      idActor: req.usuario.id,
      idSucursal: req.usuario.idSucursal,
      accion: 'producto_codigo_quitado',
      idRegistro: id,
      antes: codigo,
      ip: ipCliente(req),
    });
    return detalle(c, id, idSucursal);
  });

  res.json({ producto });
}
