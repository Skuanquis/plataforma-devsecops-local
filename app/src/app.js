const express = require('express');
const pinoHttp = require('pino-http');
const { ErrorHttp } = require('./errores');
const { crearMetricas } = require('./metricas');
const { rutasProductos } = require('./rutas/productos');
const { rutasPedidos } = require('./rutas/pedidos');
const { rutasCaos, efectosCaos } = require('./rutas/caos');

const rutasInternas = new Set(['/health', '/ready', '/metrics']);

function crearApp({ config, logger, repositorio, metricas = crearMetricas() }) {
  const app = express();
  const estado = { sano: true, erroresHasta: 0, lentoHasta: 0 };

  metricas.registrarInstancia(config.version, config.instancia);

  app.disable('x-powered-by');
  app.use(express.json({ limit: '10kb' }));
  app.use(
    pinoHttp({
      logger,
      autoLogging: { ignore: (req) => rutasInternas.has(req.url) },
      customLogLevel: (req, res, error) => {
        if (error || res.statusCode >= 500) return 'error';
        if (res.statusCode >= 400) return 'warn';
        return 'info';
      },
      customSuccessMessage: (req, res) => `${req.method} ${req.originalUrl} ${res.statusCode}`,
      customErrorMessage: (req, res) => `${req.method} ${req.originalUrl} ${res.statusCode}`,
      serializers: {
        req: (req) => ({ method: req.method, url: req.url, remoteAddress: req.remoteAddress }),
        res: (res) => ({ statusCode: res.statusCode }),
      },
    }),
  );
  app.use(metricas.middleware);
  app.use((req, res, next) => {
    res.set('X-Instancia', config.instancia);
    next();
  });

  app.get('/health', (req, res) => {
    if (!estado.sano) return res.status(503).json({ status: 'DOWN', instancia: config.instancia });
    res.json({ status: 'UP', instancia: config.instancia, version: config.version, uptime: process.uptime() });
  });

  app.get('/ready', async (req, res) => {
    try {
      await repositorio.verificar();
      res.json({ status: 'READY' });
    } catch (error) {
      req.log.error({ detalle: error.message }, 'La base de datos no responde');
      res.status(503).json({ status: 'NOT_READY' });
    }
  });

  app.get('/metrics', async (req, res) => {
    res.type(metricas.registro.contentType).send(await metricas.registro.metrics());
  });

  app.use('/api/v1', efectosCaos(estado));

  app.get('/api/v1/info', (req, res) => {
    res.json({ servicio: 'ventas-api', version: config.version, instancia: config.instancia });
  });

  app.use('/api/v1/productos', rutasProductos({ repositorio, logger }));
  app.use('/api/v1/pedidos', rutasPedidos({ repositorio, logger, metricas }));

  if (config.caosHabilitado) {
    app.use('/api/v1/caos', rutasCaos({ estado, logger }));
  }

  app.use((req, res) => {
    res.locals.rutaNoEncontrada = true;
    res.status(404).json({ error: 'Ruta no encontrada' });
  });

  app.use((error, req, res, next) => {
    if (res.headersSent) return next(error);
    if (error.type === 'entity.parse.failed') {
      return res.status(400).json({ error: 'JSON inválido' });
    }
    if (error instanceof ErrorHttp) {
      return res.status(error.estado).json({ error: error.message });
    }
    req.log.error({ err: error }, 'Error no controlado');
    res.status(500).json({ error: 'Error interno del servidor' });
  });

  return app;
}

module.exports = { crearApp };
