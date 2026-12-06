#!/usr/bin/env bash
set -euo pipefail

VERSION="${1:?Uso: despliegue.sh <version>}"
RAIZ="$(cd "$(dirname "$0")/.." && pwd)"
ENV_FILE="${ENV_FILE:-${PLATAFORMA_ENV_FILE:-$RAIZ/.env}}"
URL="${URL_BALANCEADOR:-http://localhost:8080}"
INSTANCIAS=(app1 app2 app3)

compose() {
  docker compose --project-directory "$RAIZ" -f "$RAIZ/docker-compose.yaml" --env-file "$ENV_FILE" "$@"
}

leer_variable() {
  grep "^$1=" "$ENV_FILE" | cut -d= -f2
}

guardar_version() {
  local temporal
  temporal="$(mktemp)"
  sed "s/^APP_VERSION=.*/APP_VERSION=$1/" "$ENV_FILE" > "$temporal"
  cat "$temporal" > "$ENV_FILE"
  rm -f "$temporal"
}

esperar_sana() {
  local instancia="$1" estado=""
  for _ in $(seq 1 30); do
    estado="$(docker inspect -f '{{.State.Health.Status}}' "$instancia" 2>/dev/null || echo "sin-estado")"
    if [ "$estado" = "healthy" ]; then
      echo "  $instancia: healthy"
      return 0
    fi
    sleep 2
  done
  echo "  $instancia no llegó a healthy (estado: $estado)"
  return 1
}

desplegar() {
  local version="$1"
  for instancia in "${INSTANCIAS[@]}"; do
    echo "Actualizando $instancia a $version"
    APP_VERSION="$version" compose up -d --no-deps --no-build "$instancia"
    esperar_sana "$instancia" || return 1
  done
}

IMAGEN="$(leer_variable APP_IMAGEN)"
ANTERIOR="$(leer_variable APP_VERSION)"

echo "Versión actual: $ANTERIOR | versión nueva: $VERSION"

if [ "$IMAGEN:$VERSION" != "$IMAGEN:local" ]; then
  docker pull "$IMAGEN:$VERSION"
fi

if desplegar "$VERSION" && bash "$RAIZ/scripts/smoke-test.sh" "$URL" "$VERSION"; then
  guardar_version "$VERSION"
  echo "Despliegue de $VERSION completado sin interrupciones."
  exit 0
fi

echo "El despliegue de $VERSION falló. Se vuelve a $ANTERIOR."
desplegar "$ANTERIOR"
bash "$RAIZ/scripts/smoke-test.sh" "$URL" "$ANTERIOR"
exit 1
