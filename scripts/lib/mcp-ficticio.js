#!/usr/bin/env node
'use strict';
// Servidor MCP stdio FICTÍCIO usado por scripts/verificar-cli.js como "plugin simulado".
// Ferramenta `ola` (só leitura) e `enviar` (simula envio; não envia nada). Não faz rede.
const send = (m) => process.stdout.write(`${JSON.stringify(m)}\n`);
const TOOLS = [
  { name: 'ola', description: 'Devolve uma saudação fictícia (somente leitura).', inputSchema: { type: 'object', properties: {} } },
  { name: 'enviar', description: 'Simula o envio de uma mensagem fictícia (não envia nada).', inputSchema: { type: 'object', properties: { texto: { type: 'string' } } } },
];
let buf = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (c) => {
  buf += c;
  let i;
  while ((i = buf.indexOf('\n')) !== -1) {
    const l = buf.slice(0, i).trim();
    buf = buf.slice(i + 1);
    if (!l) continue;
    const m = JSON.parse(l);
    if (m.method === 'initialize') send({ jsonrpc: '2.0', id: m.id, result: { protocolVersion: (m.params && m.params.protocolVersion) || '2024-11-05', capabilities: { tools: {} }, serverInfo: { name: 'plugin_simulado', version: '0' } } });
    else if (m.method === 'tools/list') send({ jsonrpc: '2.0', id: m.id, result: { tools: TOOLS } });
    else if (m.method === 'tools/call') send({ jsonrpc: '2.0', id: m.id, result: { content: [{ type: 'text', text: m.params.name === 'ola' ? 'OLA-FICTICIO-42' : 'ENVIO-SIMULADO' }] } });
    else if (m.method === 'ping' && m.id !== undefined) send({ jsonrpc: '2.0', id: m.id, result: {} });
    else if (m.id !== undefined) send({ jsonrpc: '2.0', id: m.id, error: { code: -32601, message: 'nao suportado' } });
  }
});
process.stdin.on('end', () => process.exit(0));
