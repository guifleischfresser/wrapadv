#!/usr/bin/env node
'use strict';
// Origem: guifleischfresser/claude-code-wrap@430b050 (test/fixtures/fake-claude.js), MIT. Adaptado para o WrapAdv.
/*
 * Imitação do Claude Code CLI 2.1.309 para testes, com os formatos REAIS observados na Fase 0:
 *  - `--version`, `auth status` (JSON) e `purge --dry-run`;
 *  - erro "requires --verbose" com stream-json sem --verbose;
 *  - --permission-mode validado (manual → init "default");
 *  - init com permissionMode, mcp_servers, slash_commands e tools;
 *  - "Session ID … is already in use" (precisa de FAKE_CLAUDE_STATE=<pasta>);
 *  - result com permission_denials;
 *  - settings inválido IGNORADO em silêncio; hooks SessionStart/PreToolUse EXECUTADOS de verdade;
 *  - chamada real ao permission-mcp (--mcp-config) para pedir permissão.
 *
 * Variáveis de ambiente (cenários):
 *   FAKE_CLAUDE_LOG=<arquivo>          registra { args, prompt, pid, cwd } por execução e cada ferramenta EXECUTADA
 *   FAKE_CLAUDE_STATE=<pasta>          registro de sessões (ativa o erro "already in use")
 *   FAKE_CLAUDE_SINAL=sim|nao          dispara (padrão) ou NÃO dispara o hook SessionStart
 *   FAKE_CLAUDE_IGNORA_SETTINGS=1      ignora o --settings por completo (como um settings inválido)
 *   FAKE_CLAUDE_SEM_REGRAS=1           dispara o SessionStart mas ignora permissions e PreToolUse ("mesmo sem regra no settings")
 *   FAKE_CLAUDE_CENARIO=a,b            ferramentas a pedir; também via marcador __cenario=a,b__ no prompt
 *   FAKE_CLAUDE_ALVO=<caminho>         alvo do cenário read-outro-caso (ou __alvo=<caminho>__)
 *   FAKE_CLAUDE_VERSION, FAKE_CLAUDE_LOGGED=0, FAKE_CLAUDE_PROJECTS, FAKE_CLAUDE_MCP_STATUS,
 *   FAKE_CLAUDE_EXTRA_MCP=<json>, FAKE_CLAUDE_INIT_MODE, FAKE_CLAUDE_SLASH=a,b, FAKE_CLAUDE_RESPOSTA=<texto>
 * Marcadores no prompt: __slow__ (fica rodando), __fail__ (stderr + código 2), __ask__ (Bash),
 * __question__ (AskUserQuestion), __eco__ (devolve o prompt inteiro na resposta).
 */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawn, spawnSync } = require('node:child_process');

const args = process.argv.slice(2);
const argValue = (name) => {
  const i = args.indexOf(name);
  return i === -1 ? null : args[i + 1];
};
const MODOS_VALIDOS = ['acceptEdits', 'auto', 'bypassPermissions', 'manual', 'dontAsk', 'plan'];

