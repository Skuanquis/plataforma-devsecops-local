const { ErrorHttp } = require('../errores');

function crearRepositorioMemoria(productosIniciales = []) {
  const productos = productosIniciales.map((producto, indice) => ({ id: indice + 1, ...producto }));
  const pedidos = [];

  return {
    async verificar() {
      return true;
    },

    async listarProductos() {
      return productos;
    },

    async obtenerProducto(id) {
      return productos.find((producto) => producto.id === id) ?? null;
    },

    async crearProducto({ nombre, precio, stock }) {
      const producto = { id: productos.length + 1, nombre, precio, stock };
      productos.push(producto);
      return producto;
    },

    async listarPedidos() {
      return pedidos;
    },

    async crearPedido({ productoId, cantidad }) {
      const producto = productos.find((p) => p.id === productoId);
      if (!producto) throw new ErrorHttp(404, 'Producto no encontrado');
      if (producto.stock < cantidad) throw new ErrorHttp(409, 'Stock insuficiente');

      producto.stock -= cantidad;
      const pedido = {
        id: pedidos.length + 1,
        productoId,
        cantidad,
        total: Number((producto.precio * cantidad).toFixed(2)),
        creadoEn: new Date().toISOString(),
      };
      pedidos.push(pedido);
      return pedido;
    },

    async cerrar() {},
  };
}

module.exports = { crearRepositorioMemoria };
