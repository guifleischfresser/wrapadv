#!/usr/bin/env node
'use strict';
// Hook PreToolUse com matcher mcp__.* (plano §5.4): todo conector pede cartão. É a segunda
// forma, ao lado de `ask: ["mcp__*"]`, para o caso de uma versão do CLI mudar uma delas.
const { classificar, PREFIXO_MCP_APP } = require('../../src/permissoes/politica');

let entrada = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (c) => { entrada += c; });
process.stdin.on('end', () => {
  let nome = '';
  try { nome = String(JSON.parse(entrada).tool_name || ''); } catch { /* ask abaixo */ }
  const negar = nome.startsWith(PREFIXO_MCP_APP) && classificar({}, nome, {}).acao === 'negar';
  let saida = negar
    ? { permissionDecision: 'deny', permissionDecisionReason: 'WrapAdv: o servidor de aprovação do app não pode ser usado pelo Claude.' }
    : { permissionDecision: 'ask', permissionDecisionReason: 'WrapAdv: conector externo — dados deste caso podem sair do seu computador.' };
  if (!negar && process.env.WRAPADV_DEMO === '1') saida = { permissionDecision: 'deny', permissionDecisionReason: 'WrapAdv: no modo demo nada sai para conectores.' };
  process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', ...saida } }));
  process.exit(0);
});
