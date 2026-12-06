#!/bin/sh
set -eu

export VAULT_ADDR="http://vault:8200"
export VAULT_TOKEN="$(cat /run/secrets/vault_root_token)"

until vault status >/dev/null 2>&1; do
  echo "Esperando a Vault..."
  sleep 2
done

vault kv put secret/ventas/db \
  usuario=ventas_app \
  password="$(cat /run/secrets/db_app_password)"

vault policy write ventas-api /politicas/ventas-api.hcl

vault token create \
  -policy=ventas-api \
  -display-name=ventas-api \
  -ttl=720h \
  -field=token > /vault/token/app-token

chown 1000:1000 /vault/token/app-token
chmod 400 /vault/token/app-token

echo "Secretos cargados y token de la aplicación generado con la política ventas-api"
