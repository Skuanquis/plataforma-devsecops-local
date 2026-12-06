#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."

REPO="${REPO:-Skuanquis/plataforma-devsecops-local}"
VERSION_RUNNER="${VERSION_RUNNER:-2.338.2}"
DIRECTORIO="runner/actions-runner"

case "$(uname -s)" in
  MINGW* | MSYS* | CYGWIN*)
    SISTEMA=win; PAQUETE="actions-runner-win-x64-$VERSION_RUNNER.zip"; CONFIGURAR="./config.cmd"; EJECUTAR="./run.cmd" ;;
  Darwin)
    SISTEMA=osx; PAQUETE="actions-runner-osx-x64-$VERSION_RUNNER.tar.gz"; CONFIGURAR="./config.sh"; EJECUTAR="./run.sh" ;;
  *)
    SISTEMA=linux; PAQUETE="actions-runner-linux-x64-$VERSION_RUNNER.tar.gz"; CONFIGURAR="./config.sh"; EJECUTAR="./run.sh" ;;
esac

mkdir -p "$DIRECTORIO"

if [ ! -f "$DIRECTORIO/$PAQUETE" ]; then
  echo "Descargando el runner $VERSION_RUNNER ($SISTEMA)..."
  curl -fL -o "$DIRECTORIO/$PAQUETE" "https://github.com/actions/runner/releases/download/v$VERSION_RUNNER/$PAQUETE"
fi

if [ ! -f "$DIRECTORIO/.runner" ]; then
  if [ "$SISTEMA" = win ]; then
    unzip -oq "$DIRECTORIO/$PAQUETE" -d "$DIRECTORIO"
  else
    tar -xzf "$DIRECTORIO/$PAQUETE" -C "$DIRECTORIO"
  fi

  TOKEN="$(gh api -X POST "repos/$REPO/actions/runners/registration-token" --jq .token)"
  (cd "$DIRECTORIO" && $CONFIGURAR --unattended --replace \
    --url "https://github.com/$REPO" \
    --token "$TOKEN" \
    --name runner-local \
    --labels local \
    --work _trabajo)
fi

echo "PLATAFORMA_ENV_FILE=$(pwd)/.env" > "$DIRECTORIO/.env"

echo "Runner registrado en $REPO con las etiquetas self-hosted y local."
echo "Iniciando el runner (Ctrl+C para detenerlo)..."
cd "$DIRECTORIO" && exec $EJECUTAR
