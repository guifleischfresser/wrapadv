'use strict';
// Nomes de pasta: slug ASCII, minúsculo, com hífen. O nome com acentos fica só no JSON.
const MAX_SLUG = 40;
const LIMITE_CAMINHO = 200; // o limite clássico do Windows é 260
const RESERVADOS_WIN = new Set(['con', 'prn', 'aux', 'nul', 'com1', 'com2', 'com3', 'com4', 'lpt1', 'lpt2', 'lpt3']);

function slugify(texto, max = MAX_SLUG) {
  let s = String(texto || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/&/g, ' e ').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  if (s.length > max) s = s.slice(0, max).replace(/-+$/g, '');
  if (RESERVADOS_WIN.has(s)) s = `${s}-x`;
  return s || 'sem-nome';
}

/** Slug do cliente com sufixo -pf/-pj; o total respeita MAX_SLUG. */
function slugCliente(nome, tipo) {
  const sufixo = tipo === 'PJ' ? '-pj' : '-pf';
  return `${slugify(nome, MAX_SLUG - sufixo.length)}${sufixo}`;
}

/** Pasta do caso: <CNJ>-<assunto> ou <AAAA>-<seq>-<assunto>. */
function nomePastaCaso({ numeroCnj, ano, seq, assunto }) {
  const a = slugify(assunto || 'caso');
  if (numeroCnj) return `${numeroCnj}-${a}`;
  return `${ano}-${String(seq).padStart(3, '0')}-${a}`;
}

function avisoCaminhoLongo(caminho) {
  return String(caminho).length > LIMITE_CAMINHO
    ? `O caminho tem ${String(caminho).length} caracteres e pode passar do limite do Windows. Use uma raiz mais curta.`
    : null;
}

module.exports = { MAX_SLUG, LIMITE_CAMINHO, slugify, slugCliente, nomePastaCaso, avisoCaminhoLongo };
