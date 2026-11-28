'use strict';
// Varredura do disco → índice reconstruível (plano §4, §4.3). O disco é a fonte da verdade:
// o índice é só cache. Acha casos (pastas com caso.json), clientes (ficha e atalhos) e pastas
// ainda não catalogadas.
const fs = require('node:fs');
const path = require('node:path');
const { readJson } = require('../store');
const { AREAS, areaPorId, areaValida } = require('./areas');
const { mascararDocumento } = require('./documento');
const { detectarNuvem } = require('./nuvem');

const PROFUNDIDADE_MAX = 6;
// MEMORIA, WIKI, HANDOFFS e _versoes são do assistente jurídico (mod), não casos.
const IGNORAR = new Set(['node_modules', 'ESTILO', '_cadastro', 'MEMORIA', 'WIKI', 'HANDOFFS', '_versoes']);

function subdirs(dir) {
  try {
    return fs.readdirSync(dir, { withFileTypes: true })
      .filter((e) => e.isDirectory() && !e.name.startsWith('.') && !IGNORAR.has(e.name))
      .map((e) => e.name).sort();
  } catch { return []; }
}

const existe = (p) => { try { return fs.statSync(p).isFile(); } catch { return false; } };

function coletar(dir, depth, acc) {
  const cli = path.join(dir, 'cliente.json');
  if (existe(cli)) {
    const c = readJson(cli, null);
    if (c && c.id && c.nome) acc.fichas.set(c.id, { ...c, _dir: dir });
    else if (c && c.clienteId) acc.atalhos.push({ clienteId: c.clienteId, area: c.area, dir });
  }
  if (existe(path.join(dir, 'caso.json'))) {
    acc.casoDirs.push(dir);
    return;
  }
  if (depth >= PROFUNDIDADE_MAX) return;
  for (const n of subdirs(dir)) coletar(path.join(dir, n), depth + 1, acc);
}

function fichasEmCadastro(raiz, acc) {
  const base = path.join(raiz, '_cadastro', 'clientes');
  try {
    for (const slug of fs.readdirSync(base)) {
      const c = readJson(path.join(base, slug, 'cliente.json'), null);
      if (c && c.id) acc.fichas.set(c.id, { ...c, _dir: path.join(base, slug) });
    }
  } catch { /* sem cadastro */ }
}

/**
 * @param {string} raiz
 * @param {{ adotados?: string[], ignorados?: string[] }} [o] casos adotados fora da raiz e pastas ignoradas
 */
function varrer(raiz, { adotados = [], ignorados = [] } = {}) {
  const acc = { fichas: new Map(), atalhos: [], casoDirs: [] };
  if (raiz && fs.existsSync(raiz)) {
    fichasEmCadastro(raiz, acc);
    coletar(raiz, 0, acc);
  }
  for (const a of adotados) {
    if (!acc.casoDirs.includes(a) && existe(path.join(a, 'caso.json'))) {
      acc.casoDirs.push(a);
      const cli = readJson(path.join(path.dirname(a), 'cliente.json'), null);
      if (cli && cli.id) acc.fichas.set(cli.id, { ...cli, _dir: path.dirname(a) });
    }
  }

  const casos = [];
  for (const dir of acc.casoDirs) {
    const c = readJson(path.join(dir, 'caso.json'), null);
    if (!c || !c.id) continue;
    const ficha = acc.fichas.get(c.clienteId);
    const area = areaPorId(c.area);
    const priv = c.privacidade || {};
    casos.push({
      id: c.id, clienteId: c.clienteId, area: c.area, titulo: c.titulo || path.basename(dir), assunto: c.assunto || '',
      numeroCnj: c.numeroCnj || null, fase: c.fase || 'ativo', caminho: dir, fichaDir: ficha ? ficha._dir : null,
      adotado: Boolean(c.adotado), sigiloReforcado: Boolean(priv.sigiloReforcado || (area && area.sigiloReforcado)),
      segredoDeJustica: Boolean(priv.segredoDeJustica), claudeModo: (c.claude && c.claude.modo) || null,
      foraDaRaiz: !(raiz && path.relative(raiz, dir) && !path.relative(raiz, dir).startsWith('..') && !path.isAbsolute(path.relative(raiz, dir))),
      parteContraria: c.parteContraria || [], orgao: c.orgao || null, consentimentoIa: c.consentimentoIa || null,
    });
  }

  const clientes = [...acc.fichas.values()].map((f) => {
    const areasSet = new Map();
    for (const a of acc.atalhos.filter((x) => x.clienteId === f.id)) if (areaValida(a.area)) areasSet.set(a.area, a.dir);
    for (const c of casos.filter((x) => x.clienteId === f.id)) if (!areasSet.has(c.area)) areasSet.set(c.area, null);
    return {
      id: f.id, tipo: f.tipo, nome: f.nome, nomeExibicao: f.nomeExibicao || f.nome, slug: path.basename(f._dir),
      fichaDir: f._dir, documentoMascarado: mascararDocumento(f.documento),
      areas: [...areasSet.entries()].map(([area, caminho]) => ({ area, caminho })),
    };
  }).sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));

  const areas = AREAS.map((a) => ({
    id: a.id, nome: a.nome, sigiloReforcado: a.sigiloReforcado,
    clientes: clientes.filter((c) => c.areas.some((x) => x.area === a.id)).length,
    casos: casos.filter((c) => c.area === a.id).length,
  }));

  return {
    versao: 1, raiz, geradoEm: new Date().toISOString(), nuvem: detectarNuvem(raiz),
    areas, clientes, casos, naoCatalogadas: raiz ? naoCatalogadas(raiz, casos, ignorados) : [],
  };
}

