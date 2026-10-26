'use strict';
// Abre um endereço no navegador PADRÃO do sistema. Nunca usa modo app nem um navegador específico.
const { spawn: spawnReal } = require('node:child_process');

const PROTOCOLOS = new Set(['http:', 'https:', 'file:']);

/**
 * Monta o comando por plataforma. No Windows usa rundll32 (programa gráfico: não abre console e,
 * sem shell, o "&" da URL não é interpretado).
 */
function comandoAbrir(url, plataforma = process.platform) {
  let u;
  try { u = new URL(String(url)); } catch { throw new Error('Endereço inválido.'); }
  if (!PROTOCOLOS.has(u.protocol)) throw new Error('Só abro endereços http, https ou file.');
  const alvo = u.href;
  if (plataforma === 'win32') return { comando: 'rundll32', args: ['url.dll,FileProtocolHandler', alvo] };
  if (plataforma === 'darwin') return { comando: 'open', args: [alvo] };
  return { comando: 'xdg-open', args: [alvo] };
}

/** `spawn` e `onError` são injetáveis para teste. Devolve o comando usado. */
function abrirNavegador(url, { plataforma = process.platform, spawn = spawnReal, onError = () => {} } = {}) {
  const cmd = comandoAbrir(url, plataforma);
  try {
    const child = spawn(cmd.comando, cmd.args, { stdio: 'ignore', detached: true, windowsHide: true });
    if (child && typeof child.on === 'function') child.on('error', onError);
    if (child && typeof child.unref === 'function') child.unref();
  } catch (err) {
    onError(err);
  }
  return cmd;
}

module.exports = { comandoAbrir, abrirNavegador };