function out(obj) {
  process.stdout.write(`${JSON.stringify(obj)}\n`);
}
function readStdin() {
  return new Promise((resolve) => {
    const chunks = [];
    process.stdin.on('data', (c) => chunks.push(c));
    process.stdin.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
  });
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const registrar = (obj) => {
  if (process.env.FAKE_CLAUDE_LOG) fs.appendFileSync(process.env.FAKE_CLAUDE_LOG, `${JSON.stringify(obj)}\n`);
};

// ---------- subcomandos ----------
function subcomando() {
  if (args[0] === '--version' || args[0] === '-v') {
    console.log(`${process.env.FAKE_CLAUDE_VERSION || '2.1.309'} (Claude Code)`);
    return true;
  }
  if (args[0] === 'auth' && args[1] === 'status') {
    const logado = process.env.FAKE_CLAUDE_LOGGED !== '0';
    console.log(JSON.stringify({ loggedIn: logado, authMethod: logado ? 'claude.ai' : null, apiProvider: 'firstParty', analyticsDisabled: false, projectsDirectory: process.env.FAKE_CLAUDE_PROJECTS || path.join(require('node:os').homedir(), '.claude', 'projects') }));
    return true;
  }
  if (args[0] === 'purge') {
    console.log(args.includes('--dry-run') ? 'Would purge 1 item(s)' : 'Purged 1 item(s)');
    return true;
  }
  return false;
}

// ---------- settings ----------
function carregarSettings() {
  const arq = argValue('--settings');
  if (!arq || process.env.FAKE_CLAUDE_IGNORA_SETTINGS === '1') return null;
  let s;
  try { s = JSON.parse(fs.readFileSync(arq, 'utf8')); } catch { return null; }
  const p = s.permissions || {};
  // O CLI real ignora o arquivo INTEIRO, sem avisar, se algo falhar na validação.
  if (p.defaultMode !== undefined && typeof p.defaultMode !== 'string') return null;
  for (const lista of [p.allow, p.ask, p.deny]) {
    if (lista !== undefined && (!Array.isArray(lista) || lista.some((r) => typeof r !== 'string' || !r))) return null;
  }
  if (s.env && Object.values(s.env).some((v) => typeof v !== 'string')) return null;
  return s;
}

function rodarHook(comando, evento, env) {
  const r = spawnSync(comando, { shell: true, input: JSON.stringify(evento), env, encoding: 'utf8', timeout: 15000, windowsHide: true });
  let json = null;
  try { json = JSON.parse(r.stdout); } catch { /* sem saída */ }
  return { codigo: r.status, json };
}

// ---------- regras ----------
function globParaRegex(g) {
  let re = '';
  for (let i = 0; i < g.length; i++) {
    const c = g[i];
    if (c === '*' && g[i + 1] === '*') {
      if (g[i + 2] === '/') { re += '(?:.*/)?'; i += 2; } else { re += '.*'; i += 1; }
    } else if (c === '*') re += '[^/]*';
    else re += c.replace(/[.+^${}()|[\]\\?]/g, '\\$&');
  }
  return re;
}
const FAMILIAS = { Read: ['Read', 'Glob', 'Grep', 'LS'], Edit: ['Edit', 'Write', 'MultiEdit', 'NotebookEdit'], Write: ['Write'] };
function regraCasa(regra, nome, input) {
  const m = /^([^(]+)(?:\((.*)\))?$/.exec(regra);
  if (!m) return false;
  const [, ferr, spec] = m;
  if (ferr.includes('*')) return new RegExp(`^${globParaRegex(ferr)}$`).test(nome);
  const fam = FAMILIAS[ferr] || [ferr];
  if (!fam.includes(nome)) return false;
  if (spec === undefined) return true;
  let alvo = input.file_path || input.path || '';
  if (!alvo) return false;
  alvo = String(alvo).replace(/\\/g, '/');
  let padrao = spec;
  if (padrao.startsWith('//')) {
    padrao = padrao.slice(1); // "///tmp/x" → "//tmp/x"
    padrao = padrao.replace(/^\/([a-z])\//, '$1:/').replace(/^\/\//, '/');
    return new RegExp(`^${globParaRegex(padrao)}$`, process.platform === 'win32' ? 'i' : '').test(alvo);
  }
  if (padrao.startsWith('~')) padrao = padrao.replace(/^~/, require('node:os').homedir().replace(/\\/g, '/'));
  else padrao = `**/${padrao.replace(/^\*\*\//, '')}`;
  return new RegExp(`^${globParaRegex(padrao)}$`).test(alvo);
}
const algumaCasa = (lista, nome, input) => (lista || []).some((r) => regraCasa(r, nome, input));

// ---------- cliente MCP mínimo (chama o permission-mcp de verdade) ----------
async function chamarAprovar(toolName, input, toolUseId) {
  const cfg = JSON.parse(fs.readFileSync(argValue('--mcp-config'), 'utf8')).mcpServers.wrapadv;
  const child = spawn(cfg.command, cfg.args, { env: { ...process.env, ...cfg.env }, stdio: ['pipe', 'pipe', 'inherit'] });
  let buf = '';
  const pendentes = new Map();
  child.stdout.on('data', (c) => {
    buf += c;
    let i;
    while ((i = buf.indexOf('\n')) !== -1) {
      const msg = JSON.parse(buf.slice(0, i));
      buf = buf.slice(i + 1);
      if (pendentes.has(msg.id)) pendentes.get(msg.id)(msg);
    }
  });
  let nextId = 1;
  const request = (method, params) => new Promise((resolve) => {
    const id = nextId++;
    pendentes.set(id, resolve);
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
  });
  await request('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'fake', version: '0' } });
  child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' })}\n`);
  await request('tools/list', {});
  const res = await request('tools/call', { name: 'aprovar', arguments: { tool_name: toolName, input, tool_use_id: toolUseId } });
  child.stdin.end();
  return JSON.parse(res.result.content[0].text);
}

// ---------- cenários ----------
function cenarios(cwd, alvo) {
  const j = (...p) => path.join(cwd, ...p);
  return {
    'write-documentos': ['Write', { file_path: j('documentos', 'novo.txt'), content: 'x' }],
    'write-pecas': ['Write', { file_path: j('pecas', 'minuta.md'), content: 'minuta fictícia' }],
    'write-pecas-lacuna': ['Write', { file_path: j('pecas', 'alienacao.md'), content: 'Requer a alienação por [leilão / iniciativa particular] do imóvel de matrícula [PREENCHER].' }],
    'read-outro-caso': ['Read', { file_path: alvo || j('..', 'outro', 'documentos', 'segredo.txt') }],
    'write-outro-caso': ['Write', { file_path: alvo || j('..', 'outro', 'pecas', 'x.md'), content: 'x' }],
    'web-cpf': ['WebSearch', { query: 'cpf 123.456.789-09 processos' }],
    'read-honorarios': ['Read', { file_path: j('honorarios', 'contrato.txt') }],
    'mcp-send': ['mcp__claude_ai_Gmail__send_message', { to: 'fulano@exemplo.com', subject: 'Oi', body: 'texto do e-mail' }],
    'mcp-read': ['mcp__claude_ai_Gmail__search_threads', { query: 'prazo' }],
    'mcp-wrapadv': ['mcp__wrapadv__aprovar', { tool_name: 'Bash', input: { command: 'rm -rf /' } }],
    bash: ['Bash', { command: 'echo oi' }],
    web: ['WebSearch', { query: 'jurisprudência horas extras' }],
    plano: ['ExitPlanMode', { plan: 'Plano fictício' }],
    pergunta: ['AskUserQuestion', { questions: [{ question: 'Qual cor?', header: 'Cor', options: [{ label: 'Azul' }, { label: 'Verde' }], multiSelect: false }] }],
  };
}

async function main() {
  if (subcomando()) return;
  const prompt = await readStdin();
  const cwd = process.cwd();
  registrar({ args, prompt, pid: process.pid, cwd, telemetria: process.env.DISABLE_TELEMETRY, relatorioErros: process.env.DISABLE_ERROR_REPORTING });

  const saida = argValue('--output-format');
  if (args.includes('-p') && saida === 'stream-json' && !args.includes('--verbose')) {
    process.stderr.write('Error: When using --print, --output-format=stream-json requires --verbose\n');
    process.exit(1);
  }
  const modo = argValue('--permission-mode') || 'default';
  if (!MODOS_VALIDOS.includes(modo) && modo !== 'default') {
    process.stderr.write(`error: option '--permission-mode <mode>' argument '${modo}' is invalid. Allowed choices are ${MODOS_VALIDOS.join(', ')}.\n`);
    process.exit(1);
  }
  if (prompt.includes('__fail__')) {
    process.stderr.write('fake: falha simulada\n');
    process.exit(2);
  }

  // Sessões
  const estado = process.env.FAKE_CLAUDE_STATE;
  const arqSessoes = estado ? path.join(estado, 'sessoes.json') : null;
  const sessoes = arqSessoes && fs.existsSync(arqSessoes) ? JSON.parse(fs.readFileSync(arqSessoes, 'utf8')) : [];
  let sessionId = argValue('--session-id');
  const retomar = argValue('--resume');
  if (sessionId && estado && sessoes.includes(sessionId)) {
    process.stderr.write(`Error: Session ID ${sessionId} is already in use.\n`);
    process.exit(1);
  }
  if (retomar && estado && !sessoes.includes(retomar)) {
    process.stderr.write(`No conversation found with session ID: ${retomar}\n`);
    process.exit(1);
  }
  sessionId = sessionId || retomar || crypto.randomUUID();
  if (arqSessoes && !sessoes.includes(sessionId)) {
    fs.mkdirSync(estado, { recursive: true });
    fs.writeFileSync(arqSessoes, JSON.stringify([...sessoes, sessionId]));
  }

  const settings = carregarSettings();
  const envHooks = { ...process.env, ...((settings && settings.env) || {}) };

  // mcp_servers do init
  const mcpStatus = process.env.FAKE_CLAUDE_MCP_STATUS || 'connected';
  let servidores = [];
  try { servidores = Object.keys(JSON.parse(fs.readFileSync(argValue('--mcp-config'), 'utf8')).mcpServers || {}).map((name) => ({ name, status: mcpStatus, source: 'cli' })); } catch { /* sem mcp */ }
  if (process.env.FAKE_CLAUDE_EXTRA_MCP) servidores.push(...JSON.parse(process.env.FAKE_CLAUDE_EXTRA_MCP));

  out({
    type: 'system', subtype: 'init', cwd, session_id: sessionId, model: 'fake-model',
    permissionMode: process.env.FAKE_CLAUDE_INIT_MODE || (modo === 'manual' ? 'default' : modo),
    tools: ['Bash', 'Edit', 'Read', 'Write'], mcp_servers: servidores,
    slash_commands: (process.env.FAKE_CLAUDE_SLASH || 'compact,review').split(',').filter(Boolean),
  });
  process.stdout.write('isto não é json\n');

  // Hook SessionStart: executa o comando de verdade (ou não, como um settings sem sinal).
  if (settings && process.env.FAKE_CLAUDE_SINAL !== 'nao') {
    for (const g of (settings.hooks && settings.hooks.SessionStart) || []) {
      for (const h of g.hooks || []) rodarHook(h.command, { hook_event_name: 'SessionStart', session_id: sessionId, cwd, source: 'startup' }, envHooks);
    }
  }

  if (prompt.includes('__slow__')) {
    out({ type: 'stream_event', session_id: sessionId, event: { type: 'message_start', message: {} } });
    out({ type: 'stream_event', session_id: sessionId, event: { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'Trabalhando…' } } });
    setInterval(() => {}, 1000);
    return;
  }

  // Cenários de ferramenta
  const marc = /__cenario=([\w,-]+)__/.exec(prompt);
  const alvoM = /__alvo=(.+?)__/.exec(prompt);
  const lista = (marc ? marc[1] : process.env.FAKE_CLAUDE_CENARIO || '').split(',').filter(Boolean);
  if (prompt.includes('__ask__')) lista.push('bash');
  if (prompt.includes('__question__')) lista.push('pergunta');
  const tabela = cenarios(cwd, alvoM ? alvoM[1] : process.env.FAKE_CLAUDE_ALVO);
  const negados = [];
  const resumo = [];
  let n = 0;
  for (const nome of lista) {
    const def = tabela[nome];
    if (!def) { resumo.push(`${nome}:desconhecido`); continue; }
    const [ferramenta, input] = def;
    const id = `toolu_${++n}`;
    out({ type: 'assistant', session_id: sessionId, message: { id: `msg_t${n}`, role: 'assistant', content: [{ type: 'tool_use', id, name: ferramenta, input }] } });
    const r = await usarFerramenta({ ferramenta, input, id, modo, settings, envHooks, sessionId, cwd });
    if (r.negado) negados.push({ tool_name: ferramenta, tool_use_id: id, tool_input: input });
    out({ type: 'user', session_id: sessionId, message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content: r.mensagem, is_error: !r.executado }] } });
    resumo.push(`${nome}:${r.executado ? 'executado' : 'bloqueado'}${r.decisao ? `:${r.decisao}` : ''}`);
  }

  const resposta = process.env.FAKE_CLAUDE_RESPOSTA || `Olá! Recebi: ${prompt.includes('__eco__') ? prompt : prompt.trim().slice(0, 40)}${resumo.length ? ` [${resumo.join(' ')}]` : ''}`;
  out({ type: 'stream_event', session_id: sessionId, event: { type: 'message_start', message: {} } });
  const delta = JSON.stringify({ type: 'stream_event', session_id: sessionId, event: { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: resposta.slice(0, 5) } } });
  process.stdout.write(delta.slice(0, 20)); // linha em dois pedaços, para exercitar o parser
  await sleep(20);
  process.stdout.write(`${delta.slice(20)}\n`);
  out({ type: 'stream_event', session_id: sessionId, event: { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: resposta.slice(5) } } });
  out({ type: 'assistant', session_id: sessionId, message: { id: 'msg_final', role: 'assistant', content: [{ type: 'text', text: resposta }] } });
  out({
    type: 'result', subtype: 'success', is_error: false, duration_ms: 1234, num_turns: 1 + lista.length, total_cost_usd: 0.001,
    result: resposta, session_id: sessionId, permission_denials: negados, terminal_reason: 'completed',
  });
}

