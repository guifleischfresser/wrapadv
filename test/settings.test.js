'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { gerarSettings, gerarSettingsValidado, validarSettings, caminhoDeRegra, comandoDeHook } = require('../src/permissoes/settings');
const { MODOS } = require('../src/permissoes/modos');

const BASE = {
  raiz: '/esc', casoDir: '/esc/trabalhista/fulano-pf/caso-a', fichaDir: '/esc/_cadastro/clientes/fulano-pf', estiloDir: '/esc/ESTILO',
  indicePath: '/h/indice.json', incluidosPath: '/h/sessoes/a/b/incluidos.json', dataDir: '/h', url: 'http://127.0.0.1:1', token: 't', runId: 'r', plataforma: 'posix',
};
const askPecas = (s) => s.permissions.ask.filter((r) => /\/(pecas|audiencias|autos-md)\/\*\*|DOSSIE|HANDOFF|PRAZOS/.test(r) && /^(Edit|Write)\(/.test(r));

test('ask em pecas/ só no modo perguntar (e planejar, que não escreve); deny dos originais em todos os modos', () => {
  for (const [modo, def] of Object.entries(MODOS)) {
    const s = gerarSettingsValidado({ ...BASE, modo });
    assert.equal(askPecas(s).length > 0, def.askEmPecas, modo);
    for (const d of ['documentos', 'provas', 'decisoes']) {
      assert.ok(s.permissions.deny.includes(`Edit(///esc/*/*/*/${d}/**)`), `${modo} ${d}`);
      assert.ok(s.permissions.deny.includes(`Write(///esc/trabalhista/fulano-pf/caso-a/${d}/**)`), `${modo} ${d} abs`);
    }
    assert.ok(s.permissions.deny.includes('Edit(///esc/**/CLAUDE.md)'));
    assert.ok(s.permissions.deny.includes('Edit(///esc/**/.claude/**)'));
    assert.ok(s.permissions.deny.includes('Write(///esc/ESTILO/amostras/**)'));
    assert.ok(s.permissions.ask.includes('mcp__*'));
  }
  assert.equal(askPecas(gerarSettings({ ...BASE, modo: 'aceitarEdicoes' })).length, 0);
  assert.equal(askPecas(gerarSettings({ ...BASE, modo: 'automatico' })).length, 0);
});

test('honorários sempre em ask; cleanupPeriodDays 30; env para os hooks; sem bypass', () => {
  const s = gerarSettingsValidado({ ...BASE, modo: 'automatico' });
  assert.ok(s.permissions.ask.includes('Read(///esc/*/*/*/honorarios/**)'));
  assert.ok(s.permissions.ask.includes('Read(///esc/trabalhista/fulano-pf/caso-a/honorarios/**)'));
  assert.equal(s.cleanupPeriodDays, 30);
  assert.equal(s.env.WRAPADV_RAIZ, '/esc');
  assert.equal(s.env.WRAPADV_INCLUIDOS, BASE.incluidosPath);
  assert.ok(!/bypass/i.test(JSON.stringify(s)));
  assert.ok(s.permissions.deny.includes('Read(///h/**)'));
  assert.equal(s.hooks.SessionStart.length, 1);
  assert.equal(s.hooks.PreToolUse.map((g) => g.matcher).join(','), 'Read|Glob|Grep|Edit|Write|MultiEdit|NotebookEdit|LS,mcp__.*');
});

test('regras de caminho no Windows usam //c/Users/... (forma não verificada, ver comentário)', () => {
  assert.equal(caminhoDeRegra('C:\\Users\\Fulano de Tal\\Escritório', 'win32'), '//c/Users/Fulano de Tal/Escritório');
  assert.equal(caminhoDeRegra('\\\\?\\C:\\Users\\X', 'win32'), '//c/Users/X');
  assert.equal(caminhoDeRegra('/tmp/x', 'posix'), '///tmp/x');
  const s = gerarSettingsValidado({ ...BASE, modo: 'perguntar', plataforma: 'win32', raiz: 'C:\\Users\\Ação Silva\\Esc', casoDir: 'C:\\Users\\Ação Silva\\Esc\\civel\\f\\c', fichaDir: null, estiloDir: null, dataDir: 'C:\\Users\\Ação Silva\\.wrapadv', node: 'C:\\Program Files\\nodejs\\node.exe' });
  assert.ok(s.permissions.deny.includes('Edit(//c/Users/Ação Silva/Esc/*/*/*/documentos/**)'));
  assert.match(s.hooks.SessionStart[0].hooks[0].command, /^"C:\/Program Files\/nodejs\/node\.exe" "[^"]*sinal-carga\.js"$/);
  assert.equal(comandoDeHook('C:\\a b\\é.js', { plataforma: 'win32', node: 'C:\\n\\node.exe' }), '"C:/n/node.exe" "C:/a b/é.js"');
});

test('validador rejeita o que o CLI ignoraria em silêncio', () => {
  const ok = gerarSettings({ ...BASE, modo: 'perguntar' });
  assert.equal(validarSettings(ok).ok, true);
  const clone = () => JSON.parse(JSON.stringify(ok));
  const casos = {
    'defaultMode numérico (achado da Fase 0)': (s) => { s.permissions.defaultMode = 123; },
    'chave desconhecida': (s) => { s.foo = 1; },
    'regra não-texto': (s) => { s.permissions.deny.push(42); },
    'regra vazia': (s) => { s.permissions.ask.push(''); },
    'sem ask mcp': (s) => { s.permissions.ask = s.permissions.ask.filter((r) => r !== 'mcp__*'); },
    'sem deny de documentos': (s) => { s.permissions.deny = s.permissions.deny.filter((r) => !r.includes('/documentos/')); },
    'sem SessionStart': (s) => { delete s.hooks.SessionStart; },
    'sem hook de mcp': (s) => { s.hooks.PreToolUse = s.hooks.PreToolUse.filter((g) => g.matcher !== 'mcp__.*'); },
    'hook sem command': (s) => { s.hooks.PreToolUse[0].hooks[0] = { type: 'command' }; },
    'env não-texto': (s) => { s.env.WRAPADV_URL = 5; },
    'cleanup inválido': (s) => { s.cleanupPeriodDays = '30'; },
    'bypass': (s) => { s.permissions.allow.push('Bash(bypassPermissions)'); },
    'não-objeto': () => null,
  };
  for (const [nome, mut] of Object.entries(casos)) {
    const s = clone();
    const r = mut(s);
    const alvo = nome === 'não-objeto' ? null : (r === undefined ? s : r);
    assert.equal(validarSettings(alvo).ok, false, nome);
  }
  assert.throws(() => gerarSettingsValidado({ ...BASE, modo: 'bypassPermissions' }), /Modo de permissão desconhecido/);
  assert.equal(validarSettings(gerarSettings({ ...BASE, modo: 'perguntar', comSinal: false }), { exigirSinal: false }).ok, true);
});
