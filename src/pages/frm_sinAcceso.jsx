import { useEffect } from 'react';
import { Link } from 'react-router';
import Icono from '../components/cmp_iconos.jsx';
import { usePestana } from '../components/cmp_pestanas.jsx';

// Se muestra en la pestaña en lugar de un módulo o aplicativo al que el usuario no tiene acceso.
//   acceso → { nombre, faltan: [{ codigo, nombre }] } de utl_acceso.revisarAcceso
export default function SinAcceso({ acceso }) {
  const pestana = usePestana();

  // La pantalla que estaba aquí ya no existe: sus cambios sin guardar no deben frenar el cierre.
  useEffect(() => {
    pestana?.ponerCambiosPendientes(false);
  }, [pestana]);

  return (
    <section className="lay_tarjeta acc_pantalla" role="alert" aria-labelledby="acc-sinAcceso-titulo">
      <span className="acc_pantallaIcono">
        <Icono nombre="candado" />
      </span>
      <h1 id="acc-sinAcceso-titulo" className="gen_tituloPagina">
        No tienes acceso a {acceso.nombre}
      </h1>
      {acceso.faltan.length > 0 && (
        <p className="gen_textoSecundario">
          Te falta {acceso.faltan.map((f) => `«${f.nombre}»`).join(' y ')}.
        </p>
      )}
      <p className="gen_textoSecundario">Si necesitas este acceso, pídeselo a un administrador del sistema.</p>
      <div className="acc_pantallaAcciones">
        {pestana && (
          <button type="button" className="btn_secundario" onClick={pestana.cerrar}>
            Cerrar pestaña
          </button>
        )}
        <Link to="/" className="btn_primario">
          Ir al inicio
        </Link>
      </div>
    </section>
  );
}
