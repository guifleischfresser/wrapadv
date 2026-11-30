'use strict';
// Acervo do escritório: somente leitura para o Claude (política, settings, hook) e para o próprio app.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { classificar, decisaoParaHook, contextoDeEnv } = require('../src/permissoes/politica');
const { gerarSettings, gerarSettingsValidado, validarSettings, MATCHER_COMANDOS } = require('../src/permissoes/settings');
const { acervoConfigurado, validarAcervo, recusarNoAcervo } = require('../src/escritorio/acervo');
const { adotarNoLugar } = require('../src/escritorio/adotar');
const { montarContexto } = require('../src/escritorio/contexto');
const { Store, writeJsonAtomic } = require('../src/store');
const { setup, readLog } = require('./app-helpers');
const { tmpDir, hashArvore } = require('./helpers');

const HOOK = path.join(__dirname, '..', 'bin', 'hooks', 'guarda-caso.js');
const ESCRITAS = ['Write', 'Edit', 'MultiEdit', 'NotebookEdit'];

function ctxPosix(extra = {}) {
  return {
    plataforma: 'posix', raiz: '/esc', casoDir: '/esc/civel/fulano-pf/caso-a', dataDir: '/home/adv/.wrapadv', home: '/home/adv',
    casos: [{ id: 'a', caminho: '/esc/civel/fulano-pf/caso-a', titulo: 'Caso A' }], incluidos: [], acervoDir: '/srv/Acervo Antigo', ...extra,
  };
}
function ctxWin(extra = {}) {
  const R = 'C:\\Users\\Fulano de Tal\\Escritório';
  return {
    plataforma: 'win32', raiz: R, casoDir: `${R}\\civel\\fulano-pf\\caso-a`, dataDir: 'C:\\Users\\Fulano de Tal\\.wrapadv', home: 'C:\\Users\\Fulano de Tal',
    casos: [{ id: 'a', caminho: `${R}\\civel\\fulano-pf\\caso-a`, titulo: 'Caso A' }], incluidos: [], acervoDir: 'D:\\Acervo Ação\\2005', ...extra,
  };
}
const ferr = (ctx, tool, input) => classificar(ctx, tool, input, { cwd: ctx.casoDir });

test('POSIX: leitura no acervo → permitir (hook allow); escrita → negar (hook deny)', () => {
  const c = ctxPosix();
  const arq = '/srv/Acervo Antigo/2008/cliente-x/peticao.pdf';
  for (const [tool, input] of [['Read', { file_path: arq }], ['Glob', { pattern: '/srv/Acervo Antigo/**/*.pdf' }], ['Grep', { path: '/srv/Acervo Antigo', pattern: 'x' }], ['LS', { path: '/srv/Acervo Antigo/2008' }]]) {
    const r = ferr(c, tool, input);
    assert.equal(r.acao, 'permitir', tool);
    assert.equal(r.tipo, 'acervo', tool);
    assert.equal(decisaoParaHook(r).permissionDecision, 'allow', tool);
  }
  for (const tool of ESCRITAS) {
    for (const p of [arq, '/srv/Acervo Antigo', '/srv/Acervo Antigo/2008/caso.json', '/srv/Acervo Antigo/nova/pasta/novo.md']) {
      const r = ferr(c, tool, tool === 'NotebookEdit' ? { notebook_path: p } : { file_path: p });
      assert.equal(r.acao, 'negar', `${tool} ${p}`);
      assert.equal(r.tipo, 'acervo');
      assert.match(r.motivo, /somente leitura/);
      assert.equal(decisaoParaHook(r).permissionDecision, 'deny');
    }
  }
  // Pasta irmã com prefixo parecido não é o acervo.
  assert.equal(ferr(c, 'Read', { file_path: '/srv/Acervo Antigo2/x.pdf' }).tipo, 'fora-escritorio');
});

test('Windows: acervo em D:\\ com espaço, acento, \\\\?\\ e /d/ — leitura permitida, escrita negada', () => {
  const c = ctxWin();
  for (const p of ['D:\\Acervo Ação\\2005\\cliente\\inicial.docx', 'd:\\acervo ação\\2005\\x.txt', '\\\\?\\D:\\Acervo Ação\\2005\\y.txt', '/d/Acervo Ação/2005/z.txt']) {
    assert.equal(ferr(c, 'Read', { file_path: p }).acao, 'permitir', p);
    assert.equal(ferr(c, 'Write', { file_path: p }).acao, 'negar', p);
    assert.equal(ferr(c, 'Edit', { file_path: p }).tipo, 'acervo', p);
  }
  assert.equal(ferr(c, 'Read', { file_path: 'D:\\Acervo Ação\\2006\\x.txt' }).tipo, 'fora-escritorio');
});

