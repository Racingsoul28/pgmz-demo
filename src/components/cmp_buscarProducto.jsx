import { useEffect, useId, useImperativeHandle, useRef, useState } from 'react';
import { nombreCompleto } from '../utl_productos.js';

// Buscador de productos para las pantallas de Operación (ajustes, compras, ventas).
//   - Busca 250 ms después de dejar de escribir (desde 2 caracteres).
//   - Enter con un código de barras o código interno exacto (lo que manda el lector) elige el
//     producto al momento; con un solo resultado, también. Flechas para moverse en la lista.
//   - Después de elegir se limpia y conserva el foco, listo para el siguiente producto.
// Props:
//   buscar(termino) → Promise<productos>   (cada uno con id, codigo, nombre, presentacion, marca, exacto?)
//   alElegir(producto)
//   detalle(producto) → texto o nodo extra en cada resultado (existencia, precio…)
//   deshabilitado(producto) → texto del motivo si no se puede elegir ('' = se puede)
//   etiqueta, placeholder, ocupado, autoFocus, ref (expone enfocar())
export default function BuscarProducto({ buscar, alElegir, detalle, deshabilitado, etiqueta = 'Agregar producto', placeholder = 'Nombre, código o código de barras', ocupado = false, autoFocus = false, ref }) {
  const id = useId();
  const entradaRef = useRef(null);
  const [termino, setTermino] = useState('');
  const [resultados, setResultados] = useState(null);
  const [activo, setActivo] = useState(0);
  const [error, setError] = useState('');
  const [buscando, setBuscando] = useState(false);
  const consulta = useRef(0);

  useImperativeHandle(ref, () => ({ enfocar: () => entradaRef.current?.focus() }), []);

  useEffect(() => {
    const t = termino.trim();
    if (t.length < 2) {
      setResultados(null);
      return;
    }
    const n = ++consulta.current;
    const espera = setTimeout(() => {
      setBuscando(true);
      buscar(t)
        .then((r) => {
          if (n !== consulta.current) return;
          setResultados(r);
          setActivo(0);
          setError('');
        })
        .catch((e) => n === consulta.current && setError(e.message))
        .finally(() => n === consulta.current && setBuscando(false));
    }, 250);
    return () => clearTimeout(espera);
  }, [termino, buscar]);

  function elegir(p) {
    const motivo = deshabilitado?.(p);
    if (motivo) {
      setError(motivo);
      return;
    }
    consulta.current++;
    setTermino('');
    setResultados(null);
    setError('');
    alElegir(p);
    requestAnimationFrame(() => entradaRef.current?.focus());
  }

  async function teclas(e) {
    if (e.key === 'ArrowDown' && resultados?.length) {
      e.preventDefault();
      setActivo((a) => Math.min(a + 1, resultados.length - 1));
    } else if (e.key === 'ArrowUp' && resultados?.length) {
      e.preventDefault();
      setActivo((a) => Math.max(a - 1, 0));
    } else if (e.key === 'Escape') {
      setTermino('');
      setResultados(null);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const t = termino.trim();
      if (!t) return;
      // El lector escribe muy rápido y manda Enter: se busca al momento sin esperar.
      let lista = resultados;
      if (!lista || buscando) {
        const n = ++consulta.current;
        try {
          lista = await buscar(t);
        } catch (err) {
          setError(err.message);
          return;
        }
        if (n !== consulta.current) return;
        setResultados(lista);
        setActivo(0);
      }
      if (lista.length === 0) setError(`Ningún producto coincide con «${t}».`);
      else if (lista.length === 1 || lista[0].exacto) elegir(lista[0]);
      else if (resultados === lista) elegir(lista[activo]);
    }
  }

  return (
    <div className="ope_buscar">
      <label className="inp_campo">
        <span>{etiqueta}</span>
        <input
          ref={entradaRef}
          type="search"
          value={termino}
          onChange={(e) => {
            setTermino(e.target.value);
            setError('');
          }}
          onKeyDown={teclas}
          placeholder={placeholder}
          maxLength={80}
          autoComplete="off"
          autoFocus={autoFocus}
          disabled={ocupado}
          role="combobox"
          aria-expanded={Boolean(resultados?.length)}
          aria-controls={`${id}-lista`}
          aria-activedescendant={resultados?.length ? `${id}-op-${activo}` : undefined}
          {...(error ? { 'aria-invalid': 'true', 'aria-describedby': `${id}-error` } : {})}
        />
      </label>
      {error && (
        <span id={`${id}-error`} className="inp_errorCampo">
          {error}
        </span>
      )}
      {resultados &&
        (resultados.length === 0 ? (
          <p className="inp_ayuda">Ningún producto coincide con «{termino.trim()}».</p>
        ) : (
          <ul id={`${id}-lista`} className="ope_buscarLista" role="listbox" aria-label="Productos encontrados">
            {resultados.map((p, i) => {
              const motivo = deshabilitado?.(p);
              return (
                <li
                  key={p.id}
                  id={`${id}-op-${i}`}
                  role="option"
                  aria-selected={i === activo}
                  aria-disabled={Boolean(motivo)}
                  className={`ope_buscarOpcion ${i === activo ? 'ope_buscarActiva' : ''} ${motivo ? 'ope_buscarDeshabilitada' : ''}`}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    elegir(p);
                  }}
                  onMouseEnter={() => setActivo(i)}
                >
                  <span>
                    <span className="pro_nombre">{nombreCompleto(p)}</span>
                    <span className="pro_detalle">
                      <span className="pro_mono">{p.codigo}</span>
                      {p.marca && ` · ${p.marca}`}
                      {p.factor > 1 && ` · caja de ${p.factor}`}
                    </span>
                  </span>
                  <span className="ope_buscarExtra">{motivo || detalle?.(p)}</span>
                </li>
              );
            })}
          </ul>
        ))}
    </div>
  );
}
