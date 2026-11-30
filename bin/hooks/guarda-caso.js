#!/usr/bin/env node
'use strict';
// Hook PreToolUse (v2, plano §5.3): outro caso → cartão (ask); caso incluído → allow só para
// leitura; escrita em outro caso e honorários → ask; originais, segredos e a pasta de dados
// do app → deny; acervo → allow na leitura, deny na escrita e em comando que o cite. Lê indice.json e incluidos.json a CADA chamada, então uma inclusão feita no
// meio da conversa vale na hora. A política é a mesma do gerador de settings e do servidor.
const fs = require('node:fs');
const { contextoDeEnv, classificar, decisaoParaHook } = require('../../src/permissoes/politica');

function responder(decisao) {
  process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', ...decisao } }));
}

let entrada = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (c) => { entrada += c; });
process.stdin.on('end', () => {
  try {
    const ev = JSON.parse(entrada);
    const ctx = contextoDeEnv(process.env, fs);
    const cls = classificar(ctx, ev.tool_name, ev.tool_input, { cwd: ev.cwd || ctx.casoDir });
    // Comandos fora do demo (guarda do acervo): o hook só nega; o resto segue para o cartão de sempre.
    const soNegar = !ctx.demo && (ev.tool_name === 'Bash' || ev.tool_name === 'PowerShell');
    const d = soNegar && cls.acao !== 'negar' ? null : decisaoParaHook(cls);
    if (d) responder(d);
  } catch (err) {
    // Falha segura: na dúvida, pergunta.
    responder({ permissionDecision: 'ask', permissionDecisionReason: `WrapAdv: não foi possível avaliar o pedido (${err.message})` });
  }
  process.exit(0);
});
