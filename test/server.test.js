'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { setup, request } = require('./app-helpers');
const { defaultDataDir } = require('../src/store');
const { hashArvore, tmpDir, cnjValido } = require('./helpers');
const { validarClaudeBin } = require('../src/server');

test('aceite 10: página com CSP e token; só 127.0.0.1; sem token, Host ou Origin estranhos → recusado', async (t) => {
  const { app } = await setup(t);
  assert.equal(app.server.address().address, '127.0.0.1');
  const res = await request(app, 'GET', '/', { token: null });
  assert.equal(res.status, 200);
  assert.match(res.headers['content-security-policy'], /default-src 'self'/);
  assert.equal(res.headers['x-frame-options'], 'DENY');
  assert.equal(/name="wrapadv-token" content="([0-9a-f]+)"/.exec(res.text)[1], app.token);

  assert.equal((await request(app, 'GET', '/api/status', { token: null })).status, 401);
  assert.equal((await request(app, 'GET', '/api/status', { token: 'errado' })).status, 401);
  assert.equal((await request(app, 'GET', '/api/status?cli=0')).status, 200);
  // token na query só vale no SSE
  assert.equal((await request(app, 'GET', `/api/status?cli=0&token=${app.token}`, { token: null })).status, 401);
  // Host estranho (DNS rebinding)
  assert.equal((await request(app, 'GET', '/api/status?cli=0', { host: 'evil.example.com' })).status, 421);
  assert.equal((await request(app, 'GET', '/api/status?cli=0', { host: `127.0.0.1:${app.port + 1}` })).status, 421);
  assert.equal((await request(app, 'GET', '/', { host: 'evil.example.com', token: null })).status, 421);
  // Origin estranho
  assert.equal((await request(app, 'GET', '/api/status?cli=0', { headers: { origin: 'https://evil.example.com' } })).status, 403);
  assert.equal((await request(app, 'POST', '/api/config', { body: {}, headers: { origin: 'null' } })).status, 403);
  assert.equal((await request(app, 'GET', '/api/status?cli=0', { headers: { origin: `http://localhost:${app.port}` } })).status, 200);
  // rotas internas não aceitam Origin nem token comum
  assert.equal((await request(app, 'POST', '/api/interno/permissao', { body: {}, headers: { origin: `http://127.0.0.1:${app.port}` } })).status, 403);
  assert.equal((await request(app, 'POST', '/api/interno/permissao', { body: { runId: 'x' }, token: null })).status, 403);
  assert.equal((await request(app, 'POST', '/api/interno/sessao-carregada', { body: { runId: 'x' }, token: null, headers: { 'x-wrapadv-run-token': 'y' } })).status, 403);
  assert.equal((await request(app, 'GET', '/api/interno/permissao', { token: null })).status, 405);
  // JSON obrigatório
  const raw = await new Promise((resolve) => {
    const r = http.request({ host: '127.0.0.1', port: app.port, method: 'PUT', path: '/api/config', headers: { 'x-wrapadv-token': app.token, 'content-type': 'text/plain' } }, (rs) => { rs.resume(); resolve(rs.statusCode); });
    r.end('x');
  });
  assert.equal(raw, 415);
  assert.equal((await request(app, 'GET', '/..%2f..%2fetc/passwd', { token: null })).status, 404);
  assert.equal((await request(app, 'GET', '/vendor/fonts/newsreader-400.woff2', { token: null })).status, 200);
});

test('WRAPADV_HOME sobrescreve o diretório de dados; padrão é ~/.wrapadv', () => {
  assert.equal(defaultDataDir({ WRAPADV_HOME: path.resolve('/tmp/x-wrapadv') }), path.resolve('/tmp/x-wrapadv'));
  assert.equal(path.basename(defaultDataDir({})), '.wrapadv');
});

test('status: CLI, login, modo padrão e aviso de treinamento (não bloqueia)', async (t) => {
  const { app } = await setup(t);
  const s = (await request(app, 'GET', '/api/status')).json;
  assert.equal(s.app.nome, 'WrapAdv');
  assert.equal(s.cli.versao, '2.1.309');
  assert.equal(s.cli.versaoOk, true);
  assert.equal(s.cli.loggedIn, true);
  assert.match(s.cli.projectsDirectory, /projects$/);
  assert.equal(s.modoPadrao, 'automatico');
  assert.deepEqual(s.modos.map((m) => m.chave), ['perguntar', 'aceitarEdicoes', 'planejar', 'automatico']);
  assert.equal(s.avisoTreinamento.bloqueia, false);
  assert.match(s.avisoTreinamento.texto, /treinamento/);
  assert.equal(s.raiz.definida, true);
});

