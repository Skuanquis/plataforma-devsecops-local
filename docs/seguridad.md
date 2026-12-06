# Seguridad (DevSecOps)

## Gestión de secretos

El repositorio no contiene ninguna credencial. El flujo es el siguiente:

1. `scripts/preparar-entorno.sh` genera el archivo `.env` con cuatro valores aleatorios de 32 caracteres
   (contraseña del administrador de PostgreSQL, contraseña del usuario de la aplicación, token raíz de Vault y
   contraseña de Grafana). El archivo queda con permisos `600` y está en `.gitignore`. En el repositorio solo se
   versiona `.env.example` con marcadores.
2. Docker Compose entrega esos valores como **secrets** (`/run/secrets/...`) y no como variables de entorno, así
   que no aparecen en `docker inspect`. PostgreSQL usa `POSTGRES_PASSWORD_FILE` y Grafana
   `GF_SECURITY_ADMIN_PASSWORD__FILE`.
3. `vault-init` guarda la contraseña de la aplicación en Vault (`secret/ventas/db`), crea la política
   `ventas-api` (solo `read` sobre esa ruta, archivo `secretos/politicas/ventas-api.hcl`) y genera un token con
   esa política y una vigencia de 30 días. El token se escribe en el volumen `vault-token` con permisos `400` y
   dueño `1000` (usuario `node`).
4. Las instancias montan ese volumen en solo lectura, leen el token y consultan Vault al arrancar. La contraseña
   de la base de datos nunca pasa por una variable de entorno de la aplicación ni por el compose.
5. La aplicación se conecta a PostgreSQL con el rol `ventas_app`, que no es superusuario y solo tiene
   `SELECT, INSERT, UPDATE` sobre `productos` y `pedidos` (`postgres/init.sh`).

En el pipeline, el único secreto es el `GITHUB_TOKEN` que GitHub genera para cada ejecución, con permisos
mínimos declarados por job (`contents: read` por defecto, `packages: write` solo en el job de imagen). El
token de registro del runner se obtiene con `gh api` al momento de levantarlo y caduca en una hora.

Vault se ejecuta en modo desarrollo porque es un laboratorio local: el almacenamiento es en memoria y no hace
falta desellarlo. En un entorno productivo se usaría almacenamiento integrado (Raft), TLS, auto-unseal y el
método de autenticación AppRole en lugar de un token pre-generado.

## Escaneo de vulnerabilidades

| Control | Herramienta | Qué revisa | Bloquea el pipeline |
|---|---|---|---|
| Dependencias y secretos | Trivy `fs` (`vuln,secret`) | `package-lock.json` y todo el repositorio | Sí, con cualquier vulnerabilidad **CRITICAL** con parche o cualquier secreto expuesto |
| Auditoría de npm | `npm audit --omit=dev` | Dependencias de producción | Sí, con nivel `critical` |
| Configuración | Trivy `config` | Dockerfile (usuario root, `ADD`, healthcheck, etc.) | Sí, con hallazgos **HIGH** o **CRITICAL** |
| Políticas propias | OPA / Conftest | Dockerfile y `docker-compose.yaml` | Sí, ante cualquier `deny` |
| Imagen | Trivy `image` | Paquetes del sistema operativo y de Node en la imagen final | Sí, con vulnerabilidades **CRITICAL** con parche |
| SBOM | Trivy (CycloneDX) | Inventario de componentes de la imagen | No, se adjunta al release |
| Reporte | Trivy (SARIF) | Hallazgos HIGH y CRITICAL | No, se publica en *Security → Code scanning* |

La puerta de la imagen usa `exit-code: 1`, `severity: CRITICAL` e `ignore-unfixed: true`: se bloquea lo que es
grave **y** tiene solución disponible, para no detener entregas por vulnerabilidades sin parche publicado. El
reporte completo (todas las severidades) queda en el resumen del job y como artefacto.

Si cualquiera de estos pasos falla, los jobs `imagen`, `release` y `despliegue` no se ejecutan, por lo que una
imagen vulnerable nunca llega a GHCR ni a la plataforma local. La evidencia del bloqueo está en
[evidencias.md](evidencias.md).

## Políticas OPA

Las políticas parten de las vistas en clase y se ampliaron.

`policy/dockerfile` (namespace `main`):

- Multistage obligatorio.
- Imagen base con versión fija y sin `latest`.
- `USER` obligatorio y distinto de `root` o `0`.
- `HEALTHCHECK` obligatorio.
- `COPY` en lugar de `ADD` y nada de `curl | sh`.
- Solo se expone el puerto 3000.

