# Operaciones en producción

Se implementan los tres mecanismos del enunciado.

## 1. Gestión de fallos y caídas

| Mecanismo | Configuración | Qué resuelve |
|---|---|---|
| Política de reinicio | `restart: unless-stopped` en todos los servicios de larga duración | Si el proceso termina (error, OOM, `exit 1`), Docker lo vuelve a levantar |
| Healthcheck de la imagen | `HEALTHCHECK` en `app/Dockerfile` contra `/health` cada 10 s | Docker sabe si el proceso está vivo pero no responde |
| Autoheal | servicio `autoheal`, etiqueta `autoheal=true` | Docker no reinicia contenedores `unhealthy`; autoheal sí lo hace |
| Healthchecks de infraestructura | postgres, vault, balanceador, prometheus, alertmanager, grafana, elasticsearch, kibana | Orden de arranque con `depends_on: condition: service_healthy` |
| Reintentos al arrancar | `conReintentos` en `app/src/secretos.js` | La API espera a Vault y PostgreSQL en lugar de fallar al primer intento |
| Readiness | `/ready` comprueba la base de datos | Distingue "proceso vivo" de "puede atender pedidos" |
| Failover en el balanceador | `max_fails=2 fail_timeout=10s`, `proxy_next_upstream error timeout http_502 http_503 http_504` | Si una instancia falla o responde 503, nginx reintenta la petición en otra |
| Resolución dinámica | `resolver 127.0.0.11` y `server appN:3000 resolve` | nginx sigue a las instancias aunque cambien de IP al recrearse |
| Apagado ordenado | manejo de `SIGTERM` en `app/src/servidor.js` | Termina las peticiones en curso y cierra el pool antes de salir |
| Alertas | reglas de Prometheus + Alertmanager | El equipo se entera por correo de la caída y de su resolución |

### Simulación de fallos

`scripts/simular-fallos.sh` genera tráfico continuo contra el balanceador mientras provoca cada fallo y al
final informa cuántas peticiones de clientes fallaron:

| Escenario | Cómo se provoca | Resultado esperado |
|---|---|---|
| `caida` | `POST /api/v1/caos/caida` en app1 (`process.exit(1)`) | Docker reinicia app1 (sube `RestartCount`) y los clientes no ven errores |
| `enfermo` | `POST /api/v1/caos/enfermo` en app2 (`/health` responde 503) | app2 pasa a `unhealthy` y autoheal la reinicia |
| `detenida` | `docker stop app3` | Se dispara `InstanciaCaida`, llega el correo a Mailpit; al arrancarla llega el de resolución |
| `errores` | `POST /api/v1/caos/errores?segundos=90` en app1 | app1 responde 503, nginx reintenta en otra instancia, se dispara `TasaDeErroresAlta` |
| `lento` | `POST /api/v1/caos/lento?segundos=90` en todas | Se dispara `LatenciaAlta` y se ve el salto en el panel de percentiles |

Las rutas de caos solo existen si `CAOS_HABILITADO=true` y el balanceador las bloquea con 403, por eso el
script las invoca con `docker exec` desde dentro de cada contenedor.

```bash
bash scripts/simular-fallos.sh            # todos los escenarios (unos 6 minutos)
bash scripts/simular-fallos.sh detenida   # solo uno
```

## 2. Balanceo de carga y escalabilidad

- Tres instancias idénticas (`app1`, `app2`, `app3`) definidas con un ancla YAML (`x-app`) para que compartan
  imagen, límites y endurecimiento.
- nginx reparte con `least_conn` y mantiene conexiones persistentes con el upstream (`keepalive 32`).
- Cada respuesta incluye la cabecera `X-Instancia`, y `/api/v1/info` devuelve qué instancia atendió.
- El panel **Peticiones por instancia** de Grafana muestra el reparto en tiempo real.

Prueba de carga con k6 (rampa hasta 40 usuarios virtuales durante 3 minutos):

```bash
docker run --rm --network plataforma_frontal -v "$(pwd)/pruebas:/pruebas" grafana/k6:1.8.3 run /pruebas/carga.js
```

Los umbrales del script exigen menos de 1 % de errores, p95 menor a 500 ms y que las tres instancias reciban
tráfico (`respuestas_por_instancia{instancia:appN}`).

## 3. Releases con el pipeline

El flujo completo de una versión es: **versión → compilación → pruebas → escaneo → entrega → despliegue**.

1. Se actualiza `version` en `app/package.json` y se crea el tag `vX.Y.Z`.
2. El job **Versión** valida que el tag coincida con `package.json`.
3. **Lint y pruebas** y **Seguridad** se ejecutan en paralelo.
4. **Imagen** construye `ghcr.io/skuanquis/ventas-api:X.Y.Z` con la versión dentro (`APP_VERSION`), la
   escanea, aplica la puerta de vulnerabilidades críticas, genera el SBOM y la publica en GHCR.
5. **Publicar release** crea el release en GitHub con el SBOM y el reporte de Trivy adjuntos.
6. **Despliegue** se ejecuta en el runner self-hosted local (environment `produccion-local`) con
   `scripts/despliegue.sh`:
   - descarga la imagen nueva;
   - actualiza una instancia a la vez (`docker compose up -d --no-deps --no-build appN`) y espera a que esté
     `healthy` antes de pasar a la siguiente, así siempre hay al menos dos instancias atendiendo;
   - ejecuta `scripts/smoke-test.sh` contra el balanceador (versión correcta en todas las instancias,
     reparto entre instancias, consulta y alta de pedido, rutas internas bloqueadas);
   - si algo falla, vuelve a desplegar la versión anterior y marca el job como fallido;
   - si todo va bien, guarda la versión en `APP_VERSION` del `.env`.

En `main` (sin tag) el pipeline llega hasta publicar la imagen `X.Y.Z-<sha>`; en pull requests llega hasta el
escaneo, sin publicar nada.
