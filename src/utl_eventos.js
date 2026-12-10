// Avisos entre pantallas abiertas en pestañas (siguen montadas aunque estén ocultas).
// Ej.: al guardar un usuario en su pestaña de edición, la lista de usuarios se actualiza.
//   emitir('usuarioGuardado', usuario)
//   useEffect(() => escuchar('usuarioGuardado', (u) => ...), [])   ← devuelve la función para dejar de escuchar
const canal = new EventTarget();

export function emitir(nombre, dato) {
  canal.dispatchEvent(new CustomEvent(nombre, { detail: dato }));
}

export function escuchar(nombre, fn) {
  const manejador = (e) => fn(e.detail);
  canal.addEventListener(nombre, manejador);
  return () => canal.removeEventListener(nombre, manejador);
}
