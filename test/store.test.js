'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { tmpDir } = require('./helpers');
const { Store, TITULO_PADRAO, writeJsonAtomic, readJson } = require('../src/store');

test('config, conversas e histórico persistem entre instâncias (sem .tmp sobrando)', (t) => {
  const dir = tmpDir(t);
  const s1 = new Store({ dataDir: dir, debounceMs: 0 });
  assert.equal(s1.getConfig().modoPadrao, null);
  s1.updateConfig({ modoPadrao: 'planejar', raiz: '/x' });
  const conv = s1.createTarefa('caso-1');
  assert.equal(conv.titulo, TITULO_PADRAO);
  assert.match(conv.sessionId, /^[0-9a-f-]{36}$/);
  s1.appendEntry(conv.id, { kind: 'user', text: 'oi' });
  s1.appendEntry(conv.id, { kind: 'notice', text: 'x' });
  s1.updateTarefa(conv.id, { titulo: 'Renomeada', sessaoIniciada: true });
  s1.flush();
  assert.ok(fs.existsSync(path.join(dir, 'conversas', 'caso-1', `${conv.id}.json`)));

  const s2 = new Store({ dataDir: dir });
  assert.equal(s2.getConfig().modoPadrao, 'planejar');
  assert.equal(s2.getTarefa(conv.id).titulo, 'Renomeada');
  assert.equal(s2.getTarefa(conv.id).sessaoIniciada, true);
  assert.deepEqual(s2.getEntries(conv.id).map((e) => [e.seq, e.kind]), [[1, 'user'], [2, 'notice']]);
  assert.deepEqual(s2.listTarefas('caso-1').map((x) => x.id), [conv.id]);
  assert.deepEqual(s2.listTarefas('outro'), []);
  assert.ok(!fs.readdirSync(path.join(dir, 'conversas', 'caso-1')).some((n) => n.endsWith('.tmp')));
  assert.equal(s2.deleteTarefa(conv.id), true);
  assert.ok(!fs.existsSync(path.join(dir, 'conversas', 'caso-1', `${conv.id}.json`)));
});

test('modoPadrao inválido é recusado; arquivos de dados são 0600 (POSIX)', (t) => {
  const dir = tmpDir(t);
  const s = new Store({ dataDir: dir, debounceMs: 0 });
  assert.throws(() => s.updateConfig({ modoPadrao: 'bypassPermissions' }), /inválido/);
  s.updateConfig({ modoPadrao: 'automatico' });
  if (process.platform !== 'win32') assert.equal(fs.statSync(path.join(dir, 'config.json')).mode & 0o777, 0o600);
  const f = path.join(dir, 'x.json');
  writeJsonAtomic(f, { a: 1 });
  if (process.platform !== 'win32') assert.equal(fs.statSync(f).mode & 0o777, 0o600);
  assert.deepEqual(readJson(f), { a: 1 });
});

test('arquivo corrompido não derruba o app', (t) => {
  const dir = tmpDir(t);
  fs.writeFileSync(path.join(dir, 'config.json'), '{ quebrado');
  const s = new Store({ dataDir: dir });
  assert.equal(s.getConfig().raiz, null);
  assert.ok(fs.readdirSync(dir).some((n) => n.startsWith('config.json.corrupt-')));
});

test('ids desconhecidos não viram caminhos de arquivo', (t) => {
  const s = new Store({ dataDir: tmpDir(t) });
  assert.deepEqual(s.getEntries('../../etc/passwd'), []);
  assert.equal(s.getTarefa('__proto__'), null);
  assert.throws(() => s.sessaoDir('../x', 'y'), /id inválido/);
  assert.throws(() => s.conversaFile('a', '..\\b'), /id inválido/);
});

test('log grava só eventos e ids', (t) => {
  const s = new Store({ dataDir: tmpDir(t) });
  s.log('cartao_permitido', { tarefaId: 't1', tipo: 'conector' });
  const arq = path.join(s.logsDir(), fs.readdirSync(s.logsDir())[0]);
  const l = JSON.parse(fs.readFileSync(arq, 'utf8').trim());
  assert.equal(l.evento, 'cartao_permitido');
  assert.equal(l.tarefaId, 't1');
});
