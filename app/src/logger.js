const pino = require('pino');

function crearLogger({ nivelLog, instancia, version }) {
  return pino({
    level: nivelLog,
    messageKey: 'message',
    base: { servicio: 'ventas-api', instancia, version },
    timestamp: pino.stdTimeFunctions.isoTime,
    formatters: {
      level: (nivel) => ({ level: nivel }),
    },
  });
}

module.exports = { crearLogger };
