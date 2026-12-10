import { pool, transaccion } from '../../db/bd_conexion.js';
import { ErrorApi } from '../../utils/utl_errores.js';
import { ipCliente } from '../../utils/utl_peticion.js';
import * as sql from './sql_parametros.js';
import { posicionDe, reglasDe, revisarValor } from './val_parametros.js';

// Cada grupo de parámetros (tbl_parametros_tipos) tiene un permiso:
//   parametros.ver         → grupos generales: se ven con parametros.ver y se editan con parametros.editar
//   cualquier otro permiso → grupo restringido: solo quien tiene ese permiso lo ve y lo edita
//                            (Seguridad → parametros.editar, Facturación → parametros.facturacion)
const PERMISO_VER = 'parametros.ver';
const PERMISO_EDITAR = 'parametros.editar';

const permisoEditar = (permisoGrupo) => (permisoGrupo === PERMISO_VER ? PERMISO_EDITAR : permisoGrupo);
const puedeVer = (permisos, permisoGrupo) => permisos.has(permisoGrupo) || permisos.has(permisoEditar(permisoGrupo));
const puedeEditar = (permisos, permisoGrupo) => permisos.has(permisoEditar(permisoGrupo));

// Grupos que el usuario puede ver, cada uno con sus parámetros y sus reglas de captura.
async function gruposVisibles(cliente, permisos) {
  const grupos = (await sql.listarGrupos(cliente)).filter((g) => puedeVer(permisos, g.permiso));
  const parametros = await sql.listarParametros(cliente, grupos.map((g) => g.id));
  return grupos.map((g) => ({
    id: g.id,
    titulo: g.titulo,
    descripcion: g.descripcion,
    puedeEditar: puedeEditar(permisos, g.permiso),
    parametros: parametros
      .filter((p) => p.idGrupo === g.id)
      .sort((a, b) => posicionDe(a.clave) - posicionDe(b.clave) || a.id - b.id)
      .map(({ idGrupo, ...p }) => ({ ...p, reglas: reglasDe(p.clave, p.tipoDato) })),
  }));
}

// GET /api/sistema  →  { nombre }   (pública: el login la usa antes de iniciar sesión)
// Solo devuelve datos de presentación; nunca otros parámetros.
export async function datosSistema(_req, res) {
  const nombre = await sql.valorDe(pool, 'sistema_nombre');
  res.json({ nombre: nombre || null });
}

// GET /api/parametros  →  { grupos: [{ id, titulo, descripcion, puedeEditar, parametros: [...] }] }
// Solo los grupos que el usuario puede ver.
export async function listar(req, res) {
  res.json({ grupos: await gruposVisibles(pool, req.usuario.permisos) });
}

// PATCH /api/parametros  { cambios: [{ id, valor, anterior }] }  →  { grupos }
// "anterior" es el valor que el usuario tenía en pantalla: si otro lo cambió mientras tanto,
// se responde 409 y no se guarda nada. Errores de validación: 400 { campos: { [id]: mensaje } }.
export async function guardar(req, res) {
  const cambios = req.body?.cambios;
  if (
    !Array.isArray(cambios) ||
    cambios.length === 0 ||
    cambios.length > 200 ||
    !cambios.every((c) => c && Number.isInteger(c.id) && c.id > 0 && typeof c.anterior === 'string')
  ) {
    throw new ErrorApi(400, 'La lista de cambios no es válida.');
  }
  const ids = [...new Set(cambios.map((c) => c.id))];
  if (ids.length !== cambios.length) throw new ErrorApi(400, 'Un parámetro viene repetido en la lista de cambios.');

  const { permisos } = req.usuario;
  const grupos = await transaccion(async (c) => {
    const actuales = new Map((await sql.bloquearParametros(c, ids)).map((p) => [p.id, p]));

    const campos = {};
    const conflictos = [];
    const guardar = [];
    for (const cambio of cambios) {
      const p = actuales.get(cambio.id);
      if (!p || !puedeVer(permisos, p.permiso)) throw new ErrorApi(404, 'Uno de los parámetros no existe.');
      if (!puedeEditar(permisos, p.permiso)) {
        throw new ErrorApi(403, `No tienes permiso para modificar «${p.nombre}».`, {
          codigo: 'sin_permiso',
          permisos: [permisoEditar(p.permiso)],
        });
      }
      if (!p.editable) {
        campos[p.id] = 'Este parámetro lo fija el sistema y no se puede modificar.';
        continue;
      }
      const r = revisarValor(cambio.valor, p.tipo_dato, reglasDe(p.clave, p.tipo_dato));
      if (r.error) {
        campos[p.id] = r.error;
        continue;
      }
      const valorActual = p.valor ?? '';
      if (valorActual !== cambio.anterior) conflictos.push(p.nombre);
      else if (r.valor !== valorActual) guardar.push({ p, valor: r.valor, valorActual });
    }

    if (Object.keys(campos).length) {
      throw new ErrorApi(400, 'Revisa los parámetros marcados.', { campos, campo: Object.keys(campos)[0] });
    }
    if (conflictos.length) {
      throw new ErrorApi(
        409,
        `Otro usuario modificó ${conflictos.length === 1 ? 'este parámetro' : 'estos parámetros'} mientras editabas: ` +
          `${conflictos.map((n) => `«${n}»`).join(', ')}. Carga los valores actuales y vuelve a hacer tus cambios.`,
        { codigo: 'conflicto' },
      );
    }

    for (const { p, valor, valorActual } of guardar) {
      await sql.guardarValor(c, { id: p.id, valor, idActor: req.usuario.id });
      await sql.registrarBitacora(c, {
        idActor: req.usuario.id,
        idSucursal: req.usuario.idSucursal,
        idRegistro: p.id,
        antes: { clave: p.clave, valor: valorActual },
        despues: { clave: p.clave, valor },
        ip: ipCliente(req),
      });
    }
    return gruposVisibles(c, permisos);
  });

  res.json({ grupos });
}
