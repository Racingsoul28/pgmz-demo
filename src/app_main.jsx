import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router';

// Hojas de estilo (el orden importa: primero variables, luego componentes, al final pantallas).
// Cada hoja usa un prefijo de clase propio, indicado al lado.
import './styles/sty_colores.css'; //     variables de color por tema (sin clases)
import './styles/sty_fuentes.css'; //     tipografía              gen_
import './styles/sty_general.css'; //     base y utilidades       gen_
import './styles/sty_botones.css'; //     botones                 btn_
import './styles/sty_formularios.css'; // campos y mensajes       inp_
import './styles/sty_etiquetas.css'; //   etiquetas e indicadores eti_
import './styles/sty_tablas.css'; //      tablas                  tbl_
import './styles/sty_estructura.css'; //  menú, barra, tarjetas   lay_
import './styles/sty_dialogos.css'; //    ventanas modales        dlg_
import './styles/sty_pestanas.css'; //    pestañas abiertas       pst_
import './styles/sty_login.css'; //       pantalla de login       lgn_
import './styles/sty_inicio.css'; //      pantalla de inicio      ini_
import './styles/sty_modulos.css'; //      pantalla de módulo      mod_
import './styles/sty_usuarios.css'; //     pantalla de usuarios    usr_
import './styles/sty_permisos.css'; //     pantalla de permisos    prm_
import './styles/sty_parametros.css'; //   pantalla de parámetros  par_
import './styles/sty_sucursales.css'; //   pantallas de sucursales suc_
import './styles/sty_productos.css'; //    pantallas de productos  pro_ (y estructura común de Catálogos)
import './styles/sty_contactos.css'; //    tarjeta de contactos    cnt_
import './styles/sty_proveedores.css'; //  pantallas de proveedores prv_
import './styles/sty_clientes.css'; //     pantallas de clientes   cli_
import './styles/sty_operacion.css'; //    pantallas de operación  ope_
import './styles/sty_impresion.css'; //    documentos impresos     imp_
import './styles/sty_respaldos.css'; //    pantalla de respaldos   res_ (y aviso de mantenimiento)
import './styles/sty_reportes.css'; //     reportes (pantalla e impresión) rep_
import './styles/sty_acceso.css'; //       módulos sin acceso      acc_

import { AuthProvider } from './auth/ctx_auth.jsx';
import { SistemaProvider } from './ctx_sistema.jsx';
import App from './app_rutas.jsx';

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <BrowserRouter basename={import.meta.env.BASE_URL}>
      <SistemaProvider>
        <AuthProvider>
          <App />
        </AuthProvider>
      </SistemaProvider>
    </BrowserRouter>
  </StrictMode>
);
