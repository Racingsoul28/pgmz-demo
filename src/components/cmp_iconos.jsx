// Iconos de línea (24×24) dibujados en SVG: no dependen de internet ni de librerías.
// Uso: <Icono nombre="ventas" />. Toman el color del texto (currentColor).
const trazos = {
  // caja registradora
  ventas: (
    <>
      <rect x="3" y="11" width="18" height="10" rx="1.5" />
      <path d="M6 11V7h8v4M9 7V3h2v4M16 8h3v3M7 15h2M11 15h2M15 15h2M7 18h10" />
    </>
  ),
  // gaveta de efectivo con billete
  caja: (
    <>
      <rect x="2" y="6" width="20" height="12" rx="1.5" />
      <circle cx="12" cy="12" r="2.5" />
      <path d="M5.5 9.5v5M18.5 9.5v5" />
    </>
  ),
  // camión de reparto
  compras: (
    <>
      <path d="M2 6h11v10H2zM13 9h4.5L21 12.5V16h-8" />
      <circle cx="6" cy="17.5" r="1.8" />
      <circle cx="17" cy="17.5" r="1.8" />
    </>
  ),
  // cajas apiladas
  inventario: (
    <>
      <path d="M3 12h8v9H3zM13 12h8v9h-8zM8 3h8v9H8z" />
      <path d="M6 12v3M16 12v3M11 3v3" />
    </>
  ),
  // etiqueta de precio
  productos: (
    <>
      <path d="M3 12.5V4a1 1 0 0 1 1-1h8.5L21 11.5 12.5 20 3 12.5Z" />
      <circle cx="8" cy="8" r="1.6" />
    </>
  ),
  // bodega con puerta de carga
  proveedores: (
    <>
      <path d="M3 21V9l9-5 9 5v12" />
      <path d="M7 21v-8h10v8M7 16h10" />
    </>
  ),
  // dos personas
  clientes: (
    <>
      <circle cx="9" cy="8" r="3.2" />
      <path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6" />
      <circle cx="17" cy="9" r="2.6" />
      <path d="M16 14.2c2.9-.4 5 1.9 5 5" />
    </>
  ),
  // tienda con toldo
  sucursales: (
    <>
      <path d="M3 9l1.5-5h15L21 9" />
      <path d="M3 9a3 3 0 0 0 6 0 3 3 0 0 0 6 0 3 3 0 0 0 6 0" />
      <path d="M5 12v9h14v-9M10 21v-5h4v5" />
    </>
  ),
  // persona con escudo
  usuarios: (
    <>
      <circle cx="9" cy="7.5" r="3.5" />
      <path d="M2.5 20c0-3.6 2.9-6.5 6.5-6.5 1.4 0 2.6.4 3.6 1.1" />
      <path d="M18 12l3.5 1.5v2.8c0 2.3-1.5 4.1-3.5 4.7-2-.6-3.5-2.4-3.5-4.7v-2.8L18 12Z" />
    </>
  ),
  // llave
  permisos: (
    <>
      <circle cx="8" cy="15" r="4.5" />
      <path d="M11.2 11.8 20 3M16 7l2.5 2.5M18.5 4.5 21 7" />
    </>
  ),
  // controles deslizantes
  parametros: (
    <>
      <path d="M4 6h9M17 6h3M4 12h3M11 12h9M4 18h11M19 18h1" />
      <circle cx="15" cy="6" r="2" />
      <circle cx="9" cy="12" r="2" />
      <circle cx="17" cy="18" r="2" />
    </>
  ),
  // base de datos con flecha circular (respaldo)
  respaldos: (
    <>
      <ellipse cx="10" cy="5" rx="7" ry="2.5" />
      <path d="M3 5v12c0 1.4 3.1 2.5 7 2.5M17 5v5M3 11c0 1.4 3.1 2.5 7 2.5" />
      <path d="M21 17a4 4 0 1 1-1.2-2.8M21 13v2.5h-2.5" />
    </>
  ),
  // gráfico de barras
  reportes: (
    <>
      <path d="M3 3v18h18" />
      <path d="M7 17v-5M11 17V8M15 17v-7M19 17V5" />
    </>
  ),
  // candado (módulo o aplicativo sin acceso)
  candado: (
    <>
      <rect x="5" y="11" width="14" height="10" rx="2" />
      <path d="M8 11V8a4 4 0 0 1 8 0v3M12 15v2" />
    </>
  ),
  // reserva para aplicativos sin icono propio
  generico: (
    <>
      <rect x="4" y="4" width="16" height="16" rx="2" />
      <path d="M8 9h8M8 13h8M8 17h5" />
    </>
  ),
};

export default function Icono({ nombre, className = '' }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {trazos[nombre] ?? trazos.generico}
    </svg>
  );
}
