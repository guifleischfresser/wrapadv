'use strict';
// O que o atalho executa: abre o WrapAdv no navegador padrão, iniciando o servidor se preciso.
// Tudo que toca o sistema (HTTP, processo, navegador, relógio) é injetável para teste.
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { spawn: spawnReal } = require('node:child_process');
const { pathToFileURL } = require('node:url');
const { abrirNavegador } = require('./abrir-navegador');
const { defaultDataDir } = require('./store');

const PORTA_PADRAO = 3790;
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));

function portaDoAmbiente(env = process.env) {
  const n = Number(env.WRAPADV_PORT || env.PORT);
  return Number.isInteger(n) && n > 0 && n < 65536 ? n : PORTA_PADRAO;
}

/** 'wrapadv' (nosso servidor), 'livre' (ninguém escutando) ou 'outro' (porta usada por outro programa). */
function verificarSaude(porta, { timeoutMs = 1500 } = {}) {
  return new Promise((resolve) => {
    const req = http.get({ host: '127.0.0.1', port: porta, path: '/api/saude', timeout: timeoutMs }, (res) => {
      let texto = '';
      res.setEncoding('utf8');
      res.on('data', (c) => { if (texto.length < 4096) texto += c; });
      res.on('end', () => {
        let json = null;
        try { json = JSON.parse(texto); } catch { /* não é JSON */ }
        resolve(res.statusCode === 200 && json && json.app === 'wrapadv' && json.ok === true ? 'wrapadv' : 'outro');
      });
      res.on('error', () => resolve('outro'));
    });
    req.on('timeout', () => { req.destroy(); resolve('outro'); });
    req.on('error', (err) => resolve(err.code === 'ECONNREFUSED' ? 'livre' : 'outro'));
  });
}

/** Inicia o servidor desacoplado, com a saída no log. Devolve o processo filho. */
function iniciarServidor({ porta, appDir, logFile, env = process.env, execPath = process.execPath, spawn = spawnReal }) {
  fs.mkdirSync(path.dirname(logFile), { recursive: true });
  const fd = fs.openSync(logFile, 'a');
  try {
    const child = spawn(execPath, [path.join(appDir, 'bin', 'wrapadv.js'), '--no-open', '--port', String(porta)], {
      cwd: appDir, env, detached: true, windowsHide: true, stdio: ['ignore', fd, fd],
    });
    if (child && typeof child.unref === 'function') child.unref();
    return child;
  } finally {
    fs.closeSync(fd);
  }
}

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/**
 * Sem console (Windows) ninguém vê um erro no terminal. Então gravamos no log e abrimos uma página
 * local simples no navegador padrão. Funciona igual nos três sistemas.
 */
function mostrarErro(mensagem, { logDir, abrir = abrirNavegador, agora = () => new Date() } = {}) {
  let pagina = null;
  try {
    fs.mkdirSync(logDir, { recursive: true });
    fs.appendFileSync(path.join(logDir, 'atalho.log'), `${agora().toISOString()} ${mensagem}\n`);
    pagina = path.join(logDir, 'erro.html');
    fs.writeFileSync(pagina, `<!doctype html><html lang="pt-BR"><meta charset="utf-8"><title>WrapAdv não abriu</title>`
      + `<body style="font:18px/1.5 system-ui;max-width:40em;margin:3em auto;padding:0 1em"><h1>O WrapAdv não abriu</h1><p>${esc(mensagem)}</p>`
      + `<p>Mais detalhes em <code>${esc(logDir)}</code>.</p></body></html>`);
  } catch { /* sem log: ainda tentamos avisar */ }
  if (pagina) abrir(pathToFileURL(pagina).href);
}

/**
 * Fluxo principal. Devolve { estado: 'ja-rodando' | 'iniciado' | 'porta-ocupada' | 'falhou', url }.
 */
async function abrirApp({
  porta = portaDoAmbiente(), appDir = path.resolve(__dirname, '..'), dataDir = defaultDataDir(), env = process.env,
  verificar = verificarSaude, iniciar = iniciarServidor, abrir = abrirNavegador, erro = null,
  esperar = dormir, agora = Date.now, timeoutMs = 15000, intervaloMs = 300,
} = {}) {
  const url = `http://127.0.0.1:${porta}/`;
  const logDir = path.join(dataDir, 'logs');
  const falhar = (estado, mensagem) => {
    (erro || ((m) => mostrarErro(m, { logDir, abrir })))(mensagem);
    return { estado, url, mensagem };
  };

  const inicial = await verificar(porta);
  if (inicial === 'wrapadv') { abrir(url); return { estado: 'ja-rodando', url }; }
  if (inicial === 'outro') {
    return falhar('porta-ocupada', `A porta ${porta} está sendo usada por outro programa. Feche-o ou defina outra porta na variável WRAPADV_PORT e abra o WrapAdv de novo.`);
  }

  let saiu = false;
  let child;
  try {
    child = iniciar({ porta, appDir, logFile: path.join(logDir, 'servidor.log'), env });
  } catch (err) {
    return falhar('falhou', `Não consegui iniciar o servidor: ${err.message}`);
  }
  if (child && typeof child.on === 'function') {
    child.on('exit', () => { saiu = true; });
    child.on('error', () => { saiu = true; });
  }
  const limite = agora() + timeoutMs;
  while (agora() < limite) {
    await esperar(intervaloMs);
    const s = await verificar(porta);
    if (s === 'wrapadv') { abrir(url); return { estado: 'iniciado', url }; }
    if (s === 'outro') return falhar('porta-ocupada', `A porta ${porta} está sendo usada por outro programa.`);
    if (saiu) break;
  }
  return falhar('falhou', `O servidor não ficou pronto${saiu ? ' (ele encerrou)' : ' em 15 segundos'}. Veja ${path.join(logDir, 'servidor.log')}.`);
}

module.exports = { abrirApp, verificarSaude, iniciarServidor, mostrarErro, portaDoAmbiente, PORTA_PADRAO };
