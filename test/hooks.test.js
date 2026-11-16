'use strict';
// Executa os hooks como processos de verdade (o CLI faz o mesmo): evento em stdin, decisão em stdout.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { spawnSync, spawn } = require('node:child_process');
const { tmpDir } = require('./helpers');
const { writeJsonAtomic } = require('../src/store');

const HOOKS = path.join(__dirname, '..', 'bin', 'hooks');

function cenario(t) {
  const base = tmpDir(t);
  const raiz = path.join(base, 'Escritório Ação');
  const a = path.join(raiz, 'trabalhista', 'fulano-pf', 'caso-a');
  const b = path.join(raiz, 'trabalhista', 'beltrano-pf', 'caso-b');
  const c = path.join(raiz, 'civel', 'ciclano-pj', 'caso-c');
  for (const d of [a, b, c]) for (const s of ['documentos', 'pecas', 'honorarios']) fs.mkdirSync(path.join(d, s), { recursive: true });
  for (const d of [a, b]) fs.writeFileSync(path.join(d, 'documentos', 'x.txt'), 'x');
  fs.mkdirSync(path.join(raiz, '_cadastro', 'clientes', 'fulano-pf'), { recursive: true });
  fs.mkdirSync(path.join(raiz, 'ESTILO'), { recursive: true });
  const dados = path.join(base, 'dados');
  fs.mkdirSync(dados);
  const indice = path.join(dados, 'indice.json');
  const incluidos = path.join(dados, 'incluidos.json');
  writeJsonAtomic(indice, { casos: [
    { id: 'a', caminho: a, titulo: 'Caso A' }, { id: 'b', caminho: b, titulo: 'Caso B' }, { id: 'c', caminho: c, titulo: 'Caso C' },
  ] });
  const env = {
    ...process.env, WRAPADV_RAIZ: raiz, WRAPADV_CASO: a, WRAPADV_FICHA: path.join(raiz, '_cadastro', 'clientes', 'fulano-pf'),
    WRAPADV_ESTILO: path.join(raiz, 'ESTILO'), WRAPADV_INDICE: indice, WRAPADV_INCLUIDOS: incluidos, WRAPADV_HOME: dados,
  };
  const rodar = (script, tool, input) => {
    const r = spawnSync(process.execPath, [path.join(HOOKS, script)], { input: JSON.stringify({ hook_event_name: 'PreToolUse', tool_name: tool, tool_input: input, cwd: a }), env, encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout ? JSON.parse(r.stdout).hookSpecificOutput : null;
  };
  return { raiz, a, b, c, incluidos, rodar, env };
}

test('aceite 7: guarda-caso — outro caso → ask; incluído → allow só leitura; escrita no incluído → ask; honorários → ask', (t) => {
  const s = cenario(t);
  const doc = (d) => path.join(d, 'documentos', 'x.txt');
  assert.equal(s.rodar('guarda-caso.js', 'Read', { file_path: doc(s.a) }), null); // próprio caso: sem decisão
  assert.equal(s.rodar('guarda-caso.js', 'Read', { file_path: path.join(s.raiz, 'ESTILO', 'perfil-de-escrita.md') }), null);
  const ask = s.rodar('guarda-caso.js', 'Read', { file_path: doc(s.b) });
  assert.equal(ask.permissionDecision, 'ask');
  assert.match(ask.permissionDecisionReason, /outro caso: Caso B/);
  assert.equal(s.rodar('guarda-caso.js', 'Grep', { path: s.b, pattern: 'x' }).permissionDecision, 'ask');
  assert.equal(s.rodar('guarda-caso.js', 'Glob', { pattern: `${s.b.replace(/\\/g, '/')}/**/*.txt` }).permissionDecision, 'ask');

  // inclusão feita no meio da conversa vale na hora (lido a cada chamada)
  writeJsonAtomic(s.incluidos, { casos: [{ casoId: 'b', caminho: s.b, origem: 'botao', em: 'x' }] });
  assert.equal(s.rodar('guarda-caso.js', 'Read', { file_path: doc(s.b) }).permissionDecision, 'allow');
  assert.equal(s.rodar('guarda-caso.js', 'Grep', { path: s.b, pattern: 'x' }).permissionDecision, 'allow');
  assert.equal(s.rodar('guarda-caso.js', 'Write', { file_path: path.join(s.b, 'pecas', 'n.md') }).permissionDecision, 'ask');
  assert.equal(s.rodar('guarda-caso.js', 'Edit', { file_path: path.join(s.b, 'pecas', 'n.md') }).permissionDecision, 'ask');
  assert.equal(s.rodar('guarda-caso.js', 'Write', { file_path: doc(s.b) }).permissionDecision, 'deny');
  assert.equal(s.rodar('guarda-caso.js', 'Read', { file_path: doc(s.c) }).permissionDecision, 'ask'); // outro não incluído
  assert.equal(s.rodar('guarda-caso.js', 'Read', { file_path: path.join(s.b, 'honorarios', 'contrato.txt') }).permissionDecision, 'ask');
  assert.equal(s.rodar('guarda-caso.js', 'Read', { file_path: path.join(s.a, 'honorarios', 'contrato.txt') }).permissionDecision, 'ask');

  // originais, caso.json e segredos: deny
  for (const p of [doc(s.a), path.join(s.a, 'caso.json'), path.join(s.raiz, 'CLAUDE.md'), path.join(s.a, 'provas', 'p.pdf')]) {
    assert.equal(s.rodar('guarda-caso.js', 'Write', { file_path: p }).permissionDecision, 'deny', p);
  }
  assert.equal(s.rodar('guarda-caso.js', 'Read', { file_path: path.join(s.env.WRAPADV_HOME, 'incluidos.json') }).permissionDecision, 'deny');
  // escrita em pecas/ do próprio caso: sem decisão (quem decide é o modo/regra)
  assert.equal(s.rodar('guarda-caso.js', 'Write', { file_path: path.join(s.a, 'pecas', 'm.md') }), null);
  // fora da raiz: sem decisão
  assert.equal(s.rodar('guarda-caso.js', 'Read', { file_path: path.join(path.dirname(s.raiz), 'fora.txt') }), null);
});

test('guarda-caso: symlink para outro caso não escapa (realpath)', (t) => {
  const s = cenario(t);
  const link = path.join(s.a, 'atalho');
  try { fs.symlinkSync(path.join(s.b, 'documentos'), link, 'junction'); } catch { t.skip('sem permissão para criar link simbólico'); return; }
  assert.equal(s.rodar('guarda-caso.js', 'Read', { file_path: path.join(link, 'x.txt') }).permissionDecision, 'ask');
});

test('guarda-caso: entrada inválida falha seguro (ask)', (t) => {
  const s = cenario(t);
  const r = spawnSync(process.execPath, [path.join(HOOKS, 'guarda-caso.js')], { input: 'isso não é json', env: s.env, encoding: 'utf8' });
  assert.equal(r.status, 0);
  assert.equal(JSON.parse(r.stdout).hookSpecificOutput.permissionDecision, 'ask');
});

test('guarda-mcp: todo mcp__* → ask; mcp__wrapadv__* → deny', (t) => {
  const s = cenario(t);
  assert.equal(s.rodar('guarda-mcp.js', 'mcp__claude_ai_Gmail__send_message', {}).permissionDecision, 'ask');
  assert.match(s.rodar('guarda-mcp.js', 'mcp__claude_ai_Gmail__search_threads', {}).permissionDecisionReason, /saia|sair do seu computador/);
  assert.equal(s.rodar('guarda-mcp.js', 'mcp__wrapadv__aprovar', {}).permissionDecision, 'deny');
});

test('sinal-carga: POST /api/interno/sessao-carregada com o token da execução; sempre sai com 0', async (t) => {
  const recebido = [];
  const server = http.createServer((req, res) => {
    let b = '';
    req.on('data', (c) => { b += c; });
    req.on('end', () => { recebido.push({ url: req.url, token: req.headers['x-wrapadv-run-token'], body: JSON.parse(b) }); res.end('{}'); });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => server.close());
  const env = { ...process.env, WRAPADV_URL: `http://127.0.0.1:${server.address().port}`, WRAPADV_TOKEN: 'tok', WRAPADV_RUN_ID: 'run-1' };
  const code = await new Promise((resolve) => {
    const p = spawn(process.execPath, [path.join(HOOKS, 'sinal-carga.js')], { env, stdio: ['pipe', 'ignore', 'ignore'] });
    p.stdin.end('{"hook_event_name":"SessionStart"}');
    p.on('close', resolve);
  });
  assert.equal(code, 0);
  assert.deepEqual(recebido, [{ url: '/api/interno/sessao-carregada', token: 'tok', body: { runId: 'run-1' } }]);
  // servidor fora do ar: ainda sai com 0
  const sem = spawnSync(process.execPath, [path.join(HOOKS, 'sinal-carga.js')], { env: { ...env, WRAPADV_URL: 'http://127.0.0.1:1' }, input: '{}', encoding: 'utf8' });
  assert.equal(sem.status, 0);
});
