'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { MODOS, MODO_PADRAO_DE_FABRICA, resolverModo, definicaoDoModo } = require('../src/permissoes/modos');
const { montarArgs } = require('../src/claude-args');

const BASE = { sessionId: '11111111-1111-4111-8111-111111111111', primeiroTurno: true, settingsPath: '/h/s/settings.json', mcpConfigPath: '/h/s/mcp.json', addDirs: ['/r/ficha', '/r/ESTILO'] };
const PROIBIDOS = ['--dangerously-skip-permissions', '--allow-dangerously-skip-permissions', 'bypassPermissions', '--strict-mcp-config'];

test('tabela de modos segue o plano §5.5', () => {
  assert.deepEqual(Object.keys(MODOS), ['perguntar', 'aceitarEdicoes', 'planejar', 'automatico']);
  assert.equal(MODOS.perguntar.cli, 'manual');
  assert.equal(MODOS.perguntar.initEsperado, 'default');
  assert.equal(MODO_PADRAO_DE_FABRICA, 'automatico');
  assert.equal(MODOS[MODO_PADRAO_DE_FABRICA].cli, 'auto');
  assert.equal(MODOS.automatico.aviso, true);
});

test('cada chave de MODOS gera o --permission-mode esperado', () => {
  for (const [chave, def] of Object.entries(MODOS)) {
    const args = montarArgs({ ...BASE, modo: chave });
    assert.equal(args[args.indexOf('--permission-mode') + 1], def.cli, chave);
    for (const p of PROIBIDOS) assert.ok(!args.includes(p), `${chave} contém ${p}`);
  }
});

test('modo fora da tabela lança erro (sem bypass)', () => {
  for (const ruim of ['bypassPermissions', 'bypass', 'default', 'manual', '__proto__', 'toString', '', null, undefined, 42, {}]) {
    assert.throws(() => montarArgs({ ...BASE, modo: ruim }), /Modo de permissão desconhecido/, String(ruim));
    assert.throws(() => definicaoDoModo(ruim));
  }
});

test('resolução: caso → config → fábrica; valores adulterados são ignorados', () => {
  assert.equal(resolverModo({}), 'automatico');
  assert.equal(resolverModo({ config: { modoPadrao: 'perguntar' } }), 'perguntar');
  const padrao = montarArgs({ ...BASE, modo: resolverModo({ caso: { claude: { modo: null } }, config: {} }) });
  assert.equal(padrao[padrao.indexOf('--permission-mode') + 1], 'auto');
  assert.equal(resolverModo({ config: { modoPadrao: 'automatico' } }), 'automatico');
  assert.equal(resolverModo({ config: { modoPadrao: 'automatico' }, caso: { claude: { modo: 'planejar' } } }), 'planejar');
  assert.equal(resolverModo({ config: { modoPadrao: 'automatico' }, caso: { claude: { modo: null } } }), 'automatico');
  assert.equal(resolverModo({ config: { modoPadrao: 'bypassPermissions' }, caso: { claude: { modo: '--dangerously-skip-permissions' } } }), 'automatico');
});

test('adulterar config.json e caso.json nunca produz bypass nos argumentos', () => {
  const adulterados = ['bypassPermissions', '--dangerously-skip-permissions', 'dontAsk', true, ['auto'], { cli: 'bypassPermissions' }];
  for (const x of adulterados) {
    const modo = resolverModo({ config: { modoPadrao: x, bypass: true, dangerouslySkipPermissions: true }, caso: { claude: { modo: x, bypass: true } } });
    const args = montarArgs({ ...BASE, modo });
    const texto = args.join(' ');
    for (const p of PROIBIDOS) assert.ok(!texto.includes(p), `${JSON.stringify(x)} → ${p}`);
    assert.ok(!/bypass/i.test(texto));
  }
});

test('modoPadrao no config muda o modo sem alterar código', () => {
  for (const chave of Object.keys(MODOS)) {
    const modo = resolverModo({ config: { modoPadrao: chave } });
    assert.equal(modo, chave);
    const args = montarArgs({ ...BASE, modo });
    assert.equal(args[args.indexOf('--permission-mode') + 1], MODOS[chave].cli);
  }
});

test('--append-system-prompt-file só entra quando há contexto; terminal recebe o mesmo', () => {
  const sem = montarArgs({ ...BASE, modo: 'perguntar' });
  assert.ok(!sem.includes('--append-system-prompt-file'));
  const com = montarArgs({ ...BASE, modo: 'perguntar', contextoPath: '/h/s/contexto.md' });
  assert.equal(com[com.indexOf('--append-system-prompt-file') + 1], '/h/s/contexto.md');
  assert.equal(com.indexOf('--mcp-config') > com.indexOf('--append-system-prompt-file'), true);
});
