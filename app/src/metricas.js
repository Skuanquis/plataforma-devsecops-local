const client = require('prom-client');

function normalizarRuta(req, res) {
  if (res.locals.rutaNoEncontrada) return 'no_encontrada';
  return req.originalUrl.split('?')[0].replace(/\/\d+(?=\/|$)/g, '/:id');
}

function crearMetricas() {
  const registro = new client.Registry();
  client.collectDefaultMetrics({ register: registro });

  const peticiones = new client.Counter({
    name: 'http_requests_total',
    help: 'Total de peticiones HTTP atendidas',
    labelNames: ['metodo', 'ruta', 'codigo'],
    registers: [registro],
  });

  const duracion = new client.Histogram({
    name: 'http_request_duration_seconds',
    help: 'Duración de las peticiones HTTP en segundos',
    labelNames: ['metodo', 'ruta', 'codigo'],
    buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2, 5],
    registers: [registro],
  });

  const enCurso = new client.Gauge({
    name: 'http_requests_in_progress',
    help: 'Peticiones HTTP en curso',
    registers: [registro],
  });

  const pedidosCreados = new client.Counter({
    name: 'pedidos_creados_total',
    help: 'Pedidos registrados correctamente',
    registers: [registro],
  });

  const montoPedidos = new client.Counter({
    name: 'pedidos_monto_total',
    help: 'Monto acumulado de los pedidos registrados',
    registers: [registro],
  });

  const instancia = new client.Gauge({
    name: 'app_info',
    help: 'Versión e instancia de la aplicación',
    labelNames: ['version', 'instancia'],
    registers: [registro],
  });

  function middleware(req, res, next) {
    if (req.path === '/metrics') return next();

    enCurso.inc();
    const fin = duracion.startTimer();
    res.on('finish', () => {
      const etiquetas = { metodo: req.method, ruta: normalizarRuta(req, res), codigo: res.statusCode };
      fin(etiquetas);
      peticiones.inc(etiquetas);
      enCurso.dec();
    });
    next();
  }

  return {
    registro,
    middleware,
    registrarPedido(pedido) {
      pedidosCreados.inc();
      montoPedidos.inc(pedido.total);
    },
    registrarInstancia(version, nombre) {
      instancia.set({ version, instancia: nombre }, 1);
    },
  };
}

module.exports = { crearMetricas };
