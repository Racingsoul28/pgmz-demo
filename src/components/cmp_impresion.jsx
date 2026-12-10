import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';

// Imprime lo que reciba como hijos: lo pone en un área propia al final de <body>, abre el diálogo
// de impresión del navegador y avisa al terminar (alTerminar). En pantalla esa área no se ve, y al
// imprimir solo se ve ella (sty_impresion.css). Montarlo cuando se quiera imprimir; desmontarlo
// en alTerminar.
//   pagina: 'ticket' | 'carta'  (página con nombre de @page: tamaño y márgenes)
export default function Impresion({ pagina = 'ticket', alTerminar, children }) {
  const avisar = useRef(alTerminar);
  avisar.current = alTerminar;

  useEffect(() => {
    let terminado = false;
    const terminar = () => {
      if (terminado) return;
      terminado = true;
      avisar.current?.();
    };
    window.addEventListener('afterprint', terminar);
    // Un momento después, para que el documento ya esté pintado antes de abrir el diálogo.
    const t = setTimeout(() => {
      window.print();
      // Si el navegador no lanza afterprint (print() espera a que se cierre el diálogo).
      setTimeout(terminar, 500);
    }, 50);
    return () => {
      clearTimeout(t);
      window.removeEventListener('afterprint', terminar);
    };
  }, []);

  return createPortal(<div className={`imp_area imp_pagina_${pagina}`}>{children}</div>, document.body);
}
