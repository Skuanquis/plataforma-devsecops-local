# Arquitectura

La plataforma se ejecuta completa con Docker Compose en una sola máquina. Todos los servicios están en
`docker-compose.yaml` (proyecto `plataforma`) y la configuración de cada herramienta vive en su propia carpeta.
El runner self-hosted de GitHub Actions se instala en la misma máquina con `scripts/iniciar-runner.sh` y es
el que ejecuta el despliegue sobre el Docker local.

## Diagrama general

```mermaid
flowchart LR
    cliente([Cliente / k6]) -->|:8080| nginx

    subgraph frontal[red frontal]
        nginx[balanceador<br/>nginx sin privilegios]
    end

    subgraph backend[red backend - interna]
        app1[app1<br/>ventas-api]
        app2[app2<br/>ventas-api]
        app3[app3<br/>ventas-api]
        vault[(Vault<br/>KV v2)]
    end

    subgraph datos[red datos - interna]
        pg[(PostgreSQL)]
    end

    nginx --> app1 & app2 & app3
    app1 & app2 & app3 -->|token de solo lectura| vault
    app1 & app2 & app3 -->|usuario ventas_app| pg
    vaultinit[vault-init] -->|carga secretos y política| vault

    subgraph obs[red observabilidad]
        prom[Prometheus] --> am[Alertmanager] --> mail[Mailpit]
        graf[Grafana]
        jaeger[Jaeger]
        fb[Filebeat] --> es[(Elasticsearch)] --> kib[Kibana]
        ne[node-exporter]
        nx[nginx-exporter]
    end

    prom -.->|/metrics| app1 & app2 & app3
    prom -.-> ne & nx & jaeger
    nx -.->|stub_status| nginx
    app1 & app2 & app3 -.->|OTLP HTTP| jaeger
    fb -.->|logs de contenedores| app1 & nginx & pg
    graf --> prom & es & jaeger
    autoheal[autoheal] -.->|reinicia unhealthy| app1 & app2 & app3
```

## Flujo de CI/CD

```mermaid
flowchart LR
    push[push / PR / tag] --> version[Versión]
    push --> pruebas[Lint y pruebas]
    push --> seguridad[Seguridad<br/>Trivy fs, secretos,<br/>Trivy config, OPA]
    version & pruebas & seguridad --> imagen[Imagen<br/>build, Trivy image,<br/>puerta CRITICAL, SBOM]
    imagen -->|main / tag| ghcr[(GHCR)]
    imagen -->|solo tags| release[Release en GitHub]
    release --> despliegue[Despliegue<br/>runner local]
    despliegue -->|rolling update| plataforma[Plataforma local]
```

## Componentes

| Servicio | Imagen | Función | Acceso local |
|---|---|---|---|
| `app1`, `app2`, `app3` | `ghcr.io/skuanquis/ventas-api` | API de productos y pedidos (Node.js 22 + Express 5) | Solo a través del balanceador |
| `balanceador` | `nginxinc/nginx-unprivileged:1.30.6-alpine` | Balanceo `least_conn`, reintentos y bloqueo de rutas internas | http://localhost:8080 |
| `postgres` | `postgres:17.12-alpine` | Base de datos de productos y pedidos | Sin puerto publicado |
| `vault` | `hashicorp/vault:2.2.2` | Gestión de secretos (KV v2) | http://localhost:8200 |
| `vault-init` | `hashicorp/vault:2.2.2` | Carga los secretos, la política y el token de la app | Se ejecuta y termina |
| `prometheus` | `prom/prometheus:v3.16.0` | Métricas y evaluación de reglas de alerta | http://localhost:9090 |
| `alertmanager` | `prom/alertmanager:v0.35.1` | Agrupa y envía las alertas por correo | http://localhost:9093 |
| `mailpit` | `axllent/mailpit:v1.34.1` | Servidor SMTP local que recibe las alertas | http://localhost:8025 |
| `grafana` | `grafana/grafana:12.4.16` | Dashboards de la aplicación y del host | http://localhost:3000 |
| `node-exporter` | `prom/node-exporter:v1.13.1` | Métricas del host (CPU, memoria, disco, red) | Interno |
| `nginx-exporter` | `nginx/nginx-prometheus-exporter:1.5.4` | Métricas del balanceador | Interno |
| `jaeger` | `jaegertracing/all-in-one:1.76.0` | Recepción y visualización de trazas | http://localhost:16686 |
| `elasticsearch` | `elasticsearch:8.17.0` | Almacenamiento de logs | http://localhost:9200 |
| `kibana` | `kibana:8.17.0` | Búsqueda y visualización de logs | http://localhost:5601 |
| `kibana-init` | `curlimages/curl:8.23.0` | Crea el data view y la búsqueda guardada | Se ejecuta y termina |
| `filebeat` | `filebeat:8.17.0` | Lee los logs de los contenedores etiquetados, decodifica el JSON y los envía a Elasticsearch | Interno |
| `autoheal` | `willfarrell/autoheal:1.2.0` | Reinicia los contenedores que quedan `unhealthy` | Sin red |