test('status: sem login e versão antiga', async (t) => {
  const a = await setup(t, { env: { FAKE_CLAUDE_LOGGED: '0' } });
  const s = (await request(a.app, 'GET', '/api/status')).json;
  assert.equal(s.cli.loggedIn, false);
  assert.match(s.cli.erro, /Entre na sua conta/);
  const b = await setup(t, { env: { FAKE_CLAUDE_VERSION: '2.0.1' } });
  const sb = (await request(b.app, 'GET', '/api/status')).json;
  assert.equal(sb.cli.versaoOk, false);
  assert.match(sb.cli.erro, /2\.1\.309/);
});

test('config: modoPadrao validado contra MODOS; claudeBin restrito a claude/claude.exe/claude.cmd existentes', async (t) => {
  const { app, base } = await setup(t);
  assert.equal((await request(app, 'PUT', '/api/config', { body: { modoPadrao: 'bypassPermissions' } })).status, 400);
  assert.equal((await request(app, 'PUT', '/api/config', { body: { modoPadrao: '__proto__' } })).status, 400);
  const ok = await request(app, 'PUT', '/api/config', { body: { modoPadrao: 'aceitarEdicoes' } });
  assert.equal(ok.json.modoPadraoEfetivo, 'aceitarEdicoes');
  assert.equal((await request(app, 'GET', '/api/config')).json.modoPadrao, 'aceitarEdicoes');
  assert.equal((await request(app, 'PUT', '/api/config', { body: { modoPadrao: null } })).json.modoPadraoEfetivo, 'automatico');
  // persistido em config.json
  assert.equal(JSON.parse(fs.readFileSync(path.join(app.store.dataDir, 'config.json'), 'utf8')).modoPadrao, null);

  assert.equal((await request(app, 'PUT', '/api/config', { body: { claudeBin: '/bin/sh' } })).status, 400);
  assert.equal((await request(app, 'PUT', '/api/config', { body: { claudeBin: path.join(base, 'claude') } })).status, 400); // não existe
  const shim = path.join(base, process.platform === 'win32' ? 'claude.cmd' : 'claude');
  fs.writeFileSync(shim, '#!/bin/sh\nexit 0\n', { mode: 0o755 });
  const r = await request(app, 'PUT', '/api/config', { body: { claudeBin: shim } });
  assert.equal(r.status, 200);
  assert.equal(r.json.claudeBin, shim);
  assert.throws(() => validarClaudeBin('C:\\Windows\\System32\\cmd.exe', {}), /deve se chamar/);
  assert.equal(validarClaudeBin('', {}), '');
});

test('raiz: criar, escolher pasta com arquivos pede "adotar", adotar não grava nada', async (t) => {
  const { app } = await setup(t);
  const dir = tmpDir(t);
  const existente = path.join(dir, 'Meus Clientes');
  fs.mkdirSync(path.join(existente, 'Fulano'), { recursive: true });
  fs.writeFileSync(path.join(existente, 'Fulano', 'a.txt'), 'x');
  const r1 = await request(app, 'POST', '/api/raiz', { body: { acao: 'escolher', caminho: existente } });
  assert.equal(r1.status, 400);
  assert.equal(r1.json.codigo, 'usar-adotar');
  assert.equal((await request(app, 'POST', '/api/raiz', { body: { acao: 'criar', caminho: existente } })).status, 400);
  const antes = hashArvore(existente);
  const r2 = await request(app, 'POST', '/api/raiz', { body: { acao: 'adotar', caminho: existente } });
  assert.equal(r2.status, 200);
  assert.deepEqual(hashArvore(existente), antes);
  assert.equal(app.store.getConfig().raiz, existente);
  assert.equal((await request(app, 'POST', '/api/raiz', { body: { acao: 'criar', caminho: 'relativo/x' } })).status, 400);
  assert.equal((await request(app, 'POST', '/api/raiz', { body: { acao: 'criar', caminho: app.store.dataDir } })).status, 400);
  assert.equal((await request(app, 'POST', '/api/raiz', { body: { acao: 'foo', caminho: existente } })).status, 400);
  // nuvem
  const n = (await request(app, 'GET', `/api/nuvem?caminho=${encodeURIComponent('C:\\Users\\F\\OneDrive\\Casos')}`)).json;
  assert.equal(n.servico, 'OneDrive');
});

