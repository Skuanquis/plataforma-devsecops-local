const { Router } = require('express');
const { ErrorHttp } = require('../errores');

function validarProducto({ nombre, precio, stock = 0 } = {}) {
  if (typeof nombre !== 'string' || nombre.trim().length === 0 || nombre.length > 80) {
    throw new ErrorHttp(400, 'El nombre es obligatorio y debe tener como máximo 80 caracteres');
  }
  if (typeof precio !== 'number' || !Number.isFinite(precio) || precio <= 0) {
    throw new ErrorHttp(400, 'El precio debe ser un número mayor que cero');
  }
  if (!Number.isInteger(stock) || stock < 0) {
    throw new ErrorHttp(400, 'El stock debe ser un entero mayor o igual a cero');
  }
  return { nombre: nombre.trim(), precio, stock };
}

function leerId(valor) {
  const id = Number(valor);
  if (!Number.isInteger(id) || id <= 0) throw new ErrorHttp(400, 'Identificador inválido');
  return id;
}

function rutasProductos({ repositorio, logger }) {
  const router = Router();

  router.get('/', async (req, res) => {
    res.json(await repositorio.listarProductos());
  });

  router.get('/:id', async (req, res) => {
    const producto = await repositorio.obtenerProducto(leerId(req.params.id));
    if (!producto) throw new ErrorHttp(404, 'Producto no encontrado');
    res.json(producto);
  });

  router.post('/', async (req, res) => {
    const producto = await repositorio.crearProducto(validarProducto(req.body));
    logger.info({ productoId: producto.id, nombre: producto.nombre }, 'Producto registrado');
    res.status(201).json(producto);
  });

  return router;
}

module.exports = { rutasProductos, leerId };
