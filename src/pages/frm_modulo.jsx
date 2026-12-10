import Icono from '../components/cmp_iconos.jsx';
import EnlaceAcceso from '../components/cmp_enlaceAcceso.jsx';

// Pantalla de un módulo: lista sus aplicativos como recuadros con icono, título y descripción.
// Los aplicativos sin acceso se ven atenuados, con candado, y no se pueden abrir (cmp_enlaceAcceso).
export default function Modulo({ modulo }) {
  return (
    <div className="mod_pantalla">
      <header>
        <h1 className="gen_tituloPagina">{modulo.nombre}</h1>
        <p className="gen_textoSecundario mod_descripcion">{modulo.descripcion}</p>
      </header>

      <ul className="mod_lista" aria-label={`Aplicativos de ${modulo.nombre}`}>
        {modulo.aplicativos.map((a) => (
          <li key={a.ruta}>
            <EnlaceAcceso ruta={a.ruta} className="mod_aplicativo" candado={false}>
              <span className="mod_icono">
                <Icono nombre={a.icono} />
              </span>
              <span className="mod_titulo">{a.nombre}</span>
              <span className="mod_texto">{a.descripcion}</span>
              <span className="mod_sinAcceso">
                <Icono nombre="candado" />
                Sin acceso
              </span>
            </EnlaceAcceso>
          </li>
        ))}
      </ul>
    </div>
  );
}
