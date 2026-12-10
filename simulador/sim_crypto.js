// Reemplazo de «node:crypto» con lo que usa servidor/: randomBytes, randomUUID y createHash('sha256').
// El backend calcula el hash del token de forma síncrona, por eso SHA-256 va en JavaScript puro
// (crypto.subtle del navegador solo es asíncrono).

class Bytes extends Uint8Array {
  toString(codificacion) {
    if (codificacion === 'hex') return [...this].map((b) => b.toString(16).padStart(2, '0')).join('');
    if (codificacion === 'base64url' || codificacion === 'base64') {
      const b64 = btoa(String.fromCharCode(...this));
      return codificacion === 'base64' ? b64 : b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    }
    return new TextDecoder().decode(this);
  }
}

export function randomBytes(n) {
  const b = new Bytes(n);
  crypto.getRandomValues(b);
  return b;
}

export const randomUUID = () => crypto.randomUUID();

const K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01,
  0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc,
  0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147,
  0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070, 0x19a4c116, 0x1e376c08,
  0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208,
  0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

function sha256(datos) {
  const largo = datos.length;
  const total = Math.ceil((largo + 9) / 64) * 64;
  const m = new Uint8Array(total);
  m.set(datos);
  m[largo] = 0x80;
  const vista = new DataView(m.buffer);
  vista.setUint32(total - 4, (largo * 8) >>> 0);
  vista.setUint32(total - 8, Math.floor((largo * 8) / 2 ** 32));
  const h = new Uint32Array([0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]);
  const w = new Uint32Array(64);
  const rot = (x, n) => (x >>> n) | (x << (32 - n));
  for (let i = 0; i < total; i += 64) {
    for (let t = 0; t < 16; t++) w[t] = vista.getUint32(i + t * 4);
    for (let t = 16; t < 64; t++) {
      const s0 = rot(w[t - 15], 7) ^ rot(w[t - 15], 18) ^ (w[t - 15] >>> 3);
      const s1 = rot(w[t - 2], 17) ^ rot(w[t - 2], 19) ^ (w[t - 2] >>> 10);
      w[t] = (w[t - 16] + s0 + w[t - 7] + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, hh] = h;
    for (let t = 0; t < 64; t++) {
      const t1 = (hh + (rot(e, 6) ^ rot(e, 11) ^ rot(e, 25)) + ((e & f) ^ (~e & g)) + K[t] + w[t]) >>> 0;
      const t2 = ((rot(a, 2) ^ rot(a, 13) ^ rot(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) >>> 0;
      hh = g;
      g = f;
      f = e;
      e = (d + t1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (t1 + t2) >>> 0;
    }
    h[0] += a; h[1] += b; h[2] += c; h[3] += d; h[4] += e; h[5] += f; h[6] += g; h[7] += hh;
  }
  const salida = new Bytes(32);
  const vs = new DataView(salida.buffer);
  h.forEach((v, i) => vs.setUint32(i * 4, v));
  return salida;
}

export function createHash(algoritmo) {
  if (algoritmo !== 'sha256') throw new Error(`Algoritmo no disponible en la demo: ${algoritmo}`);
  const partes = [];
  const hash = {
    update(dato) {
      partes.push(typeof dato === 'string' ? new TextEncoder().encode(dato) : new Uint8Array(dato));
      return hash;
    },
    digest(codificacion) {
      const todo = new Uint8Array(partes.reduce((n, p) => n + p.length, 0));
      let i = 0;
      for (const p of partes) {
        todo.set(p, i);
        i += p.length;
      }
      const r = sha256(todo);
      return codificacion ? r.toString(codificacion) : r;
    },
  };
  return hash;
}

export default { randomBytes, randomUUID, createHash };
