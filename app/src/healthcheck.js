const puerto = process.env.PORT ?? 3000;

fetch(`http://127.0.0.1:${puerto}/health`, { signal: AbortSignal.timeout(2000) })
  .then((respuesta) => process.exit(respuesta.ok ? 0 : 1))
  .catch(() => process.exit(1));
