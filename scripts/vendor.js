#!/usr/bin/env node
'use strict';
// Origem: guifleischfresser/claude-code-wrap@430b050 (scripts/vendor.js), MIT. Adaptado para o WrapAdv.
// Copia as bibliotecas e fontes do frontend de node_modules para public/vendor.
// Os arquivos copiados também são versionados: o app funciona offline e sem CDN
// mesmo que este script não rode (ex.: npm install --ignore-scripts).
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const nm = path.join(root, 'node_modules');
const out = path.join(root, 'public', 'vendor');
const fonte = (pacote, arq, destino) => [['@fontsource', pacote, 'files', arq], path.join('fonts', destino)];

const files = [
  [['marked', 'lib', 'marked.umd.js'], 'marked.umd.js'],
  [['dompurify', 'dist', 'purify.min.js'], 'purify.min.js'],
  fonte('instrument-sans', 'instrument-sans-latin-400-normal.woff2', 'instrument-sans-400.woff2'),
  fonte('instrument-sans', 'instrument-sans-latin-600-normal.woff2', 'instrument-sans-600.woff2'),
  fonte('newsreader', 'newsreader-latin-400-normal.woff2', 'newsreader-400.woff2'),
  fonte('newsreader', 'newsreader-latin-400-italic.woff2', 'newsreader-400-italic.woff2'),
  fonte('newsreader', 'newsreader-latin-600-normal.woff2', 'newsreader-600.woff2'),
  fonte('jetbrains-mono', 'jetbrains-mono-latin-400-normal.woff2', 'jetbrains-mono-400.woff2'),
  fonte('jetbrains-mono', 'jetbrains-mono-latin-500-normal.woff2', 'jetbrains-mono-500.woff2'),
];

let copied = 0;
for (const [srcParts, dest] of files) {
  const src = path.join(nm, ...srcParts);
  const target = path.join(out, dest);
  if (!fs.existsSync(src)) continue; // sem node_modules completo: mantém o que já está versionado
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.copyFileSync(src, target);
  copied++;
}
if (process.argv.includes('--verbose')) console.log(`vendor: ${copied}/${files.length} arquivos copiados`);
