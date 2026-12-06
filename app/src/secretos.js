const fs = require('node:fs/promises');

async function leerCredencialesDb({ direccion, archivoToken, ruta }) {
  const token = (await fs.readFile(archivoToken, 'utf8')).trim();
  const respuesta = await fetch(`${direccion}/v1/${ruta}`, {
    headers: { 'X-Vault-Token': token },
    signal: AbortSignal.timeout(3000),
  });

  if (!respuesta.ok) {
    throw new Error(`Vault respondió ${respuesta.status} al leer ${ruta}`);
  }

  const { data } = await respuesta.json();
  return { usuario: data.data.usuario, password: data.data.password };
}

async function conReintentos(funcion, { intentos = 10, esperaMs = 2000, logger } = {}) {
  for (let intento = 1; ; intento++) {
    try {
      return await funcion();
    } catch (error) {
      if (intento >= intentos) throw error;
      logger?.warn({ intento, detalle: error.message }, 'Reintentando conexión');
      await new Promise((resolver) => setTimeout(resolver, esperaMs));
    }
  }
}

module.exports = { leerCredencialesDb, conReintentos };
