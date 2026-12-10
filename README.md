# PGMZ · Demo

Demo del sistema de inventario, facturación y administración para una tienda de abarrotes (PGMZ).
Corre **completa en el navegador**, sin servidor:

- **Interfaz:** la misma aplicación React del sistema.
- **Backend:** el mismo código Node/Express, que corre en el navegador.
- **Base de datos:** el mismo esquema PostgreSQL, que funciona con [PGlite](https://pglite.dev), PostgreSQL compilado a WebAssembly.

Así las reglas de negocio de la demo son las reales: inventario, kardex, CAI, permisos, créditos y reportes.

## Probarla

| Usuario  | Contraseña  | Perfil                                   |
|----------|-------------|------------------------------------------|
| `admin`  | `admin123`  | Administrador (todo)                     |
| `cajero` | `cajero123` | Cajero (ventas, caja, clientes)          |

- Los datos de ejemplo son inventados: productos, proveedores, clientes, compras y ventas del día.
- Lo que hagas se guarda **solo en tu navegador**, en IndexedDB.
- Para volver a los datos de ejemplo, usa **Reiniciar datos** en el aviso «Demo» de la esquina inferior derecha.
- La primera carga descarga el motor de PostgreSQL (unos 15 MB, el navegador lo guarda en caché) y crea la base en pocos segundos.

**No disponible en la demo:** los respaldos, porque necesitan el servicio del servidor. La pantalla se ve, pero indica que el servicio no está funcionando.

## Correrla en local

```sh
npm install
npm run dev        # http://localhost:5180/pgmz-demo/
npm run build      # genera dist/ (lo que se publica)
npm run preview    # sirve dist/ para revisarlo
```

## Publicarla en GitHub Pages

1. Sube este contenido a la rama `main` de un repositorio público.
2. En el repositorio, entra a **Settings → Pages → Build and deployment → Source** y elige **GitHub Actions**.
3. El flujo `.github/workflows/gha_publicarPaginas.yml` construye y publica la demo en cada push a `main`. También puedes correrlo a mano desde **Actions**.
   - Queda en `https://<usuario>.github.io/<repositorio>/`.
   - Si el repositorio se llama `<usuario>.github.io`, cambia `DEMO_BASE` a `/` en el flujo.

## Cómo está armada

```
src/          copia de frontend/src (la aplicación, sin cambios)
servidor/     copia de backend/src (el backend real)
database/     copia de database/init/*.sql (esquema, funciones, triggers, vistas y datos base)
public/       copia de frontend/public
simulador/    lo propio de la demo
  sim_arranque.js     entrada: prepara la base y el backend, luego carga src/app_main.jsx
  sim_baseDatos.js    PGlite en IndexedDB; crea la base la primera vez y la reinicia
  sim_datosDemo.sql   datos de ejemplo (negocio, productos, existencias, compras, clientes)
  sim_semilla.js      ventas de ejemplo hechas por la API, con un turno de caja abierto
  sim_fetch.js        intercepta fetch hacia la API y lo atiende el backend simulado
  sim_servidor.js     monta las rutas de servidor/ (equivale a srv_app.js)
  sim_express.js      reemplazo mínimo de Express (Router, req, res)
  sim_pg.js           reemplazo de la librería pg sobre PGlite
  sim_crypto.js       reemplazo de node:crypto (tokens y SHA-256)
  reemplazos/         módulos de servidor/ que no corren en el navegador (entorno, respaldos, límite por IP)
  sty_demo.css        pantalla de carga y aviso de la demo
```

- `vite.config.js` hace los reemplazos:
  - cambia `express`, `pg` y `node:crypto` por los de `simulador/`;
  - cambia los módulos de `reemplazos/`;
  - apunta la API del frontend (`VITE_API_URL`) al backend simulado;
  - copia `index.html` a `404.html`, para que los enlaces directos funcionen en GitHub Pages.

## Actualizarla desde el proyecto principal

Esta carpeta nace dentro del proyecto principal, en `demo/`. Cuando el sistema cambie, corre:

```sh
npm run sincronizar
```

- Vuelve a copiar `src/`, `servidor/`, `database/`, `public/` e `index.html`, y toma la versión de `backend/package.json`.
- No toca `simulador/`.
- Si el esquema cambió, la demo descarta la base guardada en el navegador de cada visitante y la crea de nuevo.
- Si el backend empieza a usar algo de Node o de Express que el simulador no tiene, hay que agregarlo en `simulador/`.
