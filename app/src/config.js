const os = require('node:os');
const { version } = require('../package.json');

function cargarConfig(env = process.env) {
  return {
    puerto: Number(env.PORT ?? 3000),
    instancia: env.INSTANCIA ?? os.hostname(),
    version: env.APP_VERSION ?? version,
    nivelLog: env.LOG_LEVEL ?? 'info',
    caosHabilitado: env.CAOS_HABILITADO === 'true',
    db: env.DB_HOST
      ? {
          host: env.DB_HOST,
          puerto: Number(env.DB_PORT ?? 5432),
          base: env.DB_NAME ?? 'ventas',
        }
      : null,
    vault: env.VAULT_ADDR
      ? {
          direccion: env.VAULT_ADDR,
          archivoToken: env.VAULT_TOKEN_FILE ?? '/vault/token/app-token',
          ruta: env.VAULT_SECRET_PATH ?? 'secret/data/ventas/db',
        }
      : null,
  };
}

module.exports = { cargarConfig };