test('path traversal não escapa: nem lê fora como acervo, nem escreve dentro', () => {
  for (const [c, fora] of [
    [ctxPosix(), '/srv/Acervo Antigo/../segredos/x.txt'],
    [ctxWin(), 'D:\\Acervo Ação\\2005\\..\\..\\outro\\x.txt'],
  ]) {
    assert.equal(ferr(c, 'Read', { file_path: fora }).tipo, 'fora-escritorio', fora);
    assert.notEqual(ferr(c, 'Read', { file_path: fora }).acao, 'permitir');
  }
  assert.notEqual(ferr(ctxPosix(), 'Read', { file_path: '../../../../srv/Acervo Antigo/../x' }).acao, 'permitir');
  assert.equal(ferr(ctxPosix(), 'Write', { file_path: '/esc/civel/fulano-pf/caso-a/../../../../srv/Acervo Antigo/x.txt' }).acao, 'negar');
  assert.equal(ferr(ctxWin(), 'Write', { file_path: 'D:\\Outro\\..\\Acervo Ação\\2005\\x.txt' }).acao, 'negar');
  assert.equal(ferr(ctxWin(), 'Read', { file_path: 'D:\\Outro\\..\\Acervo Ação\\2005\\x.txt' }).acao, 'permitir');
  // Relativo a partir do caso, caindo dentro do acervo: escrita negada.
  const c = ctxPosix({ casoDir: '/srv/trabalho/caso', casos: [] });
  assert.equal(ferr(c, 'Write', { file_path: '../../Acervo Antigo/a.txt' }).acao, 'negar');
  assert.equal(ferr(c, 'Read', { file_path: '../../Acervo Antigo/a.txt' }).acao, 'permitir');
  assert.equal(ferr(ctxWin(), 'Write', { file_path: 'D:\\Acervo Ação\\2005\\..\\2005\\x.txt' }).acao, 'negar');
});

test('symlink: atalho no acervo que aponta para fora não vira leitura liberada; atalho do caso para o acervo não escreve', () => {
  // Atalho DENTRO do acervo → fora (outro caso do escritório e pasta qualquer).
  const real = (p) => (p.startsWith('/srv/Acervo Antigo/atalho') ? p.replace('/srv/Acervo Antigo/atalho', '/home/adv/privado') : p);
  const c = ctxPosix({ realpath: real });
  const r = ferr(c, 'Read', { file_path: '/srv/Acervo Antigo/atalho/senhas.txt' });
  assert.notEqual(r.acao, 'permitir');
  assert.equal(r.acao, 'perguntar');
  assert.equal(r.tipo, 'acervo-atalho');
  assert.equal(decisaoParaHook(r).permissionDecision, 'ask');
  assert.equal(ferr(c, 'Write', { file_path: '/srv/Acervo Antigo/atalho/novo.txt' }).acao, 'negar');
  assert.equal(ferr(c, 'Read', { file_path: '/srv/Acervo Antigo/real/x.txt' }).acao, 'permitir');

  // Atalho no CASO → acervo: o destino real está no acervo, escrita negada.
  const c2 = ctxPosix({ realpath: (p) => (p.startsWith('/esc/civel/fulano-pf/caso-a/pecas/atalho') ? p.replace('/esc/civel/fulano-pf/caso-a/pecas/atalho', '/srv/Acervo Antigo/2008') : p) });
  for (const tool of ESCRITAS) {
    const w = ferr(c2, tool, tool === 'NotebookEdit' ? { notebook_path: '/esc/civel/fulano-pf/caso-a/pecas/atalho/p.md' } : { file_path: '/esc/civel/fulano-pf/caso-a/pecas/atalho/p.md' });
    assert.equal(w.acao, 'negar', tool);
    assert.equal(w.tipo, 'acervo', tool);
  }
  // Sem o atalho, pecas/ continua livre para o modo decidir.
  assert.equal(ferr(c2, 'Write', { file_path: '/esc/civel/fulano-pf/caso-a/pecas/p.md', content: 'ok' }).acao, 'neutro');
});

