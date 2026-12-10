// Reemplazo mínimo de Express para correr las rutas del backend dentro del navegador.
// Solo implementa lo que usa servidor/: Router (use/get/post/patch/delete con :parámetros),
// middlewares asíncronos que lanzan errores, manejador de errores de 4 parámetros,
// req.{method,path,originalUrl,params,query,body,ip,get()} y res.{status,json,set,on,download}.

function compilarRuta(ruta, prefijo) {
  const nombres = [];
  const partes = ruta === '/' ? '' : ruta.replace(/\/$/, '');
  const patron = partes
    .split('/')
    .map((p) => {
      if (p.startsWith(':')) {
        nombres.push(p.slice(1));
        return '([^/]+)';
      }
      return p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    })
    .join('/');
  return { exp: new RegExp(`^${patron}${prefijo ? '(?=/|$)' : '/?$'}`), nombres };
}

class Capa {
  constructor(metodo, ruta, manejadores, prefijo) {
    this.metodo = metodo; // null = use()
    this.manejadores = manejadores;
    this.prefijo = prefijo;
    Object.assign(this, compilarRuta(ruta, prefijo));
  }
}

function crearRouter() {
  const capas = [];

  // Recorre las capas que coinciden con `ruta` (relativa a este router). Devuelve una promesa
  // que se resuelve cuando la petición sale de este router (next() al final o error).
  async function despachar(req, res, ruta, errorEntrada) {
    let error = errorEntrada;
    for (const capa of capas) {
      if (res.terminada) return null;
      if (capa.metodo && capa.metodo !== req.method) continue;
      const m = capa.exp.exec(ruta);
      if (!m) continue;
      const params = { ...req.params };
      capa.nombres.forEach((n, i) => (params[n] = decodeURIComponent(m[i + 1])));
      const resto = capa.prefijo ? ruta.slice(m[0].length) || '/' : ruta;

      for (const h of capa.manejadores) {
        if (res.terminada) return null;
        const anterior = { params: req.params, path: req.path };
        req.params = params;
        req.path = resto;
        let siguiente = false;
        let errorSiguiente;
        const next = (e) => {
          siguiente = true;
          if (e && e !== 'route') errorSiguiente = e;
        };
        try {
          if (h.__esRouter) {
            // Un router anidado recibe también el error pendiente (puede tener su manejador).
            error = (await h.__despachar(req, res, resto, error)) ?? undefined;
            siguiente = !res.terminada;
          } else if (error) {
            if (h.length === 4) {
              await h(error, req, res, next);
              error = siguiente ? errorSiguiente : undefined;
            } else siguiente = true;
          } else if (h.length !== 4) {
            await h(req, res, next);
            if (errorSiguiente) error = errorSiguiente;
          } else siguiente = true;
        } catch (e) {
          error = e;
          siguiente = true;
        } finally {
          req.params = anterior.params;
          req.path = anterior.path;
        }
        if (!siguiente) return null;
      }
    }
    return error;
  }

  const router = {
    __esRouter: true,
    __despachar: despachar,
    use(...args) {
      const ruta = typeof args[0] === 'string' ? args.shift() : '/';
      capas.push(new Capa(null, ruta, args.flat(), true));
      return router;
    },
  };
  for (const metodo of ['get', 'post', 'patch', 'put', 'delete']) {
    router[metodo] = (ruta, ...manejadores) => {
      capas.push(new Capa(metodo.toUpperCase(), ruta, manejadores.flat(), false));
      return router;
    };
  }
  return router;
}

export function Router() {
  return crearRouter();
}

// ---- Petición y respuesta ------------------------------------------------------------------

export function crearPeticion({ metodo, url, encabezados, cuerpo }) {
  const u = new URL(url, 'http://demo');
  const query = {};
  for (const [k, v] of u.searchParams) query[k] = k in query ? [].concat(query[k], v) : v;
  const mapa = Object.fromEntries(Object.entries(encabezados ?? {}).map(([k, v]) => [k.toLowerCase(), v]));
  return {
    method: metodo,
    path: u.pathname,
    originalUrl: u.pathname + u.search,
    params: {},
    query,
    body: cuerpo,
    ip: '127.0.0.1',
    headers: mapa,
    get: (nombre) => mapa[nombre.toLowerCase()],
  };
}

export function crearRespuesta() {
  const oyentes = [];
  const res = {
    statusCode: 200,
    encabezados: {},
    cuerpo: undefined,
    terminada: false,
    headersSent: false,
    status(codigo) {
      res.statusCode = codigo;
      return res;
    },
    set(nombre, valor) {
      res.encabezados[nombre] = valor;
      return res;
    },
    setHeader(nombre, valor) {
      return res.set(nombre, valor);
    },
    json(datos) {
      res.cuerpo = JSON.stringify(datos);
      res.encabezados['Content-Type'] = 'application/json';
      return res.end();
    },
    send(datos) {
      if (typeof datos === 'object' && datos !== null) return res.json(datos);
      res.cuerpo = datos == null ? '' : String(datos);
      return res.end();
    },
    end() {
      res.terminada = true;
      res.headersSent = true;
      oyentes.forEach((f) => f());
      return res;
    },
    on(evento, f) {
      if (evento === 'finish') oyentes.push(f);
      return res;
    },
    download(_ruta, _nombre, _opciones, listo) {
      listo?.(new Error('No hay archivos en la demo.'));
    },
  };
  return res;
}

const express = { Router };
export default express;
