#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."

if [ -f .env ]; then
  echo "El archivo .env ya existe, no se sobrescribe."
  exit 0
fi

generar() {
  head -c 48 /dev/urandom | base64 | tr -dc 'A-Za-z0-9' | head -c 32
}

cat > .env <<EOF
APP_IMAGEN=ghcr.io/skuanquis/ventas-api
APP_VERSION=local

DB_ADMIN_PASSWORD=$(generar)
DB_APP_PASSWORD=$(generar)
VAULT_ROOT_TOKEN=$(generar)
GRAFANA_ADMIN_PASSWORD=$(generar)
EOF

chmod 600 .env
echo "Archivo .env generado con credenciales aleatorias."
echo "Contraseña de Grafana (usuario admin): $(grep GRAFANA_ADMIN_PASSWORD .env | cut -d= -f2)"
