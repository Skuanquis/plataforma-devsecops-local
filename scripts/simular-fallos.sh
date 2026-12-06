#!/usr/bin/env bash
set -euo pipefail

URL="${URL_BALANCEADOR:-http://localhost:8080}"
PROMETHEUS="${URL_PROMETHEUS:-http://localhost:9090}"
REGISTRO="$(mktemp)"
TRAFICO_PID=""

caos() {
  docker exec "$1" node -e "fetch('http://127.0.0.1:3000/api/v1/caos/$2', { method: 'POST' }).then((r) => console.log('$1 -> $2:', r.status))"
}

iniciar_trafico() {
  : > "$REGISTRO"
  (
    while true; do
      curl -s -o /dev/null -w '%{http_code}\n' "$URL/api/v1/productos" >> "$REGISTRO" || echo "000" >> "$REGISTRO"
      sleep 0.1
    done
  ) &
  TRAFICO_PID=$!
}

detener_trafico() {
  kill "$TRAFICO_PID" 2>/dev/null || true
  wait "$TRAFICO_PID" 2>/dev/null || true
  local total fallos
  total="$(wc -l < "$REGISTRO")"
  fallos="$(grep -cv '^200$' "$REGISTRO" || true)"
  echo "Peticiones de clientes durante la prueba: $total | fallidas: $fallos"
}

esperar_estado() {
  local instancia="$1" esperado="$2"
  for _ in $(seq 1 60); do
    if [ "$(docker inspect -f '{{.State.Health.Status}}' "$instancia" 2>/dev/null)" = "$esperado" ]; then
      echo "$instancia está $esperado"
      return 0
    fi
    sleep 2
  done
  echo "$instancia no llegó a $esperado"
  return 1
}

alertas_activas() {
  echo "Alertas en Prometheus:"
  curl -s "$PROMETHEUS/api/v1/alerts" |
    grep -oE '"(alertname|state)":"[^"]+"' |
    sed -E 's/"[a-z]+":"([^"]+)"/\1/' |
    paste - - |
    sed 's/^/  /'
}

caida() {
  echo "== 1. Caída del proceso de app1 (reinicio automático por la política restart) =="
  local reinicios
  reinicios="$(docker inspect -f '{{.RestartCount}}' app1)"
  iniciar_trafico
  caos app1 caida
  sleep 3
  esperar_estado app1 healthy
  detener_trafico
  echo "Reinicios de app1: $reinicios -> $(docker inspect -f '{{.RestartCount}}' app1)"
}

enfermo() {
  echo "== 2. app2 deja de pasar el healthcheck (autoheal la reinicia) =="
  local inicio
  inicio="$(docker inspect -f '{{.State.StartedAt}}' app2)"
  iniciar_trafico
  caos app2 enfermo
  esperar_estado app2 unhealthy
  sleep 10
  esperar_estado app2 healthy
  detener_trafico
  echo "Inicio de app2: $inicio -> $(docker inspect -f '{{.State.StartedAt}}' app2)"
  docker logs --since 3m autoheal 2>&1 | tail -3
}

detenida() {
  echo "== 3. app3 detenida (alerta InstanciaCaida y correo en Mailpit) =="
  iniciar_trafico
  docker stop app3 > /dev/null
  echo "app3 detenida, esperando a que se dispare la alerta..."
  sleep 40
  alertas_activas
  docker start app3 > /dev/null
  esperar_estado app3 healthy
  detener_trafico
  echo "Los correos de alerta y de resolución se ven en http://localhost:8025"
}

errores() {
  echo "== 4. app1 responde 503 durante 90 s (el balanceador reintenta en otra instancia) =="
  iniciar_trafico
  caos app1 "errores?segundos=90"
  sleep 60
  alertas_activas
  detener_trafico
}

lento() {
  echo "== 5. Todas las instancias responden lento durante 90 s (alerta LatenciaAlta) =="
  for instancia in app1 app2 app3; do caos "$instancia" "lento?segundos=90"; done
  iniciar_trafico
  sleep 60
  alertas_activas
  detener_trafico
}

trap 'kill "$TRAFICO_PID" 2>/dev/null || true; rm -f "$REGISTRO"' EXIT

case "${1:-todos}" in
  caida) caida ;;
  enfermo) enfermo ;;
  detenida) detenida ;;
  errores) errores ;;
  lento) lento ;;
  todos) caida; enfermo; detenida; errores; lento ;;
  *) echo "Uso: $0 [todos|caida|enfermo|detenida|errores|lento]"; exit 1 ;;
esac
