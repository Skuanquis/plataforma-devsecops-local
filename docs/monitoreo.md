# Monitoreo y observabilidad

## Métricas (Prometheus)

Prometheus lee cada 5 segundos los siguientes objetivos (`monitoreo/prometheus.yml`):

| Job | Objetivo | Qué aporta |
|---|---|---|
| `ventas-api` | `app1:3000`, `app2:3000`, `app3:3000` (etiqueta `instancia`) | Métricas RED de la API, de negocio y del runtime de Node |
| `balanceador` | `nginx-exporter:9113` | Conexiones y peticiones de nginx |
| `node-exporter` | `node-exporter:9100` | CPU, memoria, disco, red y carga del host |
| `jaeger` | `jaeger:14269` | Estado del colector de trazas |
| `prometheus`, `alertmanager` | propios | Salud del sistema de monitoreo |

En Docker Desktop el "host" que ve node-exporter es la máquina virtual de WSL2 donde corren los contenedores.

### Métricas de la aplicación

| Métrica | Tipo | Etiquetas | Uso |
|---|---|---|---|
| `http_requests_total` | counter | `metodo`, `ruta`, `codigo` | Tráfico y tasa de errores |
| `http_request_duration_seconds` | histogram | `metodo`, `ruta`, `codigo` | Latencia p50, p95 y p99 |
| `http_requests_in_progress` | gauge | – | Saturación |
| `pedidos_creados_total` | counter | – | Métrica de negocio |
| `pedidos_monto_total` | counter | – | Monto vendido |
| `app_info` | gauge | `version`, `instancia` | Versión desplegada en cada instancia |
| `process_*`, `nodejs_*` | varios | – | Memoria, CPU, event loop y reinicios (`process_start_time_seconds`) |

La etiqueta `ruta` se normaliza (`/api/v1/productos/:id`) y las rutas inexistentes se agrupan como
`no_encontrada`, para que la cardinalidad no crezca con cada id o URL inventada.

## Dashboards (Grafana)

Grafana se aprovisiona completo desde archivos (`monitoreo/grafana/provisioning`), sin configuración manual:

- **Datasources**: Prometheus, Elasticsearch (`plataforma-logs-*`), Jaeger y Alertmanager.
- **Ventas API** (`monitoreo/grafana/dashboards/ventas-api.json`, página de inicio):
  instancias activas, peticiones por segundo, tasa de errores 5xx, latencia p95, pedidos registrados,
  alertas activas, reparto de peticiones por instancia, peticiones por código y por ruta, percentiles de
  latencia, línea de tiempo del estado de cada instancia, memoria, event loop y conexiones del balanceador.
- **Host y plataforma** (`host.json`): CPU, memoria, disco, uptime, uso de CPU por modo, carga, red, E/S de
  disco y tabla con el estado de todos los objetivos de Prometheus.

Usuario `admin`; la contraseña es `GRAFANA_ADMIN_PASSWORD` del archivo `.env`.

## Alertas (Prometheus + Alertmanager)

Las reglas están en `monitoreo/reglas/alertas.yml`:

| Alerta | Condición | Duración | Severidad |
|---|---|---|---|
| `InstanciaCaida` | `up{job="ventas-api"} == 0` | 15 s | critical |
| `SinInstanciasDisponibles` | ninguna instancia responde | 10 s | critical |
| `TasaDeErroresAlta` | más del 5 % de respuestas 5xx en una instancia | 30 s | warning |
| `LatenciaAlta` | p95 de la API mayor a 500 ms | 30 s | warning |
| `InstanciaReiniciada` | cambió `process_start_time_seconds` en los últimos 10 min | inmediata | info |
| `BalanceadorSinConexiones` | nginx-exporter no puede leer el balanceador | 15 s | critical |
| `CpuHostAlta` | CPU del host mayor a 85 % | 2 min | warning |
| `MemoriaHostAlta` | memoria del host mayor a 90 % | 2 min | warning |
| `DiscoHostBajo` | menos del 10 % de disco libre | 5 min | warning |

Alertmanager (`monitoreo/alertmanager.yml`) agrupa por `alertname` e `instancia` y envía correos al servidor
SMTP local Mailpit: las alertas `critical` van al destinatario `guardia@plataforma.local` y el resto a
`operaciones@plataforma.local`. Se envía también el aviso de resolución (`send_resolved`). Si se disparan a
la vez `SinInstanciasDisponibles` e `InstanciaCaida`, la segunda se inhibe para no duplicar avisos.

Los correos se ven en http://localhost:8025.

## Logs (Elasticsearch + Filebeat + Kibana)

- La aplicación escribe logs JSON en stdout con `pino`: nivel en texto, mensaje, instancia, versión, método,
  URL, código de respuesta, tiempo de respuesta, `trace_id` y `span_id`.
- nginx escribe el access log en JSON (`log_format json` en `balanceador/nginx.conf`) con el upstream que
  atendió cada petición y su tiempo de respuesta.
- Filebeat descubre los contenedores con la etiqueta `co.elastic.logs/enabled=true` (apps, balanceador y
  postgres), lee sus logs desde `/var/lib/docker/containers`, decodifica el JSON, toma la marca de tiempo del
  propio log y añade el nombre del contenedor en el campo `contenedor`.
- Los documentos se guardan en índices diarios `plataforma-logs-YYYY.MM.dd`, con una plantilla de 1 shard y
  0 réplicas.
- `kibana-init` crea por API el data view **Logs de la plataforma** y la búsqueda guardada **Errores y
  advertencias**, así que Discover funciona sin pasos manuales.

El enunciado permite usar Logstash o Filebeat. Se eligió Filebeat con procesadores (`decode_json_fields`,
`timestamp`, `copy_fields`) porque los logs ya salen estructurados en JSON y Logstash habría añadido una JVM
de unos 700 MB sin transformar nada que Filebeat no pueda hacer.

Consultas útiles en Kibana (KQL):

```
contenedor : "app2" and level : "error"
res.statusCode >= 500
trace_id : "<id copiado de Jaeger>"
servicio : "balanceador" and upstream_status : "503"
```

## Trazas (OpenTelemetry + Jaeger)

`app/src/telemetria.js` arranca el SDK de OpenTelemetry antes que la aplicación (`node --require`) con las
autoinstrumentaciones de `http`, `express`, `pg` y `pino`. Cada petición genera una traza con el span HTTP,
los spans de middlewares y rutas de Express y los spans de las consultas a PostgreSQL. Se exportan por OTLP
HTTP a `jaeger:4318` y se consultan en http://localhost:16686 (servicio `ventas-api`).

La instrumentación de `pino` agrega `trace_id` y `span_id` a cada log emitido dentro de una petición, lo que
permite pasar de un log de error en Kibana a su traza en Jaeger y viceversa. Las rutas `/health`, `/ready` y
`/metrics` no se trazan para no llenar Jaeger con el tráfico de los chequeos.
