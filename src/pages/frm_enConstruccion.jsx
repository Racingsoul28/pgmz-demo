// Aplicativo que todavía no está programado.
export default function EnConstruccion({ aplicativo }) {
  return (
    <div className="lay_angosto">
      <h1 className="gen_tituloPagina">{aplicativo.nombre}</h1>
      <p className="gen_textoSecundario">Este aplicativo todavía no está disponible.</p>
    </div>
  );
}
