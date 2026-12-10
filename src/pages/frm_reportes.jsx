import { Link } from 'react-router';
import { useAuth } from '../auth/ctx_auth.jsx';
import Icono from '../components/cmp_iconos.jsx';
import { REPORTES } from '../utl_reportes.js';

// Administración › Reportes: lista los reportes; cada uno se abre en su propia pestaña.
// Los que piden un permiso que el usuario no tiene se ven atenuados y no se abren.
export default function Reportes() {
  const { tienePermiso } = useAuth();
  const veCostos = tienePermiso('reportes.costos');

  return (
    <div className="mod_pantalla">
      <header>
        <h1 className="gen_tituloPagina">Reportes</h1>
        <p className="gen_textoSecundario mod_descripcion">
          Resúmenes del negocio por sucursal y rango de fechas. Cada reporte se puede imprimir y exportar a Excel.
          {!veCostos && ' No tienes permiso para ver costos ni utilidad: esas columnas no aparecen.'}
        </p>
      </header>

      <ul className="mod_lista" aria-label="Reportes disponibles">
        {REPORTES.map((r) => {
          const contenido = (
            <>
              <span className="mod_icono">
                <Icono nombre={r.icono} />
              </span>
              <span className="mod_titulo">{r.nombre}</span>
              <span className="mod_texto">{r.descripcion}</span>
              <span className="mod_sinAcceso">
                <Icono nombre="candado" />
                Sin acceso
              </span>
            </>
          );
          return (
            <li key={r.ruta}>
              {tienePermiso(r.permiso) ? (
                <Link to={`/reportes/${r.ruta}`} className="mod_aplicativo">
                  {contenido}
                </Link>
              ) : (
                <span className="mod_aplicativo acc_bloqueado" aria-disabled="true" title="Te falta el permiso para ver este reporte">
                  {contenido}
                </span>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
