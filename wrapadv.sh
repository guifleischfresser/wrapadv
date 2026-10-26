#!/usr/bin/env bash
# WrapAdv - lançador para Linux (e usado pelo WrapAdv.command no macOS).
set -e
cd "$(dirname "$0")"
if ! command -v node >/dev/null 2>&1; then
  echo "O Node.js não foi encontrado. Instale o Node 20 ou mais novo (https://nodejs.org) e abra de novo."
  exit 1
fi
MAIOR="$(node -p 'process.versions.node.split(".")[0]')"
if [ "$MAIOR" -lt 20 ]; then
  echo "O WrapAdv precisa do Node 20 ou mais novo. Versão encontrada: $(node -v)."
  exit 1
fi
if [ ! -d node_modules ]; then
  echo "Preparando na primeira vez..."
  npm ci --omit=dev
fi
# Cria o atalho na Área de Trabalho só na primeira vez (silencioso).
node bin/atalho.js --criar --silencioso >/dev/null 2>&1 || true
exec node bin/wrapadv.js
