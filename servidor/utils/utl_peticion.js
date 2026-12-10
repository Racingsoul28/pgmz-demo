// Utilidades para leer datos de la petición HTTP.

// IP del cliente sin el prefijo IPv6 de las direcciones IPv4 (::ffff:192.168.1.10).
export function ipCliente(req) {
  return (req.ip ?? '').replace(/^::ffff:/, '').slice(0, 45) || null;
}
