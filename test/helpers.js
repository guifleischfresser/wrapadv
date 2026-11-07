'use strict';
// Utilitários de teste: diretórios temporários (limpos ao final) e hash de árvore.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { calcularDigito } = require('../src/escritorio/cnj');

function tmpDir(t, prefixo = 'wrapadv ação ') {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), prefixo));
  t.after(() => { try { fs.rmSync(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); } catch { /* best-effort */ } });
  return d;
}

/** CNJ válido inventado: sequencial de 7 dígitos, ano e tribunal fixos. */
function cnjValido(seq = '0001234', j = '5', tr = '12', origem = '0001', ano = '2024') {
  return `${seq}-${calcularDigito({ sequencial: seq, ano, j, tr, origem })}.${ano}.${j}.${tr}.${origem}`;
}

/** Mapa caminho relativo → hash (arquivos) ou 'dir' (pastas), ordenado. */
function hashArvore(raiz) {
  const mapa = {};
  const visitar = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      const rel = path.relative(raiz, p).split(path.sep).join('/');
      if (e.isDirectory()) { mapa[rel] = 'dir'; visitar(p); } else mapa[rel] = crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
    }
  };
  visitar(raiz);
  return mapa;
}

module.exports = { tmpDir, cnjValido, hashArvore };
