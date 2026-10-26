'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { tmpDir } = require('./helpers');
const { setup, request } = require('./app-helpers');
const { comandoAbrir, abrirNavegador } = require('../src/abrir-navegador');
const { abrirApp, verificarSaude, portaDoAmbiente } = require('../src/abrir-app');

// ---------------------------------------------------------------- navegador padrão

test('navegador padrão por plataforma, sem modo app nem navegador específico', () => {
  const url = 'http://127.0.0.1:3790/?a=1&b=2';
  assert.deepEqual(comandoAbrir(url, 'win32'), { comando: 'rundll32', args: ['url.dll,FileProtocolHandler', url] });
  assert.deepEqual(comandoAbrir(url, 'darwin'), { comando: 'open', args: [url] });
  assert.deepEqual(comandoAbrir(url, 'linux'), { comando: 'xdg-open', args: [url] });
  for (const p of ['win32', 'darwin', 'linux']) {
    const txt = JSON.stringify(comandoAbrir(url, p));
    assert.ok(!/--app|msedge|chrome|firefox|cmd/i.test(txt), txt);
  }
  assert.throws(() => comandoAbrir('javascript:alert(1)', 'linux'), /http/);
  assert.throws(() => comandoAbrir('não é url', 'linux'), /inválido/);
});

test('abrirNavegador usa o spawn injetado, desacoplado e sem janela, e repassa erros', () => {
  const chamadas = [];
  const filho = { on(ev, fn) { this.erro = fn; }, unref() { this.solto = true; } };
  const spawn = (cmd, args, o) => { chamadas.push({ cmd, args, o }); return filho; };
  let erro = null;
  abrirNavegador('http://127.0.0.1:1/', { plataforma: 'win32', spawn, onError: (e) => { erro = e; } });
  assert.equal(chamadas[0].cmd, 'rundll32');
  assert.deepEqual([chamadas[0].o.detached, chamadas[0].o.windowsHide, chamadas[0].o.stdio], [true, true, 'ignore']);
  assert.ok(filho.solto);
  filho.erro(new Error('ENOENT'));
  assert.equal(erro.message, 'ENOENT');
  abrirNavegador('http://127.0.0.1:1/', { plataforma: 'linux', spawn: () => { throw new Error('x'); }, onError: (e) => { erro = e; } });
  assert.equal(erro.message, 'x');
});

// ---------------------------------------------------------------- wrapadv-abrir

function cenario(t, { respostas, timeoutMs = 1000 }) {
  const dataDir = tmpDir(t);
  const reg = { abertos: [], iniciados: [], erros: [] };
  let n = 0;
  const args = {
    porta: 3790, appDir: '/app', dataDir, env: {},
    verificar: async () => respostas[Math.min(n++, respostas.length - 1)],
    iniciar: (o) => { reg.iniciados.push(o); return reg.filho; },
    abrir: (u) => reg.abertos.push(u),
    erro: (m) => reg.erros.push(m),
    esperar: async () => {}, timeoutMs, intervaloMs: 1,
  };
  let tempo = 0;
  args.agora = () => (tempo += 100);
  return { args, reg };
}

test('abrir: servidor já saudável → só abre o navegador', async (t) => {
  const { args, reg } = cenario(t, { respostas: ['wrapadv'] });
  const r = await abrirApp(args);
  assert.equal(r.estado, 'ja-rodando');
  assert.deepEqual(reg.abertos, ['http://127.0.0.1:3790/']);
  assert.equal(reg.iniciados.length, 0);
});

test('abrir: não está rodando → inicia (log em servidor.log), espera ficar saudável e abre', async (t) => {
  const { args, reg } = cenario(t, { respostas: ['livre', 'livre', 'wrapadv'] });
  const r = await abrirApp(args);
  assert.equal(r.estado, 'iniciado');
  assert.equal(reg.iniciados.length, 1);
  assert.equal(reg.iniciados[0].porta, 3790);
  assert.equal(reg.iniciados[0].logFile, path.join(args.dataDir, 'logs', 'servidor.log'));
  assert.deepEqual(reg.abertos, ['http://127.0.0.1:3790/']);
});

test('abrir: porta ocupada por outro programa → erro claro e nada é iniciado', async (t) => {
  const { args, reg } = cenario(t, { respostas: ['outro'] });
  const r = await abrirApp(args);
  assert.equal(r.estado, 'porta-ocupada');
  assert.match(reg.erros[0], /porta 3790.*outro programa/);
  assert.equal(reg.iniciados.length, 0);
  assert.equal(reg.abertos.length, 0);
});

test('abrir: servidor que não fica pronto → erro depois do prazo; sem prazo infinito', async (t) => {
  const { args, reg } = cenario(t, { respostas: ['livre'], timeoutMs: 1000 });
  const r = await abrirApp(args);
  assert.equal(r.estado, 'falhou');
  assert.match(reg.erros[0], /não ficou pronto.*servidor\.log/);
  assert.equal(reg.abertos.length, 0);
});

