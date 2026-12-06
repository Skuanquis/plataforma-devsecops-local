const { Router } = require('express');

function leerSegundos(valor) {
  const segundos = Number(valor ?? 60);
  return Number.isFinite(segundos) && segundos > 0 ? Math.min(segundos, 600) : 60;
}

function rutasCaos({ estado, logger }) {
  const router = Router();

  router.post('/caida', (req, res) => {
    logger.error('Caída forzada del proceso');
    res.status(202).json({ accion: 'caida' });
    setTimeout(() => process.exit(1), 100);
  });

  router.post('/enfermo', (req, res) => {
    estado.sano = false;
    logger.error('La instancia deja de responder al chequeo de salud');
    res.status(202).json({ accion: 'enfermo' });
  });

  router.post('/errores', (req, res) => {
    const segundos = leerSegundos(req.query.segundos);
    estado.erroresHasta = Date.now() + segundos * 1000;
    logger.warn({ segundos }, 'Modo de errores activado');
    res.status(202).json({ accion: 'errores', segundos });
  });

  router.post('/lento', (req, res) => {
    const segundos = leerSegundos(req.query.segundos);
    estado.lentoHasta = Date.now() + segundos * 1000;
    logger.warn({ segundos }, 'Modo lento activado');
    res.status(202).json({ accion: 'lento', segundos });
  });

  router.post('/recuperar', (req, res) => {
    Object.assign(estado, { sano: true, erroresHasta: 0, lentoHasta: 0 });
    logger.info('Instancia recuperada');
    res.json({ accion: 'recuperar' });
  });

  return router;
}

function efectosCaos(estado) {
  return async (req, res, next) => {
    if (req.path.startsWith('/caos')) return next();

    if (Date.now() < estado.lentoHasta) {
      await new Promise((resolver) => setTimeout(resolver, 700 + Math.random() * 800));
    }
    if (Date.now() < estado.erroresHasta) {
      return res.status(503).json({ error: 'Servicio degradado' });
    }
    next();
  };
}

module.exports = { rutasCaos, efectosCaos };
