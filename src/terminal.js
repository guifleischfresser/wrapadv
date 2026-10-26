'use strict';
// "Abrir no terminal" (plano §8.2): janela nativa com o MESMO --settings, --setting-sources e
// modo da conversa. Só listas de argumentos (sem shell string), exceto onde o SO exige uma
// linha de comando (osascript recebe o comando em argv; cmd.exe usa citação própria).
const { spawn } = require('node:child_process');
const { quoteCmdArg } = require('./proc');
const { which } = require('./which');

function shQuote(s) {
  return `'${String(s).replace(/'/g, `'\\''`)}'`;
}

/** Texto para copiar (quando nenhum terminal é encontrado). */
function comandoParaCopiar({ plataforma, cwd, bin, args }) {
  if (plataforma === 'win32') return `cd /d ${quoteCmdArg(cwd)} && ${[bin, ...args].map(quoteCmdArg).join(' ')}`;
  return `cd ${shQuote(cwd)} && ${[bin, ...args].map(shQuote).join(' ')}`;
}

/**
 * Plano de execução, sem abrir nada. Devolve { spawn: {command, args, options}|null, copiar }.
 * @param {object} o
 * @param {string} o.bin caminho do claude
 * @param {string[]} o.args argumentos do claude (montarArgsTerminal)
 * @param {string} o.cwd pasta do caso
 * @param {(nome: string) => string|null} [o.achar] resolve executáveis no PATH
 */
function planejarTerminal({ plataforma = process.platform, bin, args, cwd, achar = (n) => which(n, { platform: plataforma }) }) {
  const copiar = comandoParaCopiar({ plataforma, cwd, bin, args });
  if (plataforma === 'win32') {
    const wt = achar('wt.exe');
    if (wt) return { spawn: { command: wt, args: ['-d', cwd, bin, ...args], options: {} }, copiar };
    const linha = ['/c', 'start', '""', '/D', quoteCmdArg(cwd), quoteCmdArg(bin), ...args.map(quoteCmdArg)].join(' ');
    return { spawn: { command: 'cmd.exe', args: [linha], options: { windowsVerbatimArguments: true } }, copiar };
  }
  if (plataforma === 'darwin') {
    const comando = `cd ${shQuote(cwd)} && ${[bin, ...args].map(shQuote).join(' ')}`;
    return {
      spawn: { command: 'osascript', args: ['-e', 'on run argv', '-e', 'tell application "Terminal" to do script (item 1 of argv)', '-e', 'tell application "Terminal" to activate', '-e', 'end run', '--', comando], options: {} },
      copiar,
    };
  }
  const gnome = achar('gnome-terminal');
  if (gnome) return { spawn: { command: gnome, args: [`--working-directory=${cwd}`, '--', bin, ...args], options: {} }, copiar };
  const konsole = achar('konsole');
  if (konsole) return { spawn: { command: konsole, args: ['--workdir', cwd, '-e', bin, ...args], options: {} }, copiar };
  const x = achar('x-terminal-emulator') || achar('xterm');
  if (x) return { spawn: { command: x, args: ['-e', bin, ...args], options: { cwd } }, copiar };
  return { spawn: null, copiar };
}

/** Abre o terminal. Se não der, devolve o comando para copiar. */
function abrirTerminal(opcoes, { spawnFn = spawn } = {}) {
  const plano = planejarTerminal(opcoes);
  if (!plano.spawn) return Promise.resolve({ aberto: false, copiar: plano.copiar });
  return new Promise((resolve) => {
    let child;
    try {
      child = spawnFn(plano.spawn.command, plano.spawn.args, { ...plano.spawn.options, detached: true, stdio: 'ignore', windowsHide: false });
    } catch {
      resolve({ aberto: false, copiar: plano.copiar });
      return;
    }
    child.once('error', () => resolve({ aberto: false, copiar: plano.copiar }));
    child.once('spawn', () => { child.unref(); resolve({ aberto: true, copiar: plano.copiar }); });
  });
}

module.exports = { shQuote, comandoParaCopiar, planejarTerminal, abrirTerminal };
