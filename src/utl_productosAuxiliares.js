// Utilidades de categorías, marcas y unidades de los productos.
// El servidor vuelve a validar todo (backend/src/modules/productosAuxiliares/ctl_productosAuxiliares.js).

export const plural = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;

// Nombres de cada tipo para los textos de pantalla.
export const TIPOS_AUXILIARES = {
  categorias: { titulo: 'Categorías', uno: 'categoría', agregar: 'Agregar categoría', activa: 'Categoría activa' },
  marcas: { titulo: 'Marcas', uno: 'marca', agregar: 'Agregar marca', activa: 'Marca activa' },
  unidades: { titulo: 'Unidades', uno: 'unidad', agregar: 'Agregar unidad', activa: 'Unidad activa' },
  impuestos: { titulo: 'Impuestos', uno: 'impuesto' },
};

// Campos de cada tipo, en el orden de pantalla (el foco va al primero con error).
export const CAMPOS_AUXILIAR = {
  categorias: ['nombre', 'idCategoriaPadre', 'activo'],
  marcas: ['nombre', 'activo'],
  unidades: ['codigo', 'nombre', 'permiteDecimales', 'activo'],
};

const PATRON_CODIGO_UNIDAD = /^[A-Z0-9]{1,10}$/;
const limpio = (v) => String(v ?? '').trim().replace(/\s+/g, ' ');
const igual = (a, b) => limpio(a).toLowerCase() === limpio(b).toLowerCase();

export function vacio(tipo) {
  if (tipo === 'categorias') return { nombre: '', idCategoriaPadre: '', activo: true };
  if (tipo === 'marcas') return { nombre: '', activo: true };
  return { codigo: '', nombre: '', permiteDecimales: false, activo: true };
}

// Datos editables tal como los manda el servidor (el select usa '' para «sin categoría principal»).
export function datosDe(tipo, r) {
  const d = Object.fromEntries(Object.keys(vacio(tipo)).map((k) => [k, r[k]]));
  if (tipo === 'categorias') d.idCategoriaPadre = r.idCategoriaPadre ?? '';
  return d;
}

// Datos para enviar al servidor.
export function aEnviar(tipo, d) {
  const v = { ...d, nombre: limpio(d.nombre) };
  if (tipo === 'categorias') v.idCategoriaPadre = d.idCategoriaPadre === '' ? null : Number(d.idCategoriaPadre);
  if (tipo === 'unidades') v.codigo = limpio(d.codigo).toUpperCase();
  return v;
}

// Mensaje de error de un campo, o '' si está bien.
//   lista → registros del mismo tipo (para avisar de repetidos);  idActual → el que se edita
export function validarCampoAuxiliar(tipo, campo, d, lista = [], idActual = null) {
  const otros = lista.filter((x) => x.id !== idActual);
  const v = limpio(d[campo]);
  if (campo === 'nombre') {
    const largo = tipo === 'unidades' ? 40 : 80;
    if (!v) return `Indica el nombre de la ${TIPOS_AUXILIARES[tipo].uno}.`;
    if (v.length > largo) return `El nombre no puede pasar de ${largo} caracteres.`;
    if (tipo === 'categorias') {
      const padre = d.idCategoriaPadre === '' ? null : Number(d.idCategoriaPadre);
      if (otros.some((x) => (x.idCategoriaPadre ?? null) === padre && igual(x.nombre, v))) {
        return padre === null ? 'Ya existe una categoría con ese nombre.' : 'Ya existe una subcategoría con ese nombre en esa categoría.';
      }
      return '';
    }
    return otros.some((x) => igual(x.nombre, v)) ? `Ya existe una ${TIPOS_AUXILIARES[tipo].uno} con ese nombre.` : '';
  }
  if (campo === 'codigo') {
    const codigo = v.toUpperCase();
    if (!codigo) return 'Indica el código de la unidad.';
    if (!PATRON_CODIGO_UNIDAD.test(codigo)) return 'De 1 a 10 letras sin tilde o números (ej. LB, KG, DOC).';
    const otra = otros.find((x) => x.codigo.toUpperCase() === codigo);
    return otra ? `La unidad «${otra.nombre}» ya usa el código ${codigo}.` : '';
  }
  return '';
}

export function validarAuxiliar(tipo, d, lista, idActual) {
  const errores = {};
  for (const c of CAMPOS_AUXILIAR[tipo]) {
    const problema = validarCampoAuxiliar(tipo, c, d, lista, idActual);
    if (problema) errores[c] = problema;
  }
  return errores;
}

// Por qué no se puede desactivar (el servidor revisa lo mismo); '' si se puede.
export function bloqueoDesactivar(tipo, r) {
  if (!r?.activo) return '';
  if (tipo === 'categorias' && r.subcategorias > 0) {
    return `tiene ${plural(r.subcategorias, 'subcategoría activa', 'subcategorías activas')}; desactívalas o muévelas antes.`;
  }
  if (r.productos > 0) {
    return `la usan ${plural(r.productos, 'producto activo', 'productos activos')}; cámbialos de ${TIPOS_AUXILIARES[tipo].uno} o desactívalos antes.`;
  }
  return '';
}

// Categorías ordenadas como árbol: cada principal seguida de sus subcategorías.
//   [{ ...categoria, nivel: 0 | 1, padre: { id, nombre } | null }]
export function arbolCategorias(categorias) {
  const porNombre = (a, b) => a.nombre.localeCompare(b.nombre, 'es');
  const principales = categorias.filter((c) => c.idCategoriaPadre === null).sort(porNombre);
  const resultado = [];
  for (const p of principales) {
    resultado.push({ ...p, nivel: 0, padre: null });
    for (const h of categorias.filter((c) => c.idCategoriaPadre === p.id).sort(porNombre)) {
      resultado.push({ ...h, nivel: 1, padre: { id: p.id, nombre: p.nombre } });
    }
  }
  return resultado;
}

// "Bebidas › Gaseosas"  (o solo el nombre si es principal)
export function rutaCategoria(categorias, id) {
  const c = categorias.find((x) => x.id === id);
  if (!c) return '';
  const padre = c.idCategoriaPadre !== null && categorias.find((x) => x.id === c.idCategoriaPadre);
  return padre ? `${padre.nombre} › ${c.nombre}` : c.nombre;
}