test('abrir: sem erro injetado grava no log e abre página local de erro no navegador padrão', async (t) => {
  const { args, reg } = cenario(t, { respostas: ['outro'] });
  delete args.erro;
  await abrirApp(args);
  const log = fs.readFileSync(path.join(args.dataDir, 'logs', 'atalho.log'), 'utf8');
  assert.match(log, /porta 3790/);
  assert.match(fs.readFileSync(path.join(args.dataDir, 'logs', 'erro.html'), 'utf8'), /O WrapAdv não abriu/);
  assert.match(reg.abertos[0], /^file:\/\/.*erro\.html$/);
});

test('porta vem de WRAPADV_PORT; inválida cai no 3790', () => {
  assert.equal(portaDoAmbiente({ WRAPADV_PORT: '4100' }), 4100);
  assert.equal(portaDoAmbiente({ WRAPADV_PORT: 'abc' }), 3790);
  assert.equal(portaDoAmbiente({}), 3790);
});

// ---------------------------------------------------------------- verificarSaude + /api/saude

test('verificarSaude distingue WrapAdv, porta livre e outro programa', async (t) => {
  const { app } = await setup(t);
  assert.equal(await verificarSaude(app.port), 'wrapadv');

  const outro = http.createServer((req, res) => { res.end('{"app":"outro"}'); });
  await new Promise((r) => outro.listen(0, '127.0.0.1', r));
  t.after(() => outro.close());
  assert.equal(await verificarSaude(outro.address().port), 'outro');

  const livre = http.createServer();
  await new Promise((r) => livre.listen(0, '127.0.0.1', r));
  const portaLivre = livre.address().port;
  await new Promise((r) => livre.close(r));
  assert.equal(await verificarSaude(portaLivre), 'livre');
});

test('/api/saude: pública, mínima, sem vazar dados; Host e Origin estranhos recusados', async (t) => {
  const { app } = await setup(t);
  const r = await request(app, 'GET', '/api/saude', { token: null });
  assert.equal(r.status, 200);
  assert.deepEqual(r.json, { app: 'wrapadv', ok: true });
  assert.ok(!r.text.includes(app.token));
  assert.equal(r.headers['cache-control'], 'no-store');
  assert.equal((await request(app, 'GET', '/api/saude', { token: null, host: 'evil.example.com' })).status, 421);
  assert.equal((await request(app, 'GET', '/api/saude', { token: null, headers: { origin: 'https://evil.example.com' } })).status, 403);
  assert.equal((await request(app, 'POST', '/api/saude', { token: null, body: {} })).status, 405);
  assert.equal((await request(app, 'GET', '/api/saude/x', { token: null })).status, 401); // só a rota exata é pública
});

// ---------------------------------------------------------------- /api/atalho

test('/api/atalho: exige token, só aceita a ação (nunca caminhos) e usa o módulo injetado', async (t) => {
  const chamadas = [];
  const atalho = { executar: (acao, o) => { chamadas.push({ acao, o }); return { itens: [{ tipo: 'menu', caminho: '/x/wrapadv.desktop', estado: 'criado' }], avisos: [] }; } };
  const { app } = await setup(t, { appOpts: { atalho } });
  assert.equal((await request(app, 'GET', '/api/atalho', { token: null })).status, 401);
  assert.equal((await request(app, 'POST', '/api/atalho', { token: null, body: { acao: 'criar' } })).status, 401);
  assert.equal((await request(app, 'POST', '/api/atalho', { body: { acao: 'criar' }, headers: { origin: 'https://evil.example.com' } })).status, 403);
  assert.equal((await request(app, 'POST', '/api/atalho', { body: { acao: 'apagar-tudo' } })).status, 400);
  assert.equal((await request(app, 'POST', '/api/atalho', { body: { acao: 'status' } })).status, 400);
  assert.equal(chamadas.length, 0);

  const r = await request(app, 'POST', '/api/atalho', { body: { acao: 'recriar', caminho: '/etc', appDir: '/tmp' } });
  assert.equal(r.status, 200);
  assert.equal(r.json.itens[0].rotulo, 'Menu de aplicativos');
  assert.deepEqual(Object.keys(chamadas[0].o).sort(), ['dataDir', 'env']); // nada vindo do cliente
  assert.equal((await request(app, 'GET', '/api/atalho')).status, 200);
  assert.equal(chamadas[1].acao, 'status');
});

test('/api/atalho: erro do módulo vira mensagem em português (422)', async (t) => {
  const atalho = { executar: () => { throw new Error('O PowerShell não conseguiu mexer nos atalhos: boom'); } };
  const { app } = await setup(t, { appOpts: { atalho } });
  const r = await request(app, 'POST', '/api/atalho', { body: { acao: 'criar' } });
  assert.equal(r.status, 422);
  assert.match(r.json.error, /PowerShell/);
});
