'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const P = require('../artifact/desktop-bridge');
const { gerarHtml } = require('../scripts/build-artifact');

const HTML = path.join(__dirname, '..', 'artifact', 'wrapadv-app.html');
const lf = (s) => s.replace(/\r\n/g, '\n');

function ponteFalsa({ stdout = '', arquivos = {} } = {}) {
  const chamadas = { exec: [], spawn: [], escritas: [] };
  const ponte = {
    fs: {
      readFile: async (p, o) => { assert.equal(o.encoding, 'utf8'); if (!(p in arquivos)) throw new Error('ENOENT ' + p); return arquivos[p]; },
      writeFile: async (p, c) => { arquivos[p] = c; chamadas.escritas.push(p); },
    },
    childProcess: {
      exec: async (cmd, opts) => { chamadas.exec.push({ cmd, opts }); return { stdout: typeof stdout === 'function' ? stdout(cmd) : stdout, stderr: '' }; },
      spawn: (file, args, opts) => { chamadas.spawn.push({ file, args, opts }); return { pid: 1 }; },
    },
  };
  return { ponte, chamadas, arquivos };
}

test('feature-detect: claudeArtifacts, __claudeDesktop e claude.use("desktop")', async () => {
  const { ponte } = ponteFalsa();
  assert.equal((await P.detectarPonte({ claudeArtifacts: ponte })).origem, 'window.claudeArtifacts');
  assert.equal((await P.detectarPonte({ __claudeDesktop: ponte })).origem, 'window.__claudeDesktop');
  const r = await P.detectarPonte({ claude: { use: async (n) => (n === 'desktop' ? ponte : null) } });
  assert.equal(r.origem, "window.claude.use('desktop')");
  assert.equal(r.ponte, ponte);
  assert.deepEqual(r.cap, { readFile: true, writeFile: true, exec: true, spawn: true });
});

test('feature-detect: ignora objetos vazios e devolve null sem ponte', async () => {
  assert.equal(await P.detectarPonte({ claudeArtifacts: {}, __claudeDesktop: { fs: {}, childProcess: { exec: 'x' } }, claude: { complete() {} } }), null);
  assert.equal(await P.detectarPonte({}), null);
  assert.equal(await P.detectarPonte(null), null);
  assert.equal(await P.detectarPonte({ claude: { use() { throw new Error('não'); } } }), null);
  // objeto vazio na primeira candidata não esconde a segunda
  const { ponte } = ponteFalsa();
  assert.equal((await P.detectarPonte({ claudeArtifacts: {}, __claudeDesktop: ponte })).origem, 'window.__claudeDesktop');
});

test('comandos: iniciar WrapAdv em Windows e POSIX', () => {
  const w = P.cmd.iniciarWrapAdv('win32', { pastaWrapAdv: 'C:\\Users\\Fulano de Tal\\wrapadv' });
  assert.deepEqual(w.args, ['bin\\wrapadv.js', '--no-open']);
  assert.equal(w.cwd, 'C:\\Users\\Fulano de Tal\\wrapadv');
  assert.equal(w.copiar, 'cd /d "C:\\Users\\Fulano de Tal\\wrapadv" && node bin\\wrapadv.js --no-open');
  assert.match(w.texto, /^start "WrapAdv" \/D "C:\\Users\\Fulano de Tal\\wrapadv"/);
  const p = P.cmd.iniciarWrapAdv('darwin', { pastaWrapAdv: "/Users/d'avila/wrapadv" });
  assert.equal(p.copiar, "cd '/Users/d'\\''avila/wrapadv' && node bin/wrapadv.js --no-open");
  assert.throws(() => P.cmd.iniciarWrapAdv('linux', {}), /pasta de instalação/);
});

test('comandos: abrir URL conforme o SO', () => {
  assert.equal(P.cmd.abrirNavegador('win32').texto, 'start "" http://127.0.0.1:3790');
  assert.equal(P.cmd.abrirNavegador('darwin').texto, 'open http://127.0.0.1:3790');
  assert.equal(P.cmd.abrirNavegador('linux').texto, 'xdg-open http://127.0.0.1:3790');
  assert.match(P.cmd.verificarServidor('win32').texto, /Invoke-WebRequest/);
  assert.match(P.cmd.verificarServidor('linux').texto, /^curl /);
});

