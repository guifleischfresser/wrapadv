'use strict';
// Acervo do escritório: pasta antiga de clientes, FORA da raiz, que o Claude só consulta.
// Nada é gravado nela — nem pelo Claude (settings + hook + política) nem pelo app (adotar recusa).
// Resolução: WRAPADV_ACERVO (nesta execução) → config.json (acervoRaiz) → sem acervo.
const fs = require('node:fs');
const path = require('node:path');
const { normalizar, dentro, limparPrefixoWindows } = require('../permissoes/politica');

function erro(msg) {
  return Object.assign(new Error(msg), { status: 400 });
}

/** Tira aspas e espaços de um caminho colado; no Windows aceita \\?\C:\... */
function limparCaminho(valor, plataforma = process.platform) {
  let p = String(valor || '').trim();
  if ((p.startsWith('"') && p.endsWith('"')) || (p.startsWith("'") && p.endsWith("'"))) p = p.slice(1, -1).trim();
  return plataforma === 'win32' && p ? limparPrefixoWindows(p) : p;
}

/** Caminho configurado (ainda não validado) e se veio da variável de ambiente. */
function acervoConfigurado({ config = {}, env = {}, plataforma = process.platform } = {}) {
  const doEnv = limparCaminho(env.WRAPADV_ACERVO, plataforma);
  if (doEnv) return { caminho: doEnv, forcadoPorAmbiente: true };
  const doConfig = typeof config.acervoRaiz === 'string' ? limparCaminho(config.acervoRaiz, plataforma) : '';
  return { caminho: doConfig || null, forcadoPorAmbiente: false };
}

const ehDirReal = (p) => { try { return fs.statSync(p).isDirectory(); } catch { return false; } };
const realpathReal = (p) => fs.realpathSync(p);

/**
 * Valida a pasta do acervo e devolve o caminho absoluto (com realpath). Lança erro 400 em português.
 * @param {string} caminho
 * @param {{ escritorios?: (string|null)[], dataDir?: string, plataforma?: string, ehDir?: Function, realpath?: Function }} o
 */
function validarAcervo(caminho, { escritorios = [], dataDir, plataforma = process.platform, ehDir = ehDirReal, realpath = realpathReal } = {}) {
  const P = plataforma === 'win32' ? path.win32 : path.posix;
  const p = limparCaminho(caminho, plataforma);
  if (!p) throw erro('Informe o caminho da pasta do acervo.');
  if (!P.isAbsolute(p) || (plataforma === 'win32' && !/^([a-zA-Z]:[\\/]|\\\\[^\\])/.test(p))) {
    throw erro('Use um caminho absoluto (ex.: C:\\Users\\voce\\Acervo ou /home/voce/acervo).');
  }
  const ctx = { plataforma, realpath };
  const abs = normalizar(ctx, p, '/');
  if (P.parse(abs).root === abs) throw erro('Escolha uma pasta, não a raiz do disco.');
  if (!ehDir(abs)) throw erro('A pasta do acervo não existe.');
  const sobrepoe = (outra) => {
    if (!outra) return false;
    const o = normalizar(ctx, outra, '/');
    return dentro(ctx, abs, o) || dentro(ctx, o, abs);
  };
  if (escritorios.some(sobrepoe)) throw erro('O acervo não pode ser a pasta do escritório nem ficar dentro ou acima dela.');
  if (sobrepoe(dataDir)) throw erro('O acervo não pode ser a pasta de dados do WrapAdv nem ficar dentro ou acima dela.');
  return abs;
}

/**
 * Acervo efetivo nesta execução: { caminho, existe, forcadoPorAmbiente, erro }.
 * `caminho` só vem preenchido quando a pasta passou na validação (é o que vai ao Claude).
 */
function acervoEfetivo({ config, env, escritorios, dataDir, plataforma = process.platform, ehDir, realpath } = {}) {
  const cfg = acervoConfigurado({ config, env, plataforma });
  const base = { configurado: cfg.caminho, forcadoPorAmbiente: cfg.forcadoPorAmbiente };
  if (!cfg.caminho) return { ...base, caminho: null, existe: false, erro: null };
  try {
    return { ...base, caminho: validarAcervo(cfg.caminho, { escritorios, dataDir, plataforma, ehDir, realpath }), existe: true, erro: null };
  } catch (err) {
    return { ...base, caminho: null, existe: (ehDir || ehDirReal)(cfg.caminho), erro: err.message };
  }
}

/** Erro 400 se o caminho estiver dentro do acervo (o app nunca grava lá). */
function recusarNoAcervo(caminho, acervo, { plataforma = process.platform, realpath = realpathReal } = {}) {
  if (!acervo || !caminho) return;
  const ctx = { plataforma, realpath };
  if (dentro(ctx, normalizar(ctx, caminho, '/'), normalizar(ctx, acervo, '/'))) {
    throw erro('Esta pasta está no acervo, que é somente leitura: o WrapAdv não grava nada lá (nem caso.json). Peça ao Claude para consultá-la na conversa.');
  }
}

module.exports = { acervoConfigurado, validarAcervo, acervoEfetivo, recusarNoAcervo, limparCaminho };
