#!/bin/bash
# WrapAdv - lançador para macOS. Duplo clique no Finder para abrir.
cd "$(dirname "$0")" || exit 1
exec ./wrapadv.sh
