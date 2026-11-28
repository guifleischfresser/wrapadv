'use strict';
// Chaves das integrações (DataJud e Jusbrasil). Ficam SÓ no computador do advogado:
//   1) variável de ambiente (WRAPADV_DATAJUD_KEY, WRAPADV_JUSBRASIL_TOKEN, WRAPADV_JUSBRASIL_BASE), ou
//   2) <pasta de dados do WrapAdv>/integracoes.json (permissão 0600).
// A pasta de dados é negada ao Claude pela política, e nada disto vai para o repositório.
// A tela nunca recebe a chave de volta: só "configurada", a origem e os 4 últimos caracteres.
const path = require('node:path');
const { readJson, writeJsonAtomic } = require('../store');

const ARQUIVO = 'integracoes.json';

function arquivo(dataDir) {
  return path.join(dataDir, ARQUIVO);
}

function limpo(x) {
  return typeof x === 'string' ? x.trim() : '';
}

/** Credenciais efetivas (ambiente vence o arquivo). */
function lerCredenciais(dataDir, env = process.env) {
  const salvo = readJson(arquivo(dataDir), {}) || {};
  const dj = salvo.datajud || {};
  const jb = salvo.jusbrasil || {};
  const de = (valEnv, valArq) => (limpo(valEnv) ? { valor: limpo(valEnv), origem: 'ambiente' } : (limpo(valArq) ? { valor: limpo(valArq), origem: 'arquivo' } : { valor: '', origem: null }));
  const chave = de(env.WRAPADV_DATAJUD_KEY, dj.chave);
  const token = de(env.WRAPADV_JUSBRASIL_TOKEN, jb.token);
  const base = de(env.WRAPADV_JUSBRASIL_BASE, jb.base);
  return {
    datajud: { chave: chave.valor, origem: chave.origem },
    jusbrasil: { token: token.valor, origem: token.origem, base: base.valor || null },
  };
}

function mascarar(s) {
  const t = limpo(s);
  if (!t) return null;
  return t.length <= 8 ? '••••' : `••••${t.slice(-4)}`;
}

/** O que a tela pode ver. */
function visaoPublica(cred) {
  return {
    datajud: { configurada: Boolean(cred.datajud.chave), origem: cred.datajud.origem, final: mascarar(cred.datajud.chave) },
    jusbrasil: { configurada: Boolean(cred.jusbrasil.token), origem: cred.jusbrasil.origem, final: mascarar(cred.jusbrasil.token), base: cred.jusbrasil.base },
  };
}

/**
 * Grava no arquivo. Em cada campo: string = trocar, null = apagar, ausente = manter.
 * @param {string} dataDir
 * @param {{datajud?: {chave?: string|null}, jusbrasil?: {token?: string|null, base?: string|null}}} patch
 */
function salvarCredenciais(dataDir, patch) {
  const atual = readJson(arquivo(dataDir), {}) || {};
  const novo = { datajud: { ...(atual.datajud || {}) }, jusbrasil: { ...(atual.jusbrasil || {}) } };
  const aplicar = (alvo, origem, campos) => {
    if (!origem || typeof origem !== 'object') return;
    for (const k of campos) {
      if (!(k in origem)) continue;
      const v = origem[k];
      if (v === null || limpo(v) === '') delete alvo[k];
      else if (typeof v === 'string' && v.length <= 4096 && !/[\r\n]/.test(v)) alvo[k] = v.trim();
      else { const e = new Error(`Valor inválido em ${k}.`); e.status = 400; throw e; }
    }
  };
  aplicar(novo.datajud, patch && patch.datajud, ['chave']);
  aplicar(novo.jusbrasil, patch && patch.jusbrasil, ['token', 'base']);
  writeJsonAtomic(arquivo(dataDir), novo, { mode: 0o600 });
  return novo;
}

module.exports = { ARQUIVO, lerCredenciais, salvarCredenciais, visaoPublica, mascarar };