test('Bash e PowerShell que citam o acervo → negar; sem citar seguem para o cartão', () => {
  const c = ctxPosix();
  for (const cmd of ['ls "/srv/Acervo Antigo/2008"', 'cp x.txt "/srv/Acervo Antigo/"', 'touch "/srv/Acervo Antigo/caso.json"']) {
    const r = ferr(c, 'Bash', { command: cmd });
    assert.equal(r.acao, 'negar', cmd);
    assert.equal(r.tipo, 'acervo');
  }
  assert.equal(ferr(c, 'Bash', { command: 'ls pecas' }).acao, 'perguntar');
  const w = ctxWin();
  for (const cmd of ['Remove-Item -Recurse "D:\\Acervo Ação\\2005"', 'Move-Item a "d:/acervo ação/2005/b"', 'copy x "D:\\ACERVO AÇÃO\\2005\\"']) {
    assert.equal(ferr(w, 'PowerShell', { command: cmd }).acao, 'negar', cmd);
    assert.equal(ferr(w, 'Bash', { command: cmd }).acao, 'negar', cmd);
  }
  assert.equal(ferr(w, 'PowerShell', { command: 'Get-ChildItem pecas' }).acao, 'perguntar');
});

test('macOS: comando cita /tmp/... e o acervo real é /private/tmp/... em NFD → negar', () => {
  const nfd = (s) => s.normalize('NFD');
  const real = (p) => nfd(p.startsWith('/tmp/') ? `/private${p}` : p);
  const c = ctxPosix({ acervoDir: nfd('/private/tmp/Acervo Ação'), realpath: real });
  for (const cmd of ['rm -rf "/tmp/Acervo Ação"'.normalize('NFC'), "rm -rf '/tmp/Acervo Ação/2005'".normalize('NFC')]) {
    const r = ferr(c, 'Bash', { command: cmd });
    assert.equal(r.acao, 'negar', cmd);
    assert.equal(decisaoParaHook(r).permissionDecision, 'deny', cmd);
  }
  assert.equal(ferr(c, 'Bash', { command: 'rm -rf /tmp/Acervo' }).acao, 'perguntar'); // irmã, não o acervo
  // Sem acento: /tmp/Acervo vs /private/tmp/Acervo.
  const c2 = ctxPosix({ acervoDir: '/private/tmp/Acervo', realpath: real });
  assert.equal(ferr(c2, 'Bash', { command: 'rm -rf /tmp/Acervo' }).acao, 'negar');
  assert.equal(ferr(c2, 'Bash', { command: 'rm -rf /tmp/Acervo2' }).acao, 'perguntar');
  assert.equal(ferr(c, 'Bash', { command: 'ls pecas' }).acao, 'perguntar');
});

test('modo automático (padrão de fábrica): acervo continua somente leitura em settings e política', () => {
  const s = gerarSettingsValidado({ ...BASE, modo: 'automatico', acervoDir: '/srv/Acervo Antigo' });
  assert.equal(s.permissions.defaultMode === 'bypassPermissions', false);
  for (const f of ESCRITAS) assert.ok(s.permissions.deny.includes(`${f}(///srv/Acervo Antigo/**)`), f);
  assert.ok(s.hooks.PreToolUse.some((g) => g.matcher === MATCHER_COMANDOS));
  const c = ctxPosix({ modo: 'automatico' });
  for (const tool of ['Write', 'Edit']) {
    const r = ferr(c, tool, { file_path: '/srv/Acervo Antigo/2008/x.md' });
    assert.equal(decisaoParaHook(r).permissionDecision, 'deny', tool);
  }
  assert.equal(decisaoParaHook(ferr(c, 'Bash', { command: 'rm -rf "/srv/Acervo Antigo"' })).permissionDecision, 'deny');
});

test('sem acervo configurado o comportamento não muda', () => {
  const c = ctxWin({ acervoDir: null });
  assert.equal(ferr(c, 'Read', { file_path: 'D:\\Outro\\x.txt' }).tipo, 'fora-escritorio');
  assert.equal(ferr(c, 'Read', { file_path: 'D:\\Acervo Ação\\2005\\x.txt' }).tipo, 'fora-escritorio');
  assert.equal(ferr(c, 'Write', { file_path: 'D:\\Acervo Ação\\2005\\x.txt' }).acao, 'neutro');
  assert.equal(ferr(ctxPosix({ acervoDir: null }), 'Bash', { command: 'ls /srv/Acervo Antigo' }).acao, 'perguntar');
  assert.equal(contextoDeEnv({}, { readFileSync: () => '{}' }, 'posix').acervoDir, null);
  assert.equal(contextoDeEnv({ WRAPADV_ACERVO: '/srv/a' }, { readFileSync: () => '{}' }, 'posix').acervoDir, '/srv/a');
});