/** Pastas que ainda não têm caso.json/cliente.json: candidatas a "adotar no lugar". */
function naoCatalogadas(raiz, casos, ignorados) {
  const catalogados = new Set(casos.map((c) => c.caminho));
  const ign = new Set(ignorados);
  const out = [];
  for (const nomeArea of subdirs(raiz)) {
    const areaDir = path.join(raiz, nomeArea);
    const area = areaValida(nomeArea) ? nomeArea : null;
    for (const nomeCli of subdirs(areaDir)) {
      const cliDir = path.join(areaDir, nomeCli);
      if (existe(path.join(cliDir, 'caso.json'))) continue;
      for (const nomeCaso of subdirs(cliDir)) {
        const dir = path.join(cliDir, nomeCaso);
        if (catalogados.has(dir) || ign.has(dir) || existe(path.join(dir, 'caso.json'))) continue;
        out.push({ caminho: dir, nivel: 'caso', area, clienteDir: cliDir, nomeCliente: nomeCli, nome: nomeCaso });
      }
    }
  }
  return out;
}

/** "Também em: Cível (1) · Família (2)" — as outras áreas do cliente. */
function tambemEm(indice, clienteId, areaAtual) {
  const cli = indice.clientes.find((c) => c.id === clienteId);
  if (!cli) return [];
  return cli.areas.filter((a) => a.area !== areaAtual).map((a) => {
    const info = areaPorId(a.area);
    return { area: a.area, nome: info ? info.nome : a.area, casos: indice.casos.filter((c) => c.clienteId === clienteId && c.area === a.area).length };
  });
}

function textoTambemEm(lista) {
  return lista.length ? `Também em: ${lista.map((x) => `${x.nome} (${x.casos})`).join(' · ')}` : '';
}

/** Árvore área → cliente → caso para a barra lateral. */
function arvore(indice) {
  return indice.areas.filter((a) => a.casos || a.clientes).map((a) => ({
    id: a.id, nome: a.nome,
    clientes: indice.clientes.filter((c) => c.areas.some((x) => x.area === a.id)).map((c) => ({
      id: c.id, nome: c.nomeExibicao, tipo: c.tipo,
      casos: indice.casos.filter((k) => k.clienteId === c.id && k.area === a.id).map((k) => ({ id: k.id, titulo: k.titulo, fase: k.fase, numeroCnj: k.numeroCnj })),
    })),
  }));
}

module.exports = { varrer, tambemEm, textoTambemEm, arvore, naoCatalogadas };
