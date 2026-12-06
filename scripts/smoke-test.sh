#!/usr/bin/env bash
set -euo pipefail

URL="${1:-http://localhost:8080}"
VERSION_ESPERADA="${2:-}"

for _ in $(seq 1 30); do
  curl -fs "$URL/nginx-health" > /dev/null && break
  sleep 1
done

declare -A instancias=()
for _ in $(seq 1 9); do
  info="$(curl -fs "$URL/api/v1/info")"
  instancia="$(echo "$info" | sed -E 's/.*"instancia":"([^"]+)".*/\1/')"
  version="$(echo "$info" | sed -E 's/.*"version":"([^"]+)".*/\1/')"
  instancias[$instancia]=1
  if [ -n "$VERSION_ESPERADA" ] && [ "$version" != "$VERSION_ESPERADA" ]; then
    echo "La instancia $instancia responde con la versión $version y se esperaba $VERSION_ESPERADA"
    exit 1
  fi
done
echo "Instancias que respondieron: ${!instancias[*]}"
if [ "${#instancias[@]}" -lt 2 ]; then
  echo "El balanceador solo reparte a ${#instancias[@]} instancia"
  exit 1
fi

curl -fs "$URL/api/v1/productos" > /dev/null
curl -fs -X POST "$URL/api/v1/pedidos" \
  -H "Content-Type: application/json" \
  -d '{"productoId": 1, "cantidad": 1}' > /dev/null

for ruta in /metrics /ready /api/v1/caos/caida; do
  codigo="$(curl -s -o /dev/null -w '%{http_code}' -X POST "$URL$ruta")"
  if [ "$codigo" != "403" ]; then
    echo "La ruta interna $ruta responde $codigo a través del balanceador"
    exit 1
  fi
done

echo "Smoke test OK"