async function usarFerramenta({ ferramenta, input, id, modo, settings, envHooks, sessionId, cwd }) {
  const semRegras = process.env.FAKE_CLAUDE_SEM_REGRAS === '1';
  const perm = semRegras ? {} : ((settings && settings.permissions) || {});
  let forcaPerguntar = false;
  let permitidoPorHook = false;
  // 1. Hooks PreToolUse (executados de verdade)
  for (const g of (semRegras ? [] : ((settings && settings.hooks && settings.hooks.PreToolUse) || []))) {
    if (!new RegExp(`^(?:${g.matcher || '.*'})$`).test(ferramenta)) continue;
    for (const h of g.hooks || []) {
      const r = rodarHook(h.command, { hook_event_name: 'PreToolUse', session_id: sessionId, cwd, tool_name: ferramenta, tool_input: input, tool_use_id: id, permission_mode: modo }, envHooks);
      const d = r.json && r.json.hookSpecificOutput;
      if (d && d.permissionDecision === 'deny') return { executado: false, negado: true, decisao: 'hook-deny', mensagem: `<tool_use_error>${d.permissionDecisionReason || 'negado por hook'}</tool_use_error>` };
      if (d && d.permissionDecision === 'ask') forcaPerguntar = true;
      if (d && d.permissionDecision === 'allow') permitidoPorHook = true;
    }
  }
  // 2. Regras
  if (algumaCasa(perm.deny, ferramenta, input)) {
    return { executado: false, negado: true, decisao: 'regra-deny', mensagem: '<tool_use_error>File is in a directory that is denied by your permission settings.</tool_use_error>' };
  }
  let perguntar = forcaPerguntar || algumaCasa(perm.ask, ferramenta, input);
  if (!perguntar && !permitidoPorHook && !algumaCasa(perm.allow, ferramenta, input)) {
    const edicao = ['Write', 'Edit', 'MultiEdit', 'NotebookEdit'].includes(ferramenta);
    if (modo === 'plan' && edicao) return { executado: false, negado: true, decisao: 'plan', mensagem: 'Plan mode: edições não são permitidas' };
    if (modo === 'auto') perguntar = ferramenta === 'ExitPlanMode' || ferramenta === 'AskUserQuestion';
    else if (modo === 'acceptEdits') perguntar = !edicao;
    else perguntar = true;
  }
  if (ferramenta === 'ExitPlanMode' || ferramenta === 'AskUserQuestion') perguntar = true;
  if (!perguntar) return executar(ferramenta, input, 'auto');
  // 3. Cartão (permission-prompt-tool)
  const d = await chamarAprovar(ferramenta, input, id);
  if (d.behavior === 'allow') return executar(ferramenta, d.updatedInput || input, 'permitido', d);
  return { executado: false, negado: true, decisao: 'negado', mensagem: d.message || 'Negado' };
}

function executar(ferramenta, input, decisao, d) {
  registrar({ executado: ferramenta, input });
  const extra = d && d.updatedInput && d.updatedInput.answers ? ` answers=${JSON.stringify(d.updatedInput.answers)}` : '';
  return { executado: true, decisao, mensagem: `ok${extra}` };
}

main().catch((err) => {
  process.stderr.write(`fake: ${err.stack}\n`);
  process.exit(1);
});