test('comandos: claude no caso sem --settings, prompt tool, hooks nem bypass; com --permission-mode auto', () => {
  for (const so of ['win32', 'darwin', 'linux']) {
    const caso = so === 'win32' ? 'C:\\Escritorio\\Civel\\Cliente A\\Caso 1' : '/home/x/Escritorio/Civel/Cliente A/Caso 1';
    const c = P.cmd.abrirClaude(so, { claudeBin: '' }, caso);
    assert.equal(c.cwd, caso);
    assert.equal(c.arquivo, 'claude');
    assert.deepEqual(c.args, ['--permission-mode', 'auto']);
    for (const t of [c.texto, c.copiar, c.args.join(' ')]) {
      assert.doesNotMatch(t, /--settings|--permission-prompt-tool|hooks|dangerously|bypassPermissions/);
      assert.match(t, /--permission-mode auto/);
    }
  }
  assert.match(P.cmd.abrirClaude('win32', {}, 'C:\\a b').copiar, /^cd \/d "C:\\a b" && claude --permission-mode auto$/);
  assert.equal(P.cmd.abrirClaude('win32', { claudeBin: 'C:\\Program Files\\claude.exe' }, 'C:\\c').arquivo, 'C:\\Program Files\\claude.exe');
  assert.throws(() => P.semBypass(['--dangerously-skip-permissions']), /proibido/);
  assert.throws(() => P.semBypass(['--permission-mode', 'bypassPermissions']), /proibido/);
});

test('fallback sem ponte: nada roda e devolve comandos para copiar', async () => {
  const cfg = { pastaWrapAdv: '/opt/wrapadv' };
  for (const r of [
    await P.iniciarWrapAdv(null, 'linux', cfg),
    await P.abrirClaude(null, 'linux', cfg, '/casos/x'),
    await P.abrirNavegador(null, 'linux'),
    await P.verificarServidor(null, 'linux'),
    await P.listarPasta(null, 'linux', '/casos'),
  ]) {
    assert.equal(r.executado, false);
    assert.ok(r.comandos.length > 0);
    assert.match(r.motivo, /Ponte indisponível/);
  }
  assert.equal((await P.lerArquivo(null, '/x')).executado, false);
  assert.equal((await P.gravarArquivo(null, '/x', 'y')).executado, false);
  const lista = P.comandosParaCopiar('win32', { pastaWrapAdv: 'C:\\w' }, 'C:\\caso');
  assert.equal(lista.length, 3);
  const inst = await P.instalarComoApp({});
  assert.equal(inst.executado, false);
  assert.ok(inst.passos.some((p) => p.includes('Install as app')));
});

test('com ponte: inicia o servidor via spawn quando está parado', async () => {
  const f = ponteFalsa({ stdout: '000' });
  const det = await P.detectarPonte({ claudeArtifacts: f.ponte });
  const r = await P.iniciarWrapAdv(det, 'win32', { pastaWrapAdv: 'C:\\w' });
  assert.equal(r.executado, true);
  assert.equal(f.chamadas.spawn.length, 1);
  assert.deepEqual(f.chamadas.spawn[0].args, ['bin\\wrapadv.js', '--no-open']);
  assert.equal(f.chamadas.spawn[0].opts.cwd, 'C:\\w');
});

test('com ponte: não inicia de novo se já está rodando; usa exec se não há spawn', async () => {
  const f = ponteFalsa({ stdout: '200' });
  const det = await P.detectarPonte({ __claudeDesktop: f.ponte });
  const r = await P.iniciarWrapAdv(det, 'linux', { pastaWrapAdv: '/w' });
  assert.equal(r.jaRodando, true);
  assert.equal(f.chamadas.spawn.length, 0);

  const g = ponteFalsa({ stdout: '' });
  delete g.ponte.childProcess.spawn;
  const d2 = await P.detectarPonte({ __claudeDesktop: g.ponte });
  await P.iniciarWrapAdv(d2, 'linux', { pastaWrapAdv: '/w' });
  assert.match(g.chamadas.exec.at(-1).cmd, /nohup node bin\/wrapadv\.js --no-open/);
});

