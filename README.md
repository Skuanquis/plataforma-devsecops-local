# Plataforma local de CI/CD, observabilidad y seguridad

[![CI/CD - Ventas API](https://github.com/Skuanquis/plataforma-devsecops-local/actions/workflows/cicd.yml/badge.svg)](https://github.com/Skuanquis/plataforma-devsecops-local/actions/workflows/cicd.yml)
[![Release](https://img.shields.io/github/v/release/Skuanquis/plataforma-devsecops-local)](https://github.com/Skuanquis/plataforma-devsecops-local/releases)

Infraestructura local que ejecuta una API de ventas (Node.js) con tres instancias detrás de un balanceador,
integrada a un pipeline CI/CD con controles de seguridad, monitoreo con Prometheus y Grafana, logs con
Elasticsearch, Filebeat y Kibana, trazas con OpenTelemetry y Jaeger, y secretos en HashiCorp Vault. Todo
corre con Docker Compose en una sola máquina, sin servicios de nube pública.

Proyecto final del módulo de Observabilidad y producción del curso de DevOps.

## Estructura

```
.github/workflows/cicd.yml   pipeline de CI/CD
app/                         API ventas-api (código, pruebas y Dockerfile)
balanceador/                 configuración de nginx
monitoreo/                   Prometheus, reglas de alerta, Alertmanager y Grafana
logging/                     Filebeat y configuración inicial de Kibana
secretos/                    script de carga y política de Vault
postgres/                    inicialización de la base de datos
policy/                      políticas OPA para Dockerfile y docker-compose
scripts/                     preparación, despliegue, smoke test, simulación de fallos y runner
pruebas/                     prueba de carga con k6
docs/                        documentación y capturas
docker-compose.yaml          definición de toda la plataforma
```

## Documentación

| Documento | Contenido |
|---|---|
| [Arquitectura](docs/arquitectura.md) | Diagramas, servicios, redes, endpoints y señales de observabilidad |
| [Despliegue](docs/despliegue.md) | Requisitos, arranque, accesos, runner self-hosted y publicación de versiones |
| [Monitoreo](docs/monitoreo.md) | Métricas, dashboards, alertas, logs y trazas |
| [Seguridad](docs/seguridad.md) | Secretos, escaneos, políticas OPA y hardening justificado |
| [Operaciones](docs/operaciones.md) | Gestión de fallos, balanceo de carga y releases |
| [Evidencias](docs/evidencias.md) | Resultados de las pruebas, capturas y mejoras aplicadas |

## Inicio rápido

Requisitos: Docker con Compose v2.24+, unos 6 GB de memoria para Docker y Git Bash, WSL o una terminal Unix.

```bash
git clone https://github.com/Skuanquis/plataforma-devsecops-local.git
cd plataforma-devsecops-local
bash scripts/preparar-entorno.sh
docker compose up -d --build
docker compose ps
```

| Herramienta | URL |
|---|---|
| API | http://localhost:8080/api/v1/info |
| Grafana | http://localhost:3000 (`admin` / contraseña del `.env`) |
| Prometheus | http://localhost:9090 |
| Alertmanager | http://localhost:9093 |
| Mailpit | http://localhost:8025 |
| Kibana | http://localhost:5601 |
| Jaeger | http://localhost:16686 |
| Vault | http://localhost:8200 |

## Guía de verificación

1. **Infraestructura**: `docker compose ps` muestra las apps, el balanceador, PostgreSQL, Vault y las consolas
   como `healthy`; los exporters, Filebeat y Jaeger quedan `Up` (sus imágenes no incluyen shell para un
   healthcheck; los exporters y Jaeger aparecen como objetivos en Prometheus), y `vault-init` y `kibana-init` terminan con código 0.
2. **Balanceo**: `curl -i http://localhost:8080/api/v1/info` varias veces; la cabecera `X-Instancia` cambia
   entre `app1`, `app2` y `app3`.
3. **Funcionalidad**: `bash scripts/smoke-test.sh` termina con `Smoke test OK`.
4. **Métricas**: en Prometheus, *Status → Targets* tiene todos los objetivos `UP`; en Grafana, el dashboard
   **Ventas API** muestra tráfico, errores y latencia por instancia.
5. **Logs**: en Kibana, *Discover* con el data view **Logs de la plataforma** muestra los logs de las apps,
   nginx y PostgreSQL.
6. **Trazas**: en Jaeger, servicio `ventas-api`, operación `POST /api/v1/pedidos`, aparecen los spans de
   Express y de las consultas a PostgreSQL.
7. **Alertas y fallos**: `bash scripts/simular-fallos.sh detenida` dispara `InstanciaCaida` en Prometheus y
   el correo llega a Mailpit; al volver la instancia llega el aviso de resolución.
8. **Carga**: `docker run --rm --network plataforma_frontal -v "$(pwd)/pruebas:/pruebas" grafana/k6:1.8.3 run /pruebas/carga.js`
   reparte el tráfico entre las tres instancias sin errores.
9. **Secretos**: `git check-ignore .env` confirma que el `.env` no se versiona; `docker inspect app1` no
   muestra contraseñas en las variables de entorno.
10. **Pipeline**: la pestaña *Actions* muestra el pipeline en verde en `main`, el
    [PR #1](https://github.com/Skuanquis/plataforma-devsecops-local/pull/1) bloqueado por la puerta de Trivy,
    y los releases `v1.0.0` y `v1.1.0` desplegados en el environment `produccion-local`.

## Pipeline CI/CD

```
push a main / pull request / tag vX.Y.Z
  ├── Versión            valida tag = package.json
  ├── Lint y pruebas     ESLint + Vitest con cobertura mínima
  └── Seguridad          Trivy fs (dependencias y secretos), npm audit, Trivy config, OPA/Conftest
        └── Imagen       build → Trivy image (reporte, SARIF) → puerta CRITICAL → SBOM → GHCR
              └── Release (solo tags)        release con SBOM y reporte de Trivy
                    └── Despliegue (runner local)   rolling update + smoke test + rollback
```

Archivo: [.github/workflows/cicd.yml](.github/workflows/cicd.yml)

## Requisitos del enunciado

| Requisito | Implementación |
|---|---|
| Logs, métricas y trazas de la app y los servicios | pino + nginx JSON, prom-client + exporters, OpenTelemetry → [monitoreo.md](docs/monitoreo.md) |
| Stack ELK | Elasticsearch 8.17, Filebeat y Kibana en `docker-compose.yaml` y `logging/` |
| Prometheus y Grafana para la app y el host | `monitoreo/prometheus.yml`, node-exporter, dashboards **Ventas API** y **Host y plataforma** |
| Dashboards y alertas | `monitoreo/grafana/dashboards`, `monitoreo/reglas/alertas.yml`, Alertmanager → Mailpit |
| Gestión de secretos sin exponer credenciales | Vault + secrets de Compose + `.env` generado e ignorado → [seguridad.md](docs/seguridad.md#gestión-de-secretos) |
| Escaneo de vulnerabilidades | Trivy fs, config e image, npm audit, SBOM y SARIF |
| Controles en el pipeline con bloqueo | Puertas `exit-code: 1` en Trivy, Conftest y npm audit; evidencia en el PR #1 |
| Hardening justificado | Tabla de medidas en [seguridad.md](docs/seguridad.md#hardening-de-contenedores) |
| Fallos y reinicios automáticos | `restart`, healthchecks, autoheal, failover de nginx, `scripts/simular-fallos.sh` |
| Balanceador y múltiples instancias | nginx + `app1..3`, prueba de carga con k6 |
| Releases por pipeline | tag → versión → build → pruebas → escaneo → GHCR/release → despliegue local |
| Documentación, diagramas y capturas | `docs/` con diagramas Mermaid y [evidencias](docs/evidencias.md) |
