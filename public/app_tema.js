// Aplica el tema guardado (o el del sistema operativo) antes de pintar, sin parpadeo.
// Es un archivo aparte (no un <script> en línea) para que la política de seguridad de contenido
// (Content-Security-Policy de nginx) pueda prohibir los scripts en línea.
try {
  var t = localStorage.getItem('pgmz.tema');
  if (t !== 'light' && t !== 'dark') {
    t = matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }
  document.documentElement.dataset.theme = t;
} catch (e) {}