test('demo: a política nega escrita e leitura fora da raiz do demo mesmo com o acervo no contexto', () => {
  const c = ctxPosix({ demo: true });
  assert.equal(ferr(c, 'Write', { file_path: '/srv/Acervo Antigo/x' }).acao, 'negar');
  assert.equal(ferr(c, 'Read', { file_path: '/srv/Acervo Antigo/x' }).acao, 'negar');
});

// ---------- settings ----------
const BASE = {
  modo: 'perguntar', raiz: '/esc', casoDir: '/esc/civel/f/caso-a', indicePath: '/h/indice.json', incluidosPath: '/h/inc.json', dataDir: '/h', url: 'http://127.0.0.1:1', token: 't', runId: 'r', plataforma: 'posix',
};

test('settings: allow Read e deny de escrita no acervo inteiro; env e guarda de comandos; validador exige', () => {
  const s = gerarSettingsValidado({ ...BASE, acervoDir: '/srv/Acervo Antigo' });
  assert.ok(s.permissions.allow.includes('Read(///srv/Acervo Antigo/**)'));
  for (const f of ESCRITAS) {
    assert.ok(s.permissions.deny.includes(`${f}(///srv/Acervo Antigo)`), f);
    assert.ok(s.permissions.deny.includes(`${f}(///srv/Acervo Antigo/**)`), f);
  }
  assert.ok(!s.permissions.allow.some((r) => /^(Edit|Write|MultiEdit|NotebookEdit)\(\/\/\/srv/.test(r)));
  assert.equal(s.env.WRAPADV_ACERVO, '/srv/Acervo Antigo');
  assert.ok(s.hooks.PreToolUse.some((g) => g.matcher === MATCHER_COMANDOS));

  const clone = () => JSON.parse(JSON.stringify(s));
  const mutacoes = {
    'sem allow': (x) => { x.permissions.allow = x.permissions.allow.filter((r) => !r.includes('Acervo')); },
    'sem deny Write/**': (x) => { x.permissions.deny = x.permissions.deny.filter((r) => r !== 'Write(///srv/Acervo Antigo/**)'); },
    'sem deny NotebookEdit raiz': (x) => { x.permissions.deny = x.permissions.deny.filter((r) => r !== 'NotebookEdit(///srv/Acervo Antigo)'); },
    'sem guarda de comandos': (x) => { x.hooks.PreToolUse = x.hooks.PreToolUse.filter((g) => g.matcher !== MATCHER_COMANDOS); },
  };
  for (const [nome, mut] of Object.entries(mutacoes)) {
    const x = clone();
    mut(x);
    assert.equal(validarSettings(x).ok, false, nome);
  }
  // Env vazio não exige nada; sem acervo, nada muda.
  const sem = gerarSettings(BASE);
  assert.equal(sem.env.WRAPADV_ACERVO, undefined);
  assert.ok(!JSON.stringify(sem.permissions).includes('Acervo'));
  assert.ok(!sem.hooks.PreToolUse.some((g) => g.matcher === MATCHER_COMANDOS));
  assert.equal(validarSettings({ ...sem, env: { ...sem.env, WRAPADV_ACERVO: '' } }).ok, true);
});

test('settings no Windows: regras //d/... e validador com caminho Windows', () => {
  const s = gerarSettingsValidado({ ...BASE, plataforma: 'win32', raiz: 'C:\\Users\\Ação\\Esc', casoDir: 'C:\\Users\\Ação\\Esc\\civel\\f\\c', dataDir: 'C:\\Users\\Ação\\.wrapadv', acervoDir: '\\\\?\\D:\\Acervo Ação\\2005' });
  assert.ok(s.permissions.allow.includes('Read(//d/Acervo Ação/2005/**)'));
  assert.ok(s.permissions.deny.includes('Edit(//d/Acervo Ação/2005)'));
  assert.ok(s.permissions.deny.includes('MultiEdit(//d/Acervo Ação/2005/**)'));
  assert.equal(s.env.WRAPADV_ACERVO, 'D:\\Acervo Ação\\2005');
  const x = JSON.parse(JSON.stringify(s));
  x.permissions.deny = x.permissions.deny.filter((r) => r !== 'Edit(//d/Acervo Ação/2005/**)');
  assert.equal(validarSettings(x).ok, false);
});

test('settings no demo: acervo sem allow nem env, mas escrita continua negada', () => {
  const s = gerarSettingsValidado({ ...BASE, demo: true, acervoDir: '/srv/Acervo Antigo' });
  assert.ok(!s.permissions.allow.some((r) => r.includes('Acervo')));
  assert.ok(s.permissions.deny.includes('Write(///srv/Acervo Antigo/**)'));
  assert.equal(s.env.WRAPADV_ACERVO, undefined);
});

// ---------- hook de verdade ----------
test('hook guarda-caso: allow na leitura, deny na escrita e no Bash que cita o acervo; outro Bash sem decisão', (t) => {
  const base = tmpDir(t);
  const acervo = path.join(base, 'Acervo Ação');
  const caso = path.join(base, 'Escritório', 'civel', 'f', 'caso-a');
  fs.mkdirSync(path.join(acervo, '2005'), { recursive: true });
  fs.mkdirSync(path.join(caso, 'pecas'), { recursive: true });
  fs.writeFileSync(path.join(acervo, '2005', 'inicial.txt'), 'antigo');
  fs.symlinkSync(path.join(acervo, '2005'), path.join(caso, 'pecas', 'atalho'), 'dir');
  const dados = path.join(base, 'dados');
  writeJsonAtomic(path.join(dados, 'indice.json'), { casos: [{ id: 'a', caminho: caso, titulo: 'Caso A' }] });
  const env = {
    ...process.env, WRAPADV_RAIZ: path.join(base, 'Escritório'), WRAPADV_CASO: caso, WRAPADV_INDICE: path.join(dados, 'indice.json'),
    WRAPADV_INCLUIDOS: path.join(dados, 'inc.json'), WRAPADV_HOME: dados, WRAPADV_ACERVO: fs.realpathSync(acervo), WRAPADV_DEMO: '',
  };
  const rodar = (tool, input) => {
    const r = spawnSync(process.execPath, [HOOK], { input: JSON.stringify({ hook_event_name: 'PreToolUse', tool_name: tool, tool_input: input, cwd: caso }), env, encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout ? JSON.parse(r.stdout).hookSpecificOutput : null;
  };
  const arq = path.join(acervo, '2005', 'inicial.txt');
  assert.equal(rodar('Read', { file_path: arq }).permissionDecision, 'allow');
  assert.equal(rodar('Grep', { path: acervo, pattern: 'x' }).permissionDecision, 'allow');
  for (const tool of ESCRITAS) assert.equal(rodar(tool, { file_path: arq, notebook_path: arq }).permissionDecision, 'deny', tool);
  assert.match(rodar('Write', { file_path: path.join(acervo, 'caso.json') }).permissionDecisionReason, /somente leitura/);
  // Atalho de verdade do caso para o acervo: escrita negada no destino real.
  assert.equal(rodar('Write', { file_path: path.join(caso, 'pecas', 'atalho', 'novo.md') }).permissionDecision, 'deny');
  const bash = rodar('Bash', { command: `rm -rf "${acervo}"` });
  assert.ok(bash, `hook não decidiu para rm -rf "${acervo}" (WRAPADV_ACERVO=${env.WRAPADV_ACERVO})`);
  assert.equal(bash.permissionDecision, 'deny');
  assert.equal(rodar('PowerShell', { command: `Remove-Item "${acervo}"` }).permissionDecision, 'deny');
  assert.equal(rodar('Bash', { command: 'ls pecas' }), null);
  assert.equal(fs.readFileSync(arq, 'utf8'), 'antigo');
});

// ---------- validação, store e adotar ----------
test('validarAcervo: absoluto, existente, não raiz do disco, sem sobrepor escritório nem dados (POSIX e Windows)', (t) => {
  const base = tmpDir(t);
  const acervo = path.join(base, 'Acervo Ação');
  const esc = path.join(base, 'Escritório');
  fs.mkdirSync(path.join(acervo, 'sub'), { recursive: true });
  fs.mkdirSync(path.join(esc, 'ESCRITORIO'), { recursive: true });
  const real = fs.realpathSync(acervo);
  assert.equal(validarAcervo(`  "${acervo}"  `, { escritorios: [esc], dataDir: path.join(base, 'dados') }), real);
  assert.throws(() => validarAcervo('relativo/acervo'), /caminho absoluto/);
  assert.throws(() => validarAcervo('/', { plataforma: 'posix', realpath: (p) => p, ehDir: () => true }), /raiz do disco/);
  assert.throws(() => validarAcervo(path.join(base, 'nao-existe')), /não existe/);
  assert.throws(() => validarAcervo(''), /Informe/);
  for (const e of [acervo, path.join(acervo, 'sub'), base]) assert.throws(() => validarAcervo(acervo, { escritorios: [e] }), /escritório/, e);
  assert.throws(() => validarAcervo(path.join(esc, 'ESCRITORIO'), { escritorios: [null, path.join(esc, 'ESCRITORIO')] }), /escritório/);
  for (const d of [acervo, path.join(acervo, 'sub', 'dados'), base]) assert.throws(() => validarAcervo(acervo, { dataDir: d }), /dados do WrapAdv/, d);

  const win = { plataforma: 'win32', ehDir: () => true, realpath: (p) => p };
  assert.equal(validarAcervo('\\\\?\\D:\\Acervo Ação\\2005', win), 'D:\\Acervo Ação\\2005');
  assert.equal(validarAcervo('"C:\\Users\\Fulano de Tal\\Acervo"', win), 'C:\\Users\\Fulano de Tal\\Acervo');
  assert.throws(() => validarAcervo('C:\\', win), /raiz do disco/);
  assert.throws(() => validarAcervo('\\Acervo', win), /caminho absoluto/);
  assert.throws(() => validarAcervo('acervo', win), /caminho absoluto/);
  assert.throws(() => validarAcervo('c:\\users\\fulano de tal\\escritório\\velho', { ...win, escritorios: ['C:\\Users\\Fulano de Tal\\Escritório'] }), /escritório/);
  assert.throws(() => validarAcervo('C:\\Users\\X', { ...win, dataDir: 'C:\\Users\\X\\.wrapadv' }), /dados/);
  assert.throws(() => validarAcervo('D:\\Nada', { ...win, ehDir: () => false }), /não existe/);
});

test('acervoConfigurado: WRAPADV_ACERVO prevalece sobre config.json; vazio cai para o config', () => {
  assert.deepEqual(acervoConfigurado({ config: { acervoRaiz: '/a' }, env: { WRAPADV_ACERVO: '/b' }, plataforma: 'posix' }), { caminho: '/b', forcadoPorAmbiente: true });
  assert.deepEqual(acervoConfigurado({ config: { acervoRaiz: '/a' }, env: { WRAPADV_ACERVO: '  ' }, plataforma: 'posix' }), { caminho: '/a', forcadoPorAmbiente: false });
  assert.deepEqual(acervoConfigurado({ config: {}, env: {}, plataforma: 'posix' }), { caminho: null, forcadoPorAmbiente: false });
});

test('store persiste e limpa acervoRaiz', (t) => {
  const dir = tmpDir(t);
  const s1 = new Store({ dataDir: dir, debounceMs: 0 });
  assert.equal(s1.getConfig().acervoRaiz, null);
  s1.updateConfig({ acervoRaiz: '/srv/acervo' });
  assert.equal(new Store({ dataDir: dir }).getConfig().acervoRaiz, '/srv/acervo');
  s1.updateConfig({ modoPadrao: 'planejar' });
  assert.equal(new Store({ dataDir: dir }).getConfig().acervoRaiz, '/srv/acervo');
  s1.updateConfig({ acervoRaiz: '' });
  assert.equal(new Store({ dataDir: dir }).getConfig().acervoRaiz, null);
  s1.updateConfig({ acervoRaiz: '/x' });
  s1.updateConfig({ acervoRaiz: null });
  assert.equal(new Store({ dataDir: dir }).getConfig().acervoRaiz, null);
});

test('adotarNoLugar recusa pasta do acervo sem gravar caso.json nem cliente.json', (t) => {
  const acervo = path.join(tmpDir(t), 'Acervo');
  const casoDir = path.join(acervo, 'Fulano', 'Ação 2005');
  fs.mkdirSync(casoDir, { recursive: true });
  const antes = hashArvore(acervo);
  assert.throws(() => adotarNoLugar({ casoDir, area: 'civel', cliente: { tipo: 'PF', nome: 'Fulano' } }, { acervo }), (e) => e.status === 400 && /somente leitura/.test(e.message));
  assert.throws(() => adotarNoLugar({ casoDir: acervo, area: 'civel', cliente: { tipo: 'PF', nome: 'Fulano' } }, { acervo }), /somente leitura/);
  assert.deepEqual(hashArvore(acervo), antes);
  assert.ok(!fs.existsSync(path.join(casoDir, 'caso.json')));
  assert.ok(!fs.existsSync(path.join(acervo, 'Fulano', 'cliente.json')));
  assert.doesNotThrow(() => recusarNoAcervo(path.join(path.dirname(acervo), 'outra'), acervo));
});

test('contexto: avisa do acervo somente leitura só quando há acervo', () => {
  const com = montarContexto({ raiz: null, casoDir: '/x', acervoDir: '/srv/Acervo Antigo' });
  assert.match(com, /\/srv\/Acervo Antigo/);
  assert.match(com, /somente leitura/);
  assert.match(com, /proibido gravar.*mover, apagar.*criar.*caso\.json/s);
  assert.ok(!/Acervo/.test(montarContexto({ raiz: null, casoDir: '/x' })));
});

// ---------- API e sessão ----------
async function comAcervo(t, opts) {
  const s = await setup(t, opts);
  const acervo = path.join(tmpDir(t), 'Acervo Ação');
  fs.mkdirSync(path.join(acervo, 'Fulano', 'Ação 2005'), { recursive: true });
  fs.writeFileSync(path.join(acervo, 'Fulano', 'Ação 2005', 'inicial.txt'), 'antigo');
  return { ...s, acervo, acervoReal: fs.realpathSync(acervo) };
}

test('API: salva caminho válido, expõe em status/config, recusa inválidos e limpa', async (t) => {
  const s = await comAcervo(t);
  const vazio = (await s.req('GET', '/api/status?cli=0')).json.acervo;
  assert.equal(vazio.caminho, null);
  assert.equal(vazio.forcadoPorAmbiente, false);

  const r = await s.req('PUT', '/api/config', { body: { acervoRaiz: s.acervo } });
  assert.equal(r.status, 200, r.text);
  assert.equal(r.json.acervo.caminho, s.acervoReal);
  assert.equal(s.app.store.getConfig().acervoRaiz, s.acervoReal);
  const st = (await s.req('GET', '/api/status?cli=0')).json.acervo;
  assert.deepEqual([st.caminho, st.existe, st.forcadoPorAmbiente], [s.acervoReal, true, false]);
  assert.equal((await s.req('GET', '/api/config')).json.acervo.caminho, s.acervoReal);

  // No Windows '/' não é absoluto win32; a raiz real do disco vem de process.cwd().
  const recusas = {
    '/': process.platform === 'win32' ? /absoluto/ : /raiz do disco/,
    [path.parse(process.cwd()).root]: /raiz do disco/,
    [path.join(s.acervo, 'nao-existe')]: /não existe/,
    'relativo/x': /absoluto/,
    [s.raiz]: /escritório/,
    [path.join(s.raiz, 'civel')]: /escritório/,
    [path.dirname(s.raiz)]: /escritório|dados/,
    [s.dataDir]: /dados/,
    [path.join(s.dataDir, 'logs')]: /dados/,
  };
  fs.mkdirSync(path.join(s.raiz, 'civel'), { recursive: true });
  fs.mkdirSync(path.join(s.dataDir, 'logs'), { recursive: true });
  for (const [c, re] of Object.entries(recusas)) {
    const x = await s.req('PUT', '/api/config', { body: { acervoRaiz: c } });
    assert.equal(x.status, 400, c);
    assert.match(x.json.error, re, c);
  }
  assert.equal(s.app.store.getConfig().acervoRaiz, s.acervoReal);
  assert.equal((await s.req('PUT', '/api/config', { body: { acervoRaiz: 42 } })).status, 400);

  const limpo = await s.req('PUT', '/api/config', { body: { acervoRaiz: '' } });
  assert.equal(limpo.status, 200);
  assert.equal(limpo.json.acervo.caminho, null);
  assert.equal(s.app.store.getConfig().acervoRaiz, null);
  await s.req('PUT', '/api/config', { body: { acervoRaiz: s.acervo } });
  assert.equal((await s.req('PUT', '/api/config', { body: { acervoRaiz: null } })).json.acervo.caminho, null);
});

test('API: WRAPADV_ACERVO prevalece sobre config.json e trava a edição', async (t) => {
  const base = tmpDir(t);
  const doEnv = path.join(base, 'Acervo Env');
  fs.mkdirSync(doEnv);
  const s = await comAcervo(t, { env: { WRAPADV_ACERVO: doEnv } });
  s.app.store.updateConfig({ acervoRaiz: s.acervo });
  const st = (await s.req('GET', '/api/status?cli=0')).json.acervo;
  assert.equal(st.caminho, fs.realpathSync(doEnv));
  assert.equal(st.forcadoPorAmbiente, true);
  for (const v of [s.acervo, '', null]) {
    const r = await s.req('PUT', '/api/config', { body: { acervoRaiz: v } });
    assert.equal(r.status, 409);
    assert.match(r.json.error, /WRAPADV_ACERVO/);
  }
});

test('API: adotar pasta dentro do acervo → 400 e nenhum arquivo criado; raiz no acervo também é recusada', async (t) => {
  const s = await comAcervo(t);
  assert.equal((await s.req('PUT', '/api/config', { body: { acervoRaiz: s.acervo } })).status, 200);
  const antes = hashArvore(s.acervo);
  const casoDir = path.join(s.acervo, 'Fulano', 'Ação 2005');
  for (const body of [
    { caminho: casoDir, area: 'civel', cliente: { tipo: 'PF', nome: 'Fulano' } },
    { caminho: casoDir, area: 'civel', clienteId: s.fulano.id },
    { caminho: path.join(s.raiz, 'trabalhista'), clienteDir: path.join(s.acervo, 'Fulano'), area: 'civel', cliente: { tipo: 'PF', nome: 'X' } },
  ]) {
    const r = await s.req('POST', '/api/catalogar/adotar', { body });
    assert.equal(r.status, 400, JSON.stringify(body));
    assert.match(r.json.error, /acervo.*somente leitura/);
  }
  assert.ok(!fs.existsSync(path.join(casoDir, 'caso.json')));
  assert.ok(!fs.existsSync(path.join(s.acervo, 'Fulano', 'cliente.json')));
  for (const acao of ['criar', 'escolher', 'adotar']) {
    const r = await s.req('POST', '/api/raiz', { body: { acao, caminho: path.join(s.acervo, 'Fulano') } });
    assert.equal(r.status, 400, acao);
  }
  assert.deepEqual(hashArvore(s.acervo), antes);
  assert.ok(!s.app.store.getConfig().adotados.some((p) => p.startsWith(s.acervo) || p.startsWith(s.acervoReal)));
});

test('sessão: acervo entra em --add-dir, nas regras, no env e no contexto; sem acervo, nada muda', async (t) => {
  const s = await comAcervo(t);
  await s.turno('sem acervo');
  const valor = (a, f) => a[a.indexOf(f) + 1];
  const addDirs = (a) => a.reduce((acc, x, i) => (x === '--add-dir' ? [...acc, a[i + 1]] : acc), []);
  const [sem] = readLog(s.logFile).filter((l) => l.args);
  assert.equal(addDirs(sem.args).length, 2);
  assert.ok(!fs.readFileSync(valor(sem.args, '--append-system-prompt-file'), 'utf8').includes('Acervo do escritório'));

  await s.req('PUT', '/api/config', { body: { acervoRaiz: s.acervo } });
  await s.turno('com acervo');
  const com = readLog(s.logFile).filter((l) => l.args)[1].args;
  assert.ok(addDirs(com).includes(s.acervoReal));
  const settings = JSON.parse(fs.readFileSync(valor(com, '--settings'), 'utf8'));
  assert.equal(settings.env.WRAPADV_ACERVO, s.acervoReal);
  assert.equal(validarSettings(settings).ok, true);
  const ctx = fs.readFileSync(valor(com, '--append-system-prompt-file'), 'utf8');
  assert.ok(ctx.includes(s.acervoReal));
  assert.match(ctx, /somente leitura/);
  assert.ok(!fs.existsSync(path.join(s.acervo, 'caso.json')));
});
