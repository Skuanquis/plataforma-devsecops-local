#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."

REPO="${REPO:-Skuanquis/plataforma-devsecops-local}"

RUNNER_TOKEN="$(gh api -X POST "repos/$REPO/actions/runners/registration-token" --jq .token)"
export RUNNER_TOKEN

docker compose -f runner/docker-compose.yaml up -d
echo "Runner local registrado en $REPO con la etiqueta 'local'."
