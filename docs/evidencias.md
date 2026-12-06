# Evidencias

Resultados obtenidos al ejecutar la plataforma y el pipeline. Las salidas se copiaron tal cual de la terminal o
de los logs de GitHub Actions; las capturas están en [capturas/](capturas/).

## Resumen

| Requisito | Evidencia | Resultado |
|---|---|---|
| Pipeline completo | Ejecuciones en *Actions* para `main`, `v1.0.0` y `v1.1.0` | 6 jobs en verde |
| Bloqueo por vulnerabilidades | [PR #1](https://github.com/Skuanquis/plataforma-devsecops-local/pull/1) con imagen base antigua | Falla en la puerta de Trivy, no publica ni despliega |
| Políticas OPA | Conftest sobre copias debilitadas del Dockerfile y del compose | Detecta root, falta de `HEALTHCHECK` y `read_only` |
| Releases | [v1.0.0](https://github.com/Skuanquis/plataforma-devsecops-local/releases/tag/v1.0.0) y [v1.1.0](https://github.com/Skuanquis/plataforma-devsecops-local/releases/tag/v1.1.0) | Publicados con SBOM y desplegados en el runner local |
| Despliegue sin corte | Sondeo del balanceador durante el despliegue de 1.1.0 | 428 peticiones, 0 fallidas |
| Balanceo | Prueba de carga con k6 | 33 001 peticiones, 0 % de errores, p95 de 47 ms |
| Fallos | `scripts/simular-fallos.sh todos` | Reinicio automático, autoheal, alertas y correos |
| Métricas | Prometheus y dashboards de Grafana | Todos los objetivos `UP`, paneles con datos |
| Logs | Kibana Discover | Logs de las 3 instancias, nginx y PostgreSQL con `trace_id` |
| Trazas | Jaeger | Traza de `POST /api/v1/pedidos` con los spans de PostgreSQL |
| Secretos | Vault y `git grep` | Credenciales solo en Vault y en el `.env` ignorado |

## 1. Pipeline CI/CD

Ejecuciones registradas en GitHub Actions:

| Run | Rama o tag | Evento | Resultado |
|---|---|---|---|
| 47607188524 | `main` | push | success |
| 47607522688 | `demo/imagen-vulnerable` | pull_request | **failure** (puerta de Trivy) |
| 47607775431 | `main` | push | success |
| 47609800016 | `main` | push | success |
| 47609804482 | `v1.0.0` | push | success (release + despliegue) |
| 47610751071 | `main` | push | success |
| 47610753989 | `v1.1.0` | push | success (release + despliegue) |

Jobs del release `v1.1.0`:

```
✓ Versión in 3s
✓ Lint y pruebas in 13s
✓ Seguridad del código y la configuración in 48s
✓ Imagen, escaneo y publicación in 1m1s
✓ Publicar release in 12s
✓ Despliegue en producción local in 1m12s
```

![Pipeline del release](capturas/01-pipeline-release.png)

![Release publicado](capturas/04-release.png)

## 2. Bloqueo por vulnerabilidades críticas

El [PR #1](https://github.com/Skuanquis/plataforma-devsecops-local/pull/1) (rama `demo/imagen-vulnerable`)
cambia solo la imagen base del Dockerfile por una versión antigua:

```diff
-FROM node:22.23.5-alpine3.25
+FROM node:14.17.0-alpine3.13
```

Las pruebas y el análisis de código pasan, pero el job **Imagen, escaneo y publicación** se detiene en el paso
*Puerta de seguridad - bloquear vulnerabilidades críticas*, por lo que no se genera el SBOM, no se publica en
GHCR y los jobs de release y despliegue no se ejecutan:

```
Total: 4 (CRITICAL: 4)

│   Library    │ Vulnerability  │ Severity │ Status │ Installed Version │ Fixed Version │
├──────────────┼────────────────┼──────────┼────────┼───────────────────┼───────────────┤
│ apk-tools    │ CVE-2021-36159 │ CRITICAL │ fixed  │ 2.12.5-r0         │ 2.12.6-r0     │
│ libcrypto1.1 │ CVE-2021-3711  │ CRITICAL │ fixed  │ 1.1.1k-r0         │ 1.1.1l-r0     │
│ libssl1.1    │ CVE-2021-3711  │ CRITICAL │ fixed  │ 1.1.1k-r0         │ 1.1.1l-r0     │
│ zlib         │ CVE-2022-37434 │ CRITICAL │ fixed  │ 1.2.11-r3         │ 1.2.12-r2     │
##[error]Process completed with exit code 1.
```

```
Versión                                  pass
Lint y pruebas                           pass
Seguridad del código y la configuración  pass
Imagen, escaneo y publicación            fail
Publicar release                         skipping
Despliegue en producción local           skipping
```

El PR queda abierto como evidencia y no se fusiona.

![Pipeline bloqueado](capturas/02-pipeline-bloqueado.png)

![Puerta de Trivy](capturas/03-puerta-trivy.png)

Con la imagen real (`node:22.23.5-alpine3.25` + `apk upgrade`), la misma puerta pasa: Trivy reporta 0
vulnerabilidades críticas tanto en la capa de Alpine como en cada dependencia de Node.

## 3. Políticas OPA con Conftest

En el pipeline las políticas pasan sobre los archivos reales. Para comprobar que realmente bloquean se
ejecutaron contra copias debilitadas: el Dockerfile con `USER root` y sin `HEALTHCHECK`, y el compose sin
`read_only` en el ancla `x-endurecido`.

```
FAIL - app/Dockerfile - main - El Dockerfile debe definir un HEALTHCHECK
FAIL - app/Dockerfile - main - El contenedor no puede ejecutarse como root (USER root)

9 tests, 7 passed, 0 warnings, 2 failures, 0 exceptions
```

```
FAIL - docker-compose.yaml - compose - La instancia app1 debe tener el sistema de archivos en solo lectura
FAIL - docker-compose.yaml - compose - La instancia app2 debe tener el sistema de archivos en solo lectura
FAIL - docker-compose.yaml - compose - La instancia app3 debe tener el sistema de archivos en solo lectura

11 tests, 8 passed, 0 warnings, 3 failures, 0 exceptions
```

La política del compose evalúa el archivo después de resolver las anclas YAML, así que quitar una opción del
ancla compartida se detecta en las tres instancias.

## 4. Despliegue sin interrupción (v1.1.0)

Salida de `scripts/despliegue.sh` en el runner self-hosted:

```
Versión actual: 1.0.0 | versión nueva: 1.1.0
Status: Downloaded newer image for ghcr.io/skuanquis/ventas-api:1.1.0
Actualizando app1 a 1.1.0
 Container app1  Recreated
  app1: healthy
Actualizando app2 a 1.1.0
 Container app2  Recreated
  app2: healthy
Actualizando app3 a 1.1.0
 Container app3  Recreated
  app3: healthy
Instancias que respondieron: app2 app1
Smoke test OK
Despliegue de 1.1.0 completado sin interrupciones.
```

Durante todo el pipeline se consultó `GET /api/v1/info` por el balanceador de forma continua:

| Métrica | Valor |
|---|---|
| Peticiones | 428 |
| Respuestas distintas de 200 | 0 |
| Respuestas con versión 1.0.0 | 347 |
| Respuestas con versión 1.1.0 | 81 |
| Primera respuesta con 1.1.0 | 01:01:16 (app1, recién actualizada) |

En los logs de nginx se ve cómo el balanceador absorbe el reinicio de cada instancia: el primer intento contra
la instancia que se está recreando falla y la misma petición se reenvía a otra.

```
"upstream":"172.19.0.12:3000, 172.19.0.11:3000","upstream_status":"502, 200","status":200
```

![Despliegue en el runner](capturas/05-despliegue-runner.png)

## 5. Balanceo de carga con k6

Rampa hasta 40 usuarios virtuales durante 3 minutos contra el balanceador:

```
checks_succeeded...: 100.00% 33001 out of 33001
respuestas_por_instancia.......: 14313
  { instancia:app1 }...........: 4864
  { instancia:app2 }...........: 4748
  { instancia:app3 }...........: 4701
http_req_duration..............: avg=10.06ms med=2.81ms p(90)=13.88ms p(95)=47ms
http_req_failed................: 0.00%  0 out of 33001
http_reqs......................: 33001  183.307019/s
```

El reparto entre instancias queda dentro de un 3,5 % y no hay errores.

![Dashboard de la API](capturas/06-grafana-ventas-api.png)

## 6. Simulación de fallos

Salida de `bash scripts/simular-fallos.sh todos`:

```
== 1. Caída del proceso de app1 (reinicio automático por la política restart) ==
app1 -> caida: 202
app1 está healthy
Peticiones de clientes durante la prueba: 35 | fallidas: 0
Reinicios de app1: 0 -> 1
== 2. app2 deja de pasar el healthcheck (autoheal la reinicia) ==
app2 -> enfermo: 202
app2 está unhealthy
app2 está healthy
Peticiones de clientes durante la prueba: 192 | fallidas: 0
Inicio de app2: 2026-12-06T05:01:13.350680464Z -> 2026-12-06T05:03:36.151497714Z
06-12-2026 05:02:55 Container /app1 (fb31e985dc1c) found to be restarting - don't restart
06-12-2026 05:03:35 Container /app2 (a0f981894586) found to be unhealthy - Restarting container now with 10s timeout
== 3. app3 detenida (alerta InstanciaCaida y correo en Mailpit) ==
app3 detenida, esperando a que se dispare la alerta...
Alertas en Prometheus:
  InstanciaCaida	firing
  InstanciaReiniciada	firing
  InstanciaReiniciada	firing
  InstanciaReiniciada	firing
app3 está healthy
Peticiones de clientes durante la prueba: 183 | fallidas: 1
Los correos de alerta y de resolución se ven en http://localhost:8025
== 4. app1 responde 503 durante 90 s (el balanceador reintenta en otra instancia) ==
app1 -> errores?segundos=90: 202
Alertas en Prometheus:
  TasaDeErroresAlta	pending
  InstanciaReiniciada	firing
  InstanciaReiniciada	firing
  InstanciaReiniciada	firing
Peticiones de clientes durante la prueba: 278 | fallidas: 0
== 5. Todas las instancias responden lento durante 90 s (alerta LatenciaAlta) ==
app1 -> lento?segundos=90: 202
app2 -> lento?segundos=90: 202
app3 -> lento?segundos=90: 202
Alertas en Prometheus:
  TasaDeErroresAlta	firing
  LatenciaAlta	firing
  InstanciaReiniciada	firing
  InstanciaReiniciada	firing
  InstanciaReiniciada	firing
Peticiones de clientes durante la prueba: 45 | fallidas: 0
```

| Escenario | Peticiones de clientes | Fallidas | Recuperación |
|---|---|---|---|
| 1. Caída del proceso | 35 | 0 | Docker reinicia app1 (`RestartCount` 0 → 1) |
| 2. Healthcheck fallando | 192 | 0 | autoheal reinicia app2 al pasar a `unhealthy` |
| 3. Instancia detenida | 183 | 1 | `InstanciaCaida` dispara y se resuelve al arrancar app3 |
| 4. Ráfaga de 503 | 278 | 0 | nginx reintenta en otra instancia; dispara `TasaDeErroresAlta` |
| 5. Latencia alta | 45 | 0 | Dispara `LatenciaAlta` (p95 de 1,93 s) |

La única petición fallida (escenario 3) fue un `502` en el momento en que app3 volvía a arrancar: el log de nginx
muestra `"upstream_status":"504, 502"`, es decir, el primer intento agotó el `proxy_connect_timeout` de 2 s
contra la instancia que todavía no escuchaba y el reintento no encontró otra disponible en ese instante. Es el
motivo de la mejora propuesta de drenar la instancia antes de reiniciarla (sección 10).

Correos recibidos en Mailpit (Alertmanager envía las críticas a `guardia@` y el resto a `operaciones@`):

```
[FIRING:1] InstanciaCaida app3 (app3:3000 ventas-api critical)     05:04:17
[RESOLVED] InstanciaCaida app3 (app3:3000 ventas-api critical)     05:04:47
[FIRING:1] TasaDeErroresAlta app1 (warning)                        05:06:02
[FIRING:1] LatenciaAlta (warning)                                  05:06:42
```

El dashboard muestra la caída de app3 en **Estado de las instancias**, el salto de latencia y las alertas
activas:

![Dashboard durante la simulación](capturas/16-grafana-fallos.png)

![Alertas en Prometheus](capturas/09-prometheus-alertas.png)

![Alertmanager](capturas/10-alertmanager.png)

![Correo de alerta en Mailpit](capturas/15-mailpit-alerta.png)

## 7. Observabilidad

![Dashboard del host](capturas/07-grafana-host.png)

![Objetivos de Prometheus](capturas/08-prometheus-targets.png)

Logs de las instancias en Kibana, con la versión y el `trace_id` de cada petición:

![Kibana Discover](capturas/11-kibana-discover.png)

Traza de un pedido en Jaeger (Express → PostgreSQL: `BEGIN`, `SELECT ... FOR UPDATE`, `UPDATE`, `INSERT`,
`COMMIT`):

![Traza en Jaeger](capturas/12-jaeger-traza.png)

## 8. Secretos

La API obtiene las credenciales de PostgreSQL desde Vault con un token limitado a la política `ventas-api`, que
solo permite leer `secret/data/ventas/db`. Las capturas se tomaron con un token temporal que solo podía listar
metadatos, para no mostrar ningún valor.

![Secretos en Vault](capturas/13-vault-secretos.png)

![Política de la API](capturas/14-vault-politica.png)

Comprobaciones:

- `git check-ignore .env` devuelve `.env`; en el repositorio solo está `.env.example`, con el valor
  `GENERAR_CON_SCRIPT` en cada contraseña.
- Las coincidencias de `git grep -i password` son lecturas de `/run/secrets/...` (secrets de Compose), el campo
  `password` que la API recibe de Vault y valores ficticios de las pruebas unitarias.
- Variables de entorno de `app1` según `docker inspect`: `VAULT_ADDR`, `VAULT_SECRET_PATH`, `DB_HOST`,
  `DB_NAME`, `OTEL_*`, `INSTANCIA`, `LOG_LEVEL`, `PORT`, `CAOS_HABILITADO`, `NODE_ENV`, `APP_VERSION`. Ninguna
  contiene credenciales.
- El paso *Bloquear si hay dependencias críticas o secretos expuestos* (Trivy `fs` con `scanners: vuln,secret`)
  pasa en todas las ejecuciones de `main`.

## 9. Mejoras aplicadas durante la implementación

Problemas encontrados al ejecutar la plataforma y cómo se resolvieron:

| Problema | Causa | Solución |
|---|---|---|
| El bloqueo de Trivy del ejemplo de clase no detenía el pipeline | El paso no tenía `exit-code` y terminaba en `\|\| true` | Paso separado con `exit-code: 1` y `severity: CRITICAL`, sin `continue-on-error` |
| Tres servicios construían la misma imagen en paralelo | `build` repetido en `app1..3` | Solo `app1` construye; `app2` y `app3` usan `pull_policy: never` |
| node-exporter no arrancaba en Docker Desktop | Propagación `rslave` no soportada | Montaje `/:/host:ro` |
| Memoria insuficiente con Logstash | Logstash añade ~1 GB y no transformaba nada que Filebeat no pudiera hacer | Filebeat envía directo a Elasticsearch con `decode_json_fields` |
| Filebeat no recolectaba ningún contenedor | Definir solo `hints.default_config.enabled: false` borra el resto de la configuración por defecto | `default_config` completo con `type: container` y la ruta de los logs |
| Documentos rechazados por Elasticsearch | `user_agent` y `error` chocan con objetos ECS | Campos renombrados a `agente` y `detalle` |
| Logs con `GET / 200` dentro de los routers | `req.url` es relativo al router en Express | `req.originalUrl` (publicado como v1.1.0) |
| Panel de disco sin datos | En Docker Desktop `/` no es un sistema de archivos ext4 | El panel usa el punto de montaje `/var/lib` |
| Panel de CPU por modo vacío | División entre vectores con etiquetas distintas | Divisor envuelto en `scalar()` |
| La imagen del runner pesaba 810 MB | Red lenta para descargarla | Runner nativo de Windows con Git Bash, mismo script de despliegue |

## 10. Mejoras propuestas

- Vault en modo servidor con almacenamiento persistente, *unseal* automático y autenticación AppRole en lugar
  del modo dev con token raíz.
- TLS en el balanceador y en las consolas, y autenticación en Elasticsearch y Kibana (`xpack.security`).
- Firmar la imagen con cosign y verificar la firma antes del despliegue.
- Retirar la instancia del balanceador antes de recrearla (drenado) para eliminar incluso los reintentos.
- Retención de índices con ILM y alertas sobre logs (por ejemplo, picos de `level: error`).
