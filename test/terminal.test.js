'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { planejarTerminal, abrirTerminal, shQuote } = require('../src/terminal');
const { montarArgsTerminal } = require('../src/claude-args');

const args = montarArgsTerminal({ modo: 'perguntar', sessionId: '11111111-1111-4111-8111-111111111111', settingsPath: '/h/settings-terminal.json', addDirs: ['/r/ficha', '/r/ESTILO'], retomar: true });

test('argumentos do terminal: mesmo modo, setting-sources e settings; sem bypass', () => {
  assert.deepEqual(args.slice(0, 6), ['--permission-mode', 'manual', '--setting-sources', 'user', '--settings', '/h/settings-terminal.json']);
  assert.ok(args.includes('--resume'));
  assert.ok(!args.join(' ').match(/bypass|dangerously/i));
  assert.throws(() => montarArgsTerminal({ modo: 'bypassPermissions', settingsPath: 'x' }), /desconhecido/);
});

test('Windows: wt.exe com lista de argumentos; sem wt, cmd start com citação; texto para copiar', () => {
  const cwd = 'C:\\Users\\Fulano de Tal\\Escritório\\caso';
  const bin = 'C:\\Users\\Fulano\\AppData\\Roaming\\npm\\claude.cmd';
  const comWt = planejarTerminal({ plataforma: 'win32', bin, args, cwd, achar: (n) => (n === 'wt.exe' ? 'C:\\wt.exe' : null) });
  assert.equal(comWt.spawn.command, 'C:\\wt.exe');
  assert.deepEqual(comWt.spawn.args.slice(0, 3), ['-d', cwd, bin]);
  assert.ok(Array.isArray(comWt.spawn.args));
  const semWt = planejarTerminal({ plataforma: 'win32', bin, args, cwd, achar: () => null });
  assert.equal(semWt.spawn.command, 'cmd.exe');
  assert.match(semWt.spawn.args[0], /^\/c start "" \/D "C:\\Users\\Fulano de Tal\\Escritório\\caso" /);
  assert.equal(semWt.spawn.options.windowsVerbatimArguments, true);
  assert.match(semWt.copiar, /^cd \/d "C:\\Users\\Fulano de Tal\\Escritório\\caso" && /);
});

test('macOS: osascript recebe o comando em argv (nunca interpolado no script)', () => {
  const p = planejarTerminal({ plataforma: 'darwin', bin: '/usr/local/bin/claude', args, cwd: "/Users/f/Meu Escritório/caso 'x'" });
  assert.equal(p.spawn.command, 'osascript');
  const i = p.spawn.args.indexOf('--');
  assert.ok(i > 0);
  assert.ok(p.spawn.args.slice(0, i).every((a) => !a.includes('Meu Escritório')));
  assert.match(p.spawn.args[i + 1], /^cd '\/Users\/f\/Meu Escritório\/caso '\\''x'\\''' && '\/usr\/local\/bin\/claude'/);
});

test('Linux: gnome-terminal, konsole, xterm; sem nenhum devolve só o comando para copiar', () => {
  const base = { plataforma: 'linux', bin: '/usr/bin/claude', args, cwd: '/home/f/caso' };
  const g = planejarTerminal({ ...base, achar: (n) => (n === 'gnome-terminal' ? '/usr/bin/gnome-terminal' : null) });
  assert.deepEqual(g.spawn.args.slice(0, 3), ['--working-directory=/home/f/caso', '--', '/usr/bin/claude']);
  const k = planejarTerminal({ ...base, achar: (n) => (n === 'konsole' ? '/usr/bin/konsole' : null) });
  assert.deepEqual(k.spawn.args.slice(0, 4), ['--workdir', '/home/f/caso', '-e', '/usr/bin/claude']);
  const x = planejarTerminal({ ...base, achar: (n) => (n === 'xterm' ? '/usr/bin/xterm' : null) });
  assert.equal(x.spawn.options.cwd, '/home/f/caso');
  const nada = planejarTerminal({ ...base, achar: () => null });
  assert.equal(nada.spawn, null);
  assert.match(nada.copiar, /^cd '\/home\/f\/caso' && '\/usr\/bin\/claude' '--permission-mode' 'manual'/);
  assert.equal(shQuote("a'b"), "'a'\\''b'");
});

test('abrirTerminal: usa spawn injetado; falha → devolve o comando para copiar (nada é aberto)', async () => {
  const chamadas = [];
  const ok = await abrirTerminal({ plataforma: 'linux', bin: '/b/claude', args, cwd: '/c', achar: () => '/usr/bin/xterm' }, {
    spawnFn: (cmd, a, o) => { chamadas.push([cmd, a, o]); const e = new EventEmitter(); e.unref = () => {}; setImmediate(() => e.emit('spawn')); return e; },
  });
  assert.equal(ok.aberto, true);
  assert.equal(chamadas[0][0], '/usr/bin/xterm');
  assert.equal(chamadas[0][2].detached, true);
  const falha = await abrirTerminal({ plataforma: 'linux', bin: '/b/claude', args, cwd: '/c', achar: () => '/usr/bin/xterm' }, {
    spawnFn: () => { const e = new EventEmitter(); setImmediate(() => e.emit('error', new Error('ENOENT'))); return e; },
  });
  assert.equal(falha.aberto, false);
  assert.match(falha.copiar, /claude/);
  const sem = await abrirTerminal({ plataforma: 'linux', bin: '/b/claude', args, cwd: '/c', achar: () => null });
  assert.equal(sem.aberto, false);
});
