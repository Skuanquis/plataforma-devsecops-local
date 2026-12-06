# Despliegue

## Requisitos

- Docker Desktop (o Docker Engine) con Docker Compose v2.24 o superior.
- Al menos 6 GB de memoria asignados a Docker (el stack completo usa unos 4 GB).
- Git Bash, WSL o una terminal Linux/macOS para ejecutar los scripts.
- `gh` autenticado, solo para registrar el runner self-hosted.

## Primer arranque

Desde la raíz del repositorio:

```bash
bash scripts/preparar-entorno.sh
docker compose up -d --build
```

El primer comando genera `.env` con credenciales aleatorias y muestra la contraseña de Grafana. El segundo
construye la imagen de la API con la etiqueta `local` y levanta todo en este orden, controlado con
healthchecks:

1. PostgreSQL (crea tablas, datos iniciales y el rol `ventas_app`) y Vault.
2. `vault-init` carga el secreto de la base de datos, la política y el token de la aplicación, y termina.
3. Las tres instancias de la API leen sus credenciales de Vault y se conectan a PostgreSQL.
4. El balanceador, el monitoreo, el stack de logs y Jaeger.

Comprobar el estado:

```bash
docker compose ps
```

Todos los servicios deben quedar `running` o `healthy`, salvo `vault-init` y `kibana-init`, que terminan con
código 0. Elasticsearch y Kibana tardan uno o dos minutos en quedar listos.

## Accesos

| Herramienta | URL | Credenciales |
|---|---|---|
| API (balanceador) | http://localhost:8080/api/v1/info | – |
| Grafana | http://localhost:3000 | `admin` / `GRAFANA_ADMIN_PASSWORD` del `.env` |
| Prometheus | http://localhost:9090 | – |
| Alertmanager | http://localhost:9093 | – |
| Mailpit (correos de alertas) | http://localhost:8025 | – |
| Kibana | http://localhost:5601 | – |
| Jaeger | http://localhost:16686 | – |
| Vault | http://localhost:8200 | token `VAULT_ROOT_TOKEN` del `.env` |

## Pruebas manuales de la API

```bash
curl -i http://localhost:8080/api/v1/info

curl -i http://localhost:8080/api/v1/productos

curl -i -X POST http://localhost:8080/api/v1/productos \
  -H "Content-Type: application/json" \
  -H "Accept: application/json" \
  -d '{ "nombre": "Webcam HD", "precio": 320.50, "stock": 100 }'

curl -i -X POST http://localhost:8080/api/v1/pedidos \
  -H "Content-Type: application/json" \
  -H "Accept: application/json" \
  -d '{ "productoId": 1, "cantidad": 2 }'

curl -i http://localhost:8080/api/v1/pedidos
```

Repetir `curl -i http://localhost:8080/api/v1/info` muestra cómo cambian la cabecera `X-Instancia` y el campo
`instancia` entre `app1`, `app2` y `app3`.

Smoke test completo:

```bash
bash scripts/smoke-test.sh http://localhost:8080
```

## Runner self-hosted

El job de despliegue se ejecuta en un runner de GitHub Actions instalado en esta misma máquina, con acceso al
Docker local y al `.env` de la plataforma.

```bash
bash scripts/iniciar-runner.sh
```

El script detecta el sistema operativo (Windows con Git Bash, Linux o macOS), descarga el runner oficial en
`runner/actions-runner` (ignorado por git), pide a GitHub un token de registro de un solo uso con `gh api`,
lo registra con el nombre `runner-local` y la etiqueta `local`, le indica la ruta del `.env` mediante la
variable `PLATAFORMA_ENV_FILE` y lo deja escuchando trabajos. El runner aparece en
*Settings → Actions → Runners* con las etiquetas `self-hosted` y `local`.

## Publicar una versión

```bash
# 1. subir la versión en app/package.json, por ejemplo a 1.1.0
git commit -am "chore(release): v1.1.0"
git tag v1.1.0
git push origin main --tags
```

El pipeline construye, prueba, escanea, publica la imagen y el release y despliega en la plataforma local.
Para desplegar a mano una versión ya publicada:

```bash
bash scripts/despliegue.sh 1.1.0
```

## Detener y limpiar

```bash
docker compose down              # detiene todo y conserva los datos
docker compose down -v           # además borra volúmenes (base de datos, métricas, logs)
```

Para dar de baja el runner: `cd runner/actions-runner && ./config.cmd remove --token <token>` (en Linux,
`./config.sh`), con un token obtenido de `gh api -X POST repos/Skuanquis/plataforma-devsecops-local/actions/runners/remove-token --jq .token`.

Vault se ejecuta en modo desarrollo y guarda los secretos en memoria: si se reinicia el contenedor `vault`,
hay que volver a cargar los secretos con `docker compose up -d vault-init`.
