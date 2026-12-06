const { cargarConfig } = require('./config');
const { crearLogger } = require('./logger');
const { crearApp } = require('./app');
const { crearRepositorioMemoria } = require('./repositorios/memoria');
const { crearRepositorioPostgres } = require('./repositorios/postgres');
const { leerCredencialesDb, conReintentos } = require('./secretos');

const productosDemo = [
  { nombre: 'Teclado mecánico', precio: 450, stock: 50 },
  { nombre: 'Monitor 24 pulgadas', precio: 1350, stock: 20 },
];

async function crearRepositorio(config, logger) {
  if (!config.db) {
    logger.warn('Sin base de datos configurada, se usa almacenamiento en memoria');
    return crearRepositorioMemoria(productosDemo);
  }

  const credenciales = await conReintentos(() => leerCredencialesDb(config.vault), { logger });
  logger.info({ ruta: config.vault.ruta }, 'Credenciales de base de datos obtenidas desde Vault');

  const repositorio = crearRepositorioPostgres({ ...config.db, ...credenciales });
  await conReintentos(() => repositorio.verificar(), { logger });
  return repositorio;
}

async function iniciar() {
  const config = cargarConfig();
  const logger = crearLogger(config);
  const repositorio = await crearRepositorio(config, logger);
  const app = crearApp({ config, logger, repositorio });

  const servidor = app.listen(config.puerto, () => {
    logger.info({ puerto: config.puerto, caos: config.caosHabilitado }, 'Servicio iniciado');
  });

  const apagar = (senal) => {
    logger.info({ senal }, 'Apagando el servicio');
    setTimeout(() => process.exit(1), 10000).unref();
    servidor.close(() => repositorio.cerrar().finally(() => process.exit(0)));
  };

  process.on('SIGTERM', apagar);
  process.on('SIGINT', apagar);
}

iniciar().catch((error) => {
  console.error(JSON.stringify({ level: 'fatal', message: 'No se pudo iniciar el servicio', error: error.message }));
  process.exit(1);
});
