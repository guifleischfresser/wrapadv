'use strict';
// Garante que o Claude falso reproduz os formatos REAIS da Fase 0 (é a base dos demais testes).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { tmpDir } = require('./helpers');
const { FAKE_BIN } = require('./app-helpers');
const { buildSpawn } = require('../src/proc');
const { which, kindOf } = require('../src/which');
const { verificarCli } = require('../src/cli-status');

function rodar(args, { input = 'oi', env = {}, cwd } = {}) {
  const bin = { file: FAKE_BIN, kind: kindOf(FAKE_BIN, process.platform) };
  const s = buildSpawn(bin, args);
  const r = spawnSync(s.command, s.args, { ...s.options, input, encoding: 'utf8', env: { ...process.env, ...env }, cwd, windowsHide: true });
  return { ...r, linhas: r.stdout.split('\n').filter((l) => l.startsWith('{')).map((l) => JSON.parse(l)) };
}
const STREAM = ['-p', '--output-format', 'stream-json'];

test('stream-json sem --verbose → erro real do CLI', () => {
  const r = rodar(STREAM);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /requires --verbose/);
});

test('init: manual → permissionMode "default"; modos válidos; modo inválido recusado', (t) => {
  const cwd = tmpDir(t);
  const init = (m) => rodar([...STREAM, '--verbose', '--permission-mode', m], { cwd }).linhas.find((l) => l.subtype === 'init');
  assert.equal(init('manual').permissionMode, 'default');
  assert.equal(init('acceptEdits').permissionMode, 'acceptEdits');
  assert.equal(init('plan').permissionMode, 'plan');
  assert.equal(init('auto').permissionMode, 'auto');
  const ruim = rodar([...STREAM, '--verbose', '--permission-mode', 'foo']);
  assert.equal(ruim.status, 1);
  assert.match(ruim.stderr, /Allowed choices are acceptEdits, auto, bypassPermissions, manual, dontAsk, plan/);
  const i = init('manual');
  assert.ok(Array.isArray(i.mcp_servers) && Array.isArray(i.slash_commands) && i.session_id);
});

test('result traz permission_denials e session_id; "Session ID already in use"', (t) => {
  const cwd = tmpDir(t);
  const estado = path.join(cwd, 'st');
  const env = { FAKE_CLAUDE_STATE: estado };
  const a = rodar([...STREAM, '--verbose', '--session-id', 'abc'], { env, cwd });
  const res = a.linhas.find((l) => l.type === 'result');
  assert.deepEqual(res.permission_denials, []);
  assert.equal(res.session_id, 'abc');
  const b = rodar([...STREAM, '--verbose', '--session-id', 'abc'], { env, cwd });
  assert.equal(b.status, 1);
  assert.match(b.stderr, /Error: Session ID abc is already in use\./);
  assert.equal(rodar([...STREAM, '--verbose', '--resume', 'abc'], { env, cwd }).status, 0);
});

test('settings inválido é ignorado em silêncio: o hook SessionStart não dispara', (t) => {
  const cwd = tmpDir(t);
  const marca = path.join(cwd, 'sinal.txt');
  const hook = { SessionStart: [{ hooks: [{ type: 'command', command: `node -e "require('fs').writeFileSync(process.argv[1],'x')" "${marca.replace(/\\/g, '/')}"` }] }] };
  const valido = path.join(cwd, 'v.json');
  const invalido = path.join(cwd, 'i.json');
  fs.writeFileSync(valido, JSON.stringify({ permissions: { deny: [] }, hooks: hook }));
  fs.writeFileSync(invalido, JSON.stringify({ permissions: { defaultMode: 123 }, hooks: hook }));
  rodar([...STREAM, '--verbose', '--settings', invalido], { cwd });
  assert.equal(fs.existsSync(marca), false);
  rodar([...STREAM, '--verbose', '--settings', valido], { cwd });
  assert.equal(fs.existsSync(marca), true);
  fs.rmSync(marca);
  rodar([...STREAM, '--verbose', '--settings', valido], { cwd, env: { FAKE_CLAUDE_SINAL: 'nao' } });
  assert.equal(fs.existsSync(marca), false);
});

test('cli-status: versão e login via subcomandos do Claude falso', async () => {
  const bin = { file: FAKE_BIN, kind: kindOf(FAKE_BIN, process.platform) };
  assert.ok(which(FAKE_BIN));
  const ok = await verificarCli(bin, { env: { ...process.env, FAKE_CLAUDE_PROJECTS: '/p' } });
  assert.deepEqual([ok.versao, ok.versaoOk, ok.loggedIn, ok.projectsDirectory, ok.erro], ['2.1.309', true, true, '/p', null]);
  const velho = await verificarCli(bin, { env: { ...process.env, FAKE_CLAUDE_VERSION: '2.1.308' } });
  assert.equal(velho.versaoOk, false);
  const sem = await verificarCli(bin, { env: { ...process.env, FAKE_CLAUDE_LOGGED: '0' } });
  assert.equal(sem.loggedIn, false);
  assert.equal((await verificarCli(null)).encontrado, false);
});