`policy/compose` (namespace `compose`):

- Ningún servicio privilegiado.
- Imágenes con versión fija y sin `latest`.
- Política de reinicio en todos los servicios de larga duración.
- `docker.sock` montado solo en lectura.
- Solo el balanceador publica puertos fuera de `127.0.0.1`.
- Las instancias de la API deben tener sistema de archivos de solo lectura, `cap_drop: ALL`,
  `no-new-privileges`, límite de memoria y ninguna variable de entorno con contraseñas o tokens.

## Hardening de contenedores

| Medida | Dónde | Justificación |
|---|---|---|
| Imagen multistage sobre `node:22-alpine` con versión fija | `app/Dockerfile` | La imagen final no incluye herramientas de compilación ni dependencias de desarrollo; la versión fija hace el build reproducible y auditable |
| `apk upgrade` y eliminación de npm, npx, corepack y yarn | `app/Dockerfile` | Aplica parches del sistema base y quita gestores de paquetes que no se usan en tiempo de ejecución (y que concentran buena parte de las CVE de la imagen oficial) |
| `USER node` y código propiedad de root | `app/Dockerfile` | El proceso no corre como root y no puede modificar su propio código |
| `HEALTHCHECK` con Node, sin curl ni wget | `app/Dockerfile` | Docker conoce el estado real del proceso sin añadir binarios a la imagen |
| `read_only: true` + `tmpfs` en `/tmp` | apps y balanceador | Un atacante no puede escribir binarios ni modificar archivos dentro del contenedor |
| `cap_drop: [ALL]` | apps, balanceador y herramientas de monitoreo | Ninguno necesita capacidades de Linux; se reduce lo que podría hacer un proceso comprometido |
| `no-new-privileges:true` | casi todos los servicios | Impide escalar privilegios con binarios setuid |
| Límites de CPU, memoria y procesos | todos los servicios | Un fallo o ataque en una instancia no agota los recursos del host (evita fork bombs y fugas de memoria) |
| nginx sin privilegios, `server_tokens off` y cabeceras de seguridad | balanceador | Escucha en el puerto 8080 sin root, no revela la versión y añade `X-Content-Type-Options`, `X-Frame-Options` y `Referrer-Policy` |
| Rate limiting y límite de cuerpo de 16 KB | balanceador | Mitiga abusos y peticiones gigantes; la API también limita el JSON a 10 KB |
| Rutas internas bloqueadas (`/metrics`, `/ready`, `/api/v1/caos`) | balanceador | Las métricas y la simulación de fallos solo son accesibles desde dentro de la plataforma |
| Redes `backend` y `datos` internas | compose | La API y la base de datos no tienen salida a internet y PostgreSQL solo es visible para la API |
| Consolas publicadas en `127.0.0.1` | compose | Grafana, Kibana, Vault, Prometheus, etc. no se exponen a la red local |
| `docker.sock` en solo lectura | filebeat y autoheal | Solo lo usan los servicios que lo necesitan para leer metadatos o reiniciar contenedores |
| Usuario de base de datos con privilegios mínimos | `postgres/init.sh` | La aplicación no puede crear tablas, borrar datos ni administrar roles |
| Validación de entrada y errores genéricos | `app/src` | Se valida tipo y rango de cada campo y los errores 500 no exponen detalles internos; `x-powered-by` desactivado |

### Excepciones documentadas

- **Elasticsearch y Kibana sin autenticación** (`xpack.security.enabled=false`): simplifica el laboratorio y
  ambos servicios solo se publican en `127.0.0.1`. En producción se activaría la seguridad de Elastic con TLS.
- **Filebeat como root**: necesita leer `/var/lib/docker/containers`, que pertenece a root. Monta todo en solo
  lectura.
- **Runner self-hosted con acceso al Docker local**: es necesario para desplegar. El job de despliegue solo se
  ejecuta en tags `v*.*.*`, nunca en pull requests (así el código de un fork no puede llegar a la máquina), y
  está asociado al environment `produccion-local`. El token de registro es de un solo uso y el `GITHUB_TOKEN`
  del job solo tiene `packages: read` para descargar la imagen.
- **Hosts de observabilidad sin `read_only`**: Prometheus, Grafana, Elasticsearch y Logstash escriben en sus
  directorios de datos y temporales; se compensa con `cap_drop`, `no-new-privileges` y límites de recursos.
