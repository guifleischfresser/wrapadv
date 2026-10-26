#!/usr/bin/env node
'use strict';
// Hook SessionStart: avisa o app (POST /api/interno/sessao-carregada) de que o settings da
// sessão foi carregado. Sem este sinal em até 10 s após o init, o app encerra a conversa
// (o CLI ignora em silêncio um settings inválido). URL, token e id da execução vêm do `env`
// do próprio settings. Sempre sai com 0: nunca atrapalha a sessão.
const http = require('node:http');

const url = process.env.WRAPADV_URL;
const token = process.env.WRAPADV_TOKEN || '';
const runId = process.env.WRAPADV_RUN_ID || '';

process.stdin.resume();
process.stdin.on('data', () => {});

function fim() { process.exit(0); }

if (!url || !runId) fim();
else {
  const corpo = Buffer.from(JSON.stringify({ runId }));
  const req = http.request(`${url}/api/interno/sessao-carregada`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'content-length': corpo.length, 'x-wrapadv-run-token': token },
    timeout: 5000,
  }, (res) => { res.resume(); res.on('end', fim); });
  req.on('timeout', () => req.destroy());
  req.on('error', fim);
  req.end(corpo);
  setTimeout(fim, 6000).unref();
}
