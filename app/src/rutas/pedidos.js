const { Router } = require('express');
const { ErrorHttp } = require('../errores');
const { leerId } = require('./productos');

function validarPedido({ productoId, cantidad } = {}) {
  if (!Number.isInteger(cantidad) || cantidad <= 0 || cantidad > 100) {
    throw new ErrorHttp(400, 'La cantidad debe ser un entero entre 1 y 100');
  }
  return { productoId: leerId(productoId), cantidad };
}

function rutasPedidos({ repositorio, logger, metricas }) {
  const router = Router();

  router.get('/', async (req, res) => {
    res.json(await repositorio.listarPedidos());
  });

  router.post('/', async (req, res) => {
    const datos = validarPedido(req.body);
    try {
      const pedido = await repositorio.crearPedido(datos);
      metricas.registrarPedido(pedido);
      logger.info({ pedidoId: pedido.id, productoId: pedido.productoId, total: pedido.total }, 'Pedido registrado');
      res.status(201).json(pedido);
    } catch (error) {
      if (error instanceof ErrorHttp) {
        logger.warn({ ...datos, motivo: error.message }, 'Pedido rechazado');
      }
      throw error;
    }
  });

  return router;
}

module.exports = { rutasPedidos };
