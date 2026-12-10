// Error con código HTTP y mensaje pensado para mostrarse al usuario.
// Uso: throw new ErrorApi(404, 'El producto no existe.');
export class ErrorApi extends Error {
  constructor(estado, mensaje, detalles) {
    super(mensaje);
    this.name = 'ErrorApi';
    this.estado = estado;
    this.detalles = detalles;
  }
}
