#!/usr/bin/env node
'use strict';
// Atalho do WrapAdv: node bin/atalho.js [--criar|--recriar|--remover|--status] [--dry-run] [--silencioso]
const { executar, formatar } = require('../src/atalho');

const AJUDA = `Uso: node bin/atalho.js [--criar | --recriar | --remover | --status] [--dry-run]

  --criar      cria o atalho se ainda não existir (padrão)
  --recriar    refaz o atalho, mesmo que já exista
  --remover    apaga só os atalhos criados pelo WrapAdv
  --status     mostra o que existe
  --dry-run    mostra o que seria feito, sem alterar nada
  --silencioso usado pelos lançadores: só cria na primeira vez e não escreve nada`;

const MAPA = { '--criar': 'criar', '--recriar': 'recriar', '--remover': 'remover', '--status': 'status' };

function main(argv) {
  let acao = null;
  let dryRun = false;
  let silencioso = false;
  for (const a of argv) {
    if (MAPA[a]) acao = MAPA[a];
    else if (a === '--dry-run') dryRun = true;
    else if (a === '--silencioso') silencioso = true;
    else if (a === '--ajuda' || a === '-h' || a === '--help') { console.log(AJUDA); return 0; }
    else { console.error(`Opção desconhecida: ${a}\n\n${AJUDA}`); return 2; }
  }
  try {
    const r = executar(acao || 'criar', { dryRun, silencioso });
    if (!silencioso) for (const l of formatar(r, { dryRun })) console.log(l);
    return 0;
  } catch (err) {
    if (!silencioso) console.error(`Não consegui: ${err.message}`);
    return 1;
  }
}

process.exitCode = main(process.argv.slice(2));
