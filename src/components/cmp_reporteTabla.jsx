import { esNumerica, formatear, valorDe } from '../utl_reportes.js';

// Tabla de un reporte, con el pie de totales. La misma tabla se usa en pantalla y en la
// impresión (impreso: sin clases de la aplicación, con las de sty_impresion.css).
//   columnas → ver utl_reportes.js;  totales → { clave: valor } (opcional)
export default function ReporteTabla({ columnas, filas, totales, vacio = 'No hay datos en este rango.', impreso = false, titulo }) {
  if (filas.length === 0) {
    return impreso ? <p className="rep_impresoVacio">{vacio}</p> : <p className="lay_tarjetaVacio">{vacio}</p>;
  }

  const claseCelda = (c, fila) => {
    const clases = [];
    if (esNumerica(c)) clases.push(impreso ? 'imp_num' : 'tbl_numero ope_cifra');
    if (!impreso && c.ocultarMovil) clases.push('tbl_ocultarMovil');
    if (!impreso && c.tipo === 'mono') clases.push('pro_mono');
    if (!impreso && fila && c.clase) clases.push(c.clase(fila) ?? '');
    return clases.join(' ') || undefined;
  };

  const tabla = (
    <table className={impreso ? 'imp_lineas rep_impresoTabla' : 'tbl_datos pro_tabla rep_tabla'}>
      {titulo && impreso && <caption>{titulo}</caption>}
      <thead>
        <tr>
          {columnas.map((c) => (
            <th key={c.clave} scope="col" className={claseCelda(c)}>
              {c.titulo}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {filas.map((f, i) => (
          <tr key={f.clave ?? i}>
            {columnas.map((c) => (
              <td key={c.clave} className={claseCelda(c, f)}>
                {formatear(c, valorDe(c, f))}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
      {totales && (
        <tfoot>
          <tr className="rep_filaTotal">
            {columnas.map((c, i) => (
              <td key={c.clave} className={claseCelda(c)}>
                {i === 0 ? 'Total' : c.clave in totales ? formatear(c, totales[c.clave]) : ''}
              </td>
            ))}
          </tr>
        </tfoot>
      )}
    </table>
  );
  return impreso ? tabla : <div className="pro_tablaContenedor">{tabla}</div>;
}
