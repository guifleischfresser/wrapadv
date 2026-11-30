#!/usr/bin/env node
'use strict';
// Gera artifact/wrapadv-app.html colando artifact/desktop-bridge.js no template.
// Uso: node scripts/build-artifact.js
const fs = require('node:fs');
const path = require('node:path');

const dir = path.join(__dirname, '..', 'artifact');
const INICIO = '/* BEGIN desktop-bridge.js */';
const FIM = '/* END desktop-bridge.js */';

function gerarHtml() {
  const tpl = fs.readFileSync(path.join(dir, 'template.html'), 'utf8');
  const ponte = fs.readFileSync(path.join(dir, 'desktop-bridge.js'), 'utf8').replace(/\r\n/g, '\n');
  if (ponte.includes('</script')) throw new Error('desktop-bridge.js não pode conter </script');
  const i = tpl.indexOf(INICIO);
  const f = tpl.indexOf(FIM);
  if (i < 0 || f < i) throw new Error('Marcadores ausentes no template.');
  return tpl.slice(0, i + INICIO.length) + '\n' + ponte + tpl.slice(f);
}

if (require.main === module) {
  fs.writeFileSync(path.join(dir, 'wrapadv-app.html'), gerarHtml());
  console.log('artifact/wrapadv-app.html gerado.');
}

module.exports = { gerarHtml, INICIO, FIM };