test('com ponte: abre claude no caso, lista, lê e grava (inclusive no acervo)', async () => {
  const f = ponteFalsa({ stdout: (c) => (c.startsWith('ls') ? 'Caso 1/\nnotas.md\n' : ''), arquivos: { '/acervo/modelo.md': 'antigo' } });
  const det = await P.detectarPonte({ claude: { use: () => f.ponte } });
  const ab = await P.abrirClaude(det, 'linux', {}, '/casos/Caso 1');
  assert.equal(ab.executado, true);
  assert.equal(f.chamadas.exec[0].opts.cwd, '/casos/Caso 1');
  assert.doesNotMatch(f.chamadas.exec[0].cmd, /--settings|--permission-prompt-tool|dangerously/);

  const l = await P.listarPasta(det, 'linux', '/casos');
  assert.deepEqual(l.itens, [{ nome: 'Caso 1', pasta: true }, { nome: 'notas.md', pasta: false }]);

  assert.equal((await P.lerArquivo(det, '/acervo/modelo.md')).conteudo, 'antigo');
  const g = await P.gravarArquivo(det, '/acervo/modelo.md', 'novo');
  assert.equal(g.executado, true);
  assert.equal(f.arquivos['/acervo/modelo.md'], 'novo');
  await assert.rejects(P.lerArquivo(det, '/nao/existe'), /ENOENT/);
});

test('chamar aceita estilo callback (Node) e Promise', async () => {
  const cb = (p, o, done) => setImmediate(() => done(null, 'ok:' + p));
  assert.equal(await P.chamar(cb, null, ['a', {}]), 'ok:a');
  const execCb = (c, o, done) => setImmediate(() => done(null, 'out', 'err'));
  assert.deepEqual(await P.chamar(execCb, null, ['x', {}]), { stdout: 'out', stderr: 'err' });
  await assert.rejects(P.chamar((a, done) => done(new Error('falhou')), null, ['x']), /falhou/);
});

test('detectarSO e juntar', () => {
  assert.equal(P.detectarSO({ process: { platform: 'darwin' } }, {}), 'darwin');
  assert.equal(P.detectarSO(null, { userAgentData: { platform: 'Windows' } }), 'win32');
  assert.equal(P.detectarSO(null, { platform: 'MacIntel' }), 'darwin');
  assert.equal(P.juntar('win32', 'C:\\a\\', 'b/c'), 'C:\\a\\b\\c');
  assert.equal(P.juntar('linux', '/a/', 'b'), '/a/b');
});

test('HTML entregável: existe, é autossuficiente, em PT-BR e em dia com a ponte', () => {
  const html = lf(fs.readFileSync(HTML, 'utf8'));
  assert.match(html, /^<!doctype html>/i);
  assert.match(html, /<html lang="pt-BR">/);
  assert.equal(html, lf(gerarHtml()), 'HTML defasado: rode node scripts/build-artifact.js');
  assert.ok(html.includes(lf(fs.readFileSync(path.join(__dirname, '..', 'artifact', 'desktop-bridge.js'), 'utf8'))));
  assert.doesNotMatch(html, /<script[^>]+src=|<link[^>]+href=|@import|https?:\/\/(?!127\.0\.0\.1)/);
  assert.doesNotMatch(html, /\[PREENCHER\]/);
  for (const t of ['Instalar como app', 'Iniciar WrapAdv', 'não há trava de sigilo nem de somente leitura', 'Ponte com o computador', 'Comandos para copiar']) {
    assert.ok(html.includes(t), t);
  }
  // os scripts embutidos compilam
  for (const m of html.matchAll(/<script>([\s\S]*?)<\/script>/g)) new vm.Script(m[1]);
});