Solo el balanceador publica un puerto en todas las interfaces. Las consolas de administración se publican en
`127.0.0.1`, así que no son accesibles desde otras máquinas de la red.

## Redes

| Red | Tipo | Servicios | Motivo |
|---|---|---|---|
| `frontal` | bridge | balanceador | Única entrada de tráfico de clientes |
| `backend` | interna | balanceador, apps, vault, vault-init | Tráfico entre el balanceador, la API y Vault, sin salida a internet |
| `datos` | interna | apps, postgres | La base de datos solo es alcanzable por la API |
| `observabilidad` | bridge | herramientas de monitoreo, apps, balanceador, vault | Recolección de métricas, logs y trazas |

## Aplicación `ventas-api`

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/health` | Liveness: estado del proceso (lo usa el `HEALTHCHECK`) |
| GET | `/ready` | Readiness: comprueba la conexión con PostgreSQL |
| GET | `/metrics` | Métricas en formato Prometheus |
| GET | `/api/v1/info` | Versión e instancia que atiende la petición |
| GET | `/api/v1/productos` | Lista de productos |
| GET | `/api/v1/productos/:id` | Producto por id |
| POST | `/api/v1/productos` | Alta de producto |
| GET | `/api/v1/pedidos` | Últimos 100 pedidos |
| POST | `/api/v1/pedidos` | Registra un pedido y descuenta stock en una transacción |
| POST | `/api/v1/caos/{caida,enfermo,errores,lento,recuperar}` | Simulación de fallos (bloqueada en el balanceador) |

Al arrancar, la aplicación lee su token de Vault desde un volumen de solo lectura, obtiene las credenciales de
PostgreSQL de `secret/data/ventas/db` y abre el pool de conexiones. Si Vault o la base de datos no están
disponibles reintenta durante 20 segundos y luego termina con error para que Docker la reinicie.

## Señales de observabilidad

| Señal | Origen | Transporte | Destino | Visualización |
|---|---|---|---|---|
| Métricas de la app | `prom-client` en `/metrics` | Pull cada 5 s | Prometheus | Grafana: dashboard **Ventas API** |
| Métricas del host | node-exporter | Pull cada 5 s | Prometheus | Grafana: dashboard **Host y plataforma** |
| Métricas del balanceador | nginx `stub_status` | nginx-exporter | Prometheus | Grafana |
| Logs | stdout en JSON (pino y nginx) | Filebeat | Elasticsearch | Kibana y Grafana (Explore) |
| Trazas | OpenTelemetry SDK (http, express, pg) | OTLP HTTP | Jaeger | Jaeger UI y Grafana (Explore) |
| Alertas | Reglas de Prometheus | Alertmanager | Mailpit (correo) | Prometheus, Alertmanager y Mailpit |

Los logs de la aplicación incluyen `trace_id` y `span_id`, de modo que desde un error en Kibana se puede buscar
la traza completa en Jaeger.