test('API do escritório: CNJ errado é recusado, árvore, cliente com "Também em", modo do caso', async (t) => {
  const { app, fulano, casoA } = await setup(t);
  const ruim = await request(app, 'POST', '/api/casos', { body: { clienteId: fulano.id, area: 'trabalhista', assunto: 'x', numeroCnj: '0001234-00.2024.5.12.0001' } });
  assert.equal(ruim.status, 400);
  assert.match(ruim.json.error, /Dígito verificador/);
  assert.equal((await request(app, 'GET', `/api/cnj?numero=${cnjValido()}`)).json.valido, true);
  assert.equal((await request(app, 'GET', '/api/cnj?numero=123')).json.valido, false);

  const civel = await request(app, 'POST', '/api/clientes', { body: { tipo: 'PF', nome: 'Fulano de Tal', areas: ['civel'] } });
  assert.equal(civel.json.id, fulano.id);
  await request(app, 'POST', '/api/casos', { body: { clienteId: fulano.id, area: 'civel', assunto: 'Cobrança de aluguel' } });
  const cli = (await request(app, 'GET', `/api/clientes/${fulano.id}`)).json;
  assert.equal(cli.documentoMascarado, '***.456.***-**');
  assert.ok(!JSON.stringify(cli).includes('123.456.789-09'));
  assert.equal(cli.casos.length, 2);
  const caso = (await request(app, 'GET', `/api/casos/${casoA.id}`)).json;
  assert.equal(caso.tambemEm, 'Também em: Cível (1)');
  assert.equal(caso.modo.efetivo, 'automatico');
  const area = (await request(app, 'GET', '/api/areas/trabalhista')).json;
  assert.equal(area.casos, 2);
  const arv = (await request(app, 'GET', '/api/arvore')).json;
  assert.ok(arv.areas.find((a) => a.id === 'trabalhista').clientes.length >= 2);

  const m = await request(app, 'PUT', `/api/casos/${casoA.id}/modo`, { body: { modo: 'planejar' } });
  assert.equal(m.json.modo.efetivo, 'planejar');
  assert.equal(JSON.parse(fs.readFileSync(path.join(casoA.caminho, 'caso.json'), 'utf8')).claude.modo, 'planejar');
  assert.equal((await request(app, 'PUT', `/api/casos/${casoA.id}/modo`, { body: { modo: 'bypassPermissions' } })).status, 400);
  assert.equal((await request(app, 'PUT', `/api/casos/${casoA.id}/modo`, { body: { modo: null } })).json.modo.efetivo, 'automatico');
  assert.equal((await request(app, 'GET', '/api/casos/nao-existe')).status, 404);
});

test('catalogar: adotar no lugar pela API (casos fora da raiz entram no índice)', async (t) => {
  const { app } = await setup(t);
  const fora = path.join(tmpDir(t), 'Clientes', 'Ciclano', 'Execução 1');
  fs.mkdirSync(fora, { recursive: true });
  fs.writeFileSync(path.join(fora, 'a.txt'), 'x');
  const antes = hashArvore(path.dirname(path.dirname(fora)));
  const r = await request(app, 'POST', '/api/catalogar/adotar', { body: { caminho: fora, area: 'civel', cliente: { tipo: 'PF', nome: 'Ciclano' }, titulo: 'Execução Ciclano' } });
  assert.equal(r.status, 200);
  assert.equal(r.json.adotado, true);
  assert.deepEqual(r.json.escritos.sort(), ['caso.json', 'cliente.json']);
  const depois = hashArvore(path.dirname(path.dirname(fora)));
  assert.deepEqual(Object.keys(depois).filter((k) => !(k in antes)).sort(), ['Ciclano/Execução 1/caso.json', 'Ciclano/cliente.json']);
  assert.equal(r.json.foraDaRaiz, true);
  assert.ok(app.store.getConfig().adotados.includes(fora));
  assert.equal((await request(app, 'POST', '/api/catalogar/adotar', { body: { caminho: fora, area: 'civel' } })).status, 409);
  assert.equal((await request(app, 'GET', `/api/casos/${r.json.id}`)).status, 200);
});
