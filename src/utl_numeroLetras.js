// Monto en letras para la factura (requisito del SAR): 1234.5 → «UN MIL DOSCIENTOS TREINTA Y CUATRO LEMPIRAS CON 50/100».
const UNIDADES = ['', 'UN', 'DOS', 'TRES', 'CUATRO', 'CINCO', 'SEIS', 'SIETE', 'OCHO', 'NUEVE', 'DIEZ', 'ONCE', 'DOCE', 'TRECE', 'CATORCE', 'QUINCE', 'DIECISÉIS', 'DIECISIETE', 'DIECIOCHO', 'DIECINUEVE', 'VEINTE', 'VEINTIÚN', 'VEINTIDÓS', 'VEINTITRÉS', 'VEINTICUATRO', 'VEINTICINCO', 'VEINTISÉIS', 'VEINTISIETE', 'VEINTIOCHO', 'VEINTINUEVE'];
const DECENAS = ['', '', '', 'TREINTA', 'CUARENTA', 'CINCUENTA', 'SESENTA', 'SETENTA', 'OCHENTA', 'NOVENTA'];
const CENTENAS = ['', 'CIENTO', 'DOSCIENTOS', 'TRESCIENTOS', 'CUATROCIENTOS', 'QUINIENTOS', 'SEISCIENTOS', 'SETECIENTOS', 'OCHOCIENTOS', 'NOVECIENTOS'];

function hastaMil(n) {
  if (n === 0) return '';
  if (n === 100) return 'CIEN';
  const c = Math.floor(n / 100);
  const r = n % 100;
  let texto = CENTENAS[c];
  if (r) {
    const dec = r < 30 ? UNIDADES[r] : `${DECENAS[Math.floor(r / 10)]}${r % 10 ? ` Y ${UNIDADES[r % 10]}` : ''}`;
    texto = texto ? `${texto} ${dec}` : dec;
  }
  return texto;
}

export function enteroEnLetras(n) {
  if (n === 0) return 'CERO';
  const partes = [];
  const millones = Math.floor(n / 1e6);
  const miles = Math.floor((n % 1e6) / 1000);
  const resto = n % 1000;
  if (millones) partes.push(millones === 1 ? 'UN MILLÓN' : `${enteroEnLetras(millones)} MILLONES`);
  if (miles) partes.push(`${hastaMil(miles)} MIL`);
  if (resto) partes.push(hastaMil(resto));
  return partes.join(' ');
}

export function montoEnLetras(monto, moneda = { singular: 'LEMPIRA', plural: 'LEMPIRAS' }) {
  const centavos = Math.round(Math.abs(monto) * 100);
  const entero = Math.floor(centavos / 100);
  const fraccion = String(centavos % 100).padStart(2, '0');
  const de = entero >= 1e6 && entero % 1e6 === 0 ? ' DE' : ''; // «un millón de lempiras»
  return `${enteroEnLetras(entero)}${de} ${entero === 1 ? moneda.singular : moneda.plural} CON ${fraccion}/100`;
}
