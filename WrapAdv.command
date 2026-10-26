#!/bin/bash
# WrapAdv - lançador para macOS. Duplo clique no Finder para abrir.
cd "$(dirname "$0")" || exit 1
# O wrapadv.sh também cria o atalho (WrapAdv.app) na primeira vez.
exec ./wrapadv.sh
