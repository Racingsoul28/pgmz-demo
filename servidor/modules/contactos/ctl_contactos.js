import { Router } from 'express';
import { transaccion } from '../../db/bd_conexion.js';
import { requierePermiso } from '../../middlewares/mdw_autenticacion.js';
import { ErrorApi } from '../../utils/utl_errores.js';
import { ipCliente } from '../../utils/utl_peticion.js';
import { revisarContacto, texto, textoLargo } from '../../utils/utl_validacion.js';
import * as sql from './sql_contactos.js';

// Rutas de contactos de un proveedor o cliente, para montar en /:id/contactos de su aplicativo:
//   POST   /:id/contactos              { nombre, cargo?, telefono?, correo?, esPrincipal?, observacion? }
//   PATCH  /:id/contactos/:idContacto  { ...los mismos datos }
//   DELETE /:id/contactos/:idContacto
// Cada una responde { contactos } (la lista actualizada). Si hay contactos, exactamente uno es el
// principal: el primero que se agrega lo es; al marcar otro, el anterior deja de serlo; al quitar el
// principal pasa a serlo el más antiguo. Los cambios quedan en la bitácora del dueño.
//
//   duenio        → 'proveedor' | 'cliente'
//   tabla         → tabla del dueño (para la bitácora y para revisar que exista)
//   permisoEditar → permiso que exige (proveedores.editar / clientes.editar)
//   revisarDuenio → async (c, id) que lanza 404 si el dueño no existe o 400 si no admite cambios
export function rutasContactos({ duenio, tabla, permisoEditar, revisarDuenio }) {
  const router = Router({ mergeParams: true });

  const leerId = (v, mensaje) => {
    const n = Number(v);
    if (!Number.isInteger(n) || n <= 0) throw new ErrorApi(404, mensaje);
    return n;
  };

  function validar(cuerpo) {
    const v = {
      nombre: texto(cuerpo.nombre),
      cargo: texto(cuerpo.cargo),
      telefono: texto(cuerpo.telefono),
      correo: texto(cuerpo.correo).toLowerCase(),
      esPrincipal: cuerpo.esPrincipal ?? false,
      observacion: textoLargo(cuerpo.observacion),
    };
    const campos = {};
    if (!v.nombre) campos.nombre = 'Indica el nombre del contacto.';
    else if (v.nombre.length > 120) campos.nombre = 'El nombre no puede pasar de 120 caracteres.';
    if (v.cargo.length > 60) campos.cargo = 'El cargo no puede pasar de 60 caracteres.';
    revisarContacto(v, campos);
    if (v.observacion.length > 500) campos.observacion = 'La nota no puede pasar de 500 caracteres.';
    if (typeof v.esPrincipal !== 'boolean') campos.esPrincipal = 'Indica si es el contacto principal.';
    if (Object.keys(campos).length) throw new ErrorApi(400, 'Revisa los campos marcados.', { campos, campo: Object.keys(campos)[0] });
    return v;
  }

  const bitacora = (c, req, idDuenio, accion, antes, despues) =>
    c.query(
      `INSERT INTO tbl_bitacora (id_usuario, id_sucursal, accion, tabla, id_registro, datos_antes, datos_despues, ip)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [req.usuario.id, req.usuario.idSucursal, accion, tabla, idDuenio, antes ?? null, despues ?? null, ipCliente(req)],
    );

  async function enDuenio(req, fn) {
    const idDuenio = leerId(req.params.id, 'El registro no existe.');
    return transaccion(async (c) => {
      await c.query(`SELECT 1 FROM ${tabla} WHERE id = $1 FOR UPDATE`, [idDuenio]);
      await revisarDuenio(c, idDuenio);
      await fn(c, idDuenio);
      await sql.asegurarPrincipal(c, duenio, idDuenio);
      return sql.listarContactos(c, duenio, idDuenio);
    });
  }

  router.post('/', requierePermiso(permisoEditar), async (req, res) => {
    const v = validar(req.body ?? {});
    const contactos = await enDuenio(req, async (c, idDuenio) => {
      await sql.crearContacto(c, duenio, idDuenio, v, req.usuario.id);
      await bitacora(c, req, idDuenio, 'contacto_agregado', null, v);
    });
    res.status(201).json({ contactos });
  });

  router.patch('/:idContacto', requierePermiso(permisoEditar), async (req, res) => {
    const v = validar(req.body ?? {});
    const idContacto = leerId(req.params.idContacto, 'El contacto no existe.');
    const contactos = await enDuenio(req, async (c, idDuenio) => {
      const actual = await sql.obtenerContacto(c, duenio, idDuenio, idContacto);
      if (!actual) throw new ErrorApi(404, 'El contacto no existe (pudo quitarlo otra persona).');
      if (actual.esPrincipal) v.esPrincipal = true; // deja de serlo solo al marcar otro
      const { id: _id, ...antes } = actual;
      const cambiados = Object.keys(antes).filter((k) => antes[k] !== v[k]);
      if (!cambiados.length) return;
      await sql.guardarContacto(c, duenio, idDuenio, idContacto, v, req.usuario.id);
      await bitacora(
        c, req, idDuenio, 'contacto_editado',
        { id: idContacto, ...Object.fromEntries(cambiados.map((k) => [k, antes[k]])) },
        { id: idContacto, ...Object.fromEntries(cambiados.map((k) => [k, v[k]])) },
      );
    });
    res.json({ contactos });
  });

  router.delete('/:idContacto', requierePermiso(permisoEditar), async (req, res) => {
    const idContacto = leerId(req.params.idContacto, 'El contacto no existe.');
    const contactos = await enDuenio(req, async (c, idDuenio) => {
      const actual = await sql.obtenerContacto(c, duenio, idDuenio, idContacto);
      if (!actual) throw new ErrorApi(404, 'El contacto no existe (pudo quitarlo otra persona).');
      await sql.quitarContacto(c, idContacto);
      await bitacora(c, req, idDuenio, 'contacto_quitado', actual, null);
    });
    res.json({ contactos });
  });

  return router;
}
