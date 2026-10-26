#!/usr/bin/env node
'use strict';
// Executado pelo atalho: abre o WrapAdv no navegador padrão (inicia o servidor se ainda não roda).
const { abrirApp } = require('../src/abrir-app');

abrirApp().then((r) => {
  process.exit(r.estado === 'ja-rodando' || r.estado === 'iniciado' ? 0 : 1);
}).catch((err) => {
  console.error(`Falha ao abrir: ${err.message}`);
  process.exit(1);
});
