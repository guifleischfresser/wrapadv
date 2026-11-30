'use strict';
// Modo demo de ponta a ponta: ligar e desligar, raiz, rotas bloqueadas, conteúdo fictício e o Claude
// falso com hooks de verdade. O demo só pode apertar as regras, e nunca grava nas pastas mapeadas.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createApp } = require('../src/server');
const { request, openStream, setup, readLog, FAKE_BIN } = require('./app-helpers');
const { classificar, contextoDeEnv } = require('../src/permissoes/politica');
const { gerarSettings, gerarSettingsValidado, validarSettings, NEGADAS_NO_DEMO } = require('../src/permissoes/settings');
const { tmpDir, hashArvore } = require('./helpers');

function pastaFicticia(t) {
  const raiz = path.join(tmpDir(t), 'WrapAdv-demo');
  fs.mkdirSync(path.join(raiz, 'Ação de Cobrança', 'documentos'), { recursive: true });
  fs.writeFileSync(path.join(raiz, 'Ação de Cobrança', 'DOSSIE.md'), 'CONTEUDO-REAL-NAO-LER');
  fs.writeFileSync(path.join(raiz, 'Ação de Cobrança', 'PRAZOS.md'), '| 01/01/2000 | CONTEUDO-REAL-NAO-LER | x | y |\n');
  fs.writeFileSync(path.join(raiz, 'Ação de Cobrança', 'CLAUDE.md'), 'CONTEUDO-REAL-NAO-LER');
  fs.writeFileSync(path.join(raiz, 'Ação de Cobrança', 'documentos', 'real.txt'), 'CONTEUDO-REAL-NAO-LER');
  fs.mkdirSync(path.join(raiz, 'Divórcio Fictício'));
  fs.writeFileSync(path.join(raiz, 'CLAUDE.md'), 'CONTEUDO-REAL-NAO-LER');
  fs.writeFileSync(path.join(raiz, 'solto.txt'), 'CONTEUDO-REAL-NAO-LER');
  return raiz;
}

async function subir(t, { env = {}, comRaiz = true, sinalTimeoutMs = 1500 } = {}) {
  const base = tmpDir(t);
  const logFile = path.join(base, 'fake.log');
  const appEnv = { ...process.env, CLAUDE_BIN: FAKE_BIN, FAKE_CLAUDE_LOG: logFile, FAKE_CLAUDE_STATE: path.join(base, 'estado'), FAKE_CLAUDE_PROJECTS: path.join(base, 'projects'), WRAPADV_DEMO: '', ...env };
  const dataDir = path.join(base, 'dados');
  const app = createApp({ dataDir, env: appEnv, storeDebounceMs: 0, sinalTimeoutMs });
  await app.listen(0);
  t.after(() => app.close());
  const req = (m, u, o) => request(app, m, u, o);
  const raiz = pastaFicticia(t);
  if (comRaiz) {
    assert.equal((await req('PUT', '/api/demo', { body: { ativo: true } })).status, 200);
    assert.equal((await req('POST', '/api/demo/raiz', { body: { caminho: raiz } })).status, 200);
  }
  return { app, req, raiz, dataDir, logFile };
}

/** Roda um turno no Claude falso e responde os cartões. */
async function turno(s, conversaId, texto, cartoes = () => 'nao') {
  const stream = openStream(s.app, conversaId);
  const antes = s.app.store.getEntries(conversaId).filter((e) => e.kind === 'run_end').length;
  try {
    const r = await s.req('POST', `/api/conversas/${conversaId}/mensagens`, { body: { texto } });
    assert.equal(r.status, 200, r.text);
    const vistos = [];
    const feitos = new Set();
    const inicio = Date.now();
    for (;;) {
      const entries = s.app.store.getEntries(conversaId);
      for (const e of entries.filter((x) => x.kind === 'permission' && x.status === 'pending' && !feitos.has(x.permId))) {
        feitos.add(e.permId);
        vistos.push(e);
        await s.req('POST', `/api/cartoes/${e.permId}`, { body: { escolha: cartoes(e) } });
      }
      if (entries.filter((x) => x.kind === 'run_end').length > antes) return { cartoes: vistos, entries };
      if (Date.now() - inicio > 20000) throw new Error('turno não terminou');
      await new Promise((res) => setTimeout(res, 25));
    }
  } finally {
    stream.close();
  }
}

const casoPorTitulo = async (s, titulo) => (await s.req('GET', '/api/indice')).json.casos.find((c) => c.titulo === titulo);
async function abrirConversa(s, caso) {
  const r = await s.req('POST', `/api/casos/${caso.id}/conversas`, { body: { confirmarClaudeDemo: true } });
  assert.equal(r.status, 200, r.text);
  return r.json;
}

// ---------- ligar, desligar e persistir ----------
test('desligado por padrão: o status e o índice seguem o fluxo de advogado', async (t) => {
  const s = await subir(t, { comRaiz: false });
  const st = (await s.req('GET', '/api/status?cli=0')).json;
  assert.deepEqual(st.demo, { ativo: false, forcadoPorAmbiente: false, preferencia: false, raiz: null });
  assert.equal((await s.req('GET', '/api/indice')).json.demo, undefined);
});

test('liga e desliga pela API, com persistência em config.json e sem perder a raiz do advogado', async (t) => {
  const { app, raiz: raizAdvogado, req } = await setup(t, { env: { WRAPADV_DEMO: '' } });
  const demoRaiz = pastaFicticia(t);
  assert.equal((await req('PUT', '/api/demo', { body: { ativo: 'sim' } })).status, 400);
  assert.equal((await req('POST', '/api/demo/raiz', { body: { caminho: demoRaiz } })).status, 409);
  assert.equal((await req('PUT', '/api/demo', { body: { ativo: true } })).json.ativo, true);
  assert.equal((await req('POST', '/api/demo/raiz', { body: { caminho: demoRaiz } })).status, 200);
  const cfg = JSON.parse(fs.readFileSync(path.join(app.store.dataDir, 'config.json'), 'utf8'));
  assert.equal(cfg.modoDemo, true);
  assert.equal(cfg.demoRaiz, demoRaiz);
  assert.equal(cfg.raiz, raizAdvogado);
  assert.deepEqual((await req('GET', '/api/indice')).json.casos.map((c) => c.titulo), ['Ação de Cobrança', 'Divórcio Fictício']);
  // desligado: volta o escritório do advogado, com os casos dele
  assert.equal((await req('PUT', '/api/demo', { body: { ativo: false } })).json.ativo, false);
  const ind = (await req('GET', '/api/indice')).json;
  assert.equal(ind.raiz, raizAdvogado);
  assert.equal(ind.casos.length, 2);
  assert.ok(ind.casos.every((c) => !c.demo));
});

test('a preferência salva em config.json vale ao reabrir; valor que não é true não liga', async (t) => {
  const base = tmpDir(t);
  const raiz = pastaFicticia(t);
  fs.writeFileSync(path.join(base, 'config.json'), JSON.stringify({ modoDemo: true, demoRaiz: raiz }));
  const a = createApp({ dataDir: base, env: { WRAPADV_DEMO: '' } });
  await a.listen(0);
  assert.equal(a.getIndice().casos.length, 2);
  await a.close();
  fs.writeFileSync(path.join(base, 'config.json'), JSON.stringify({ modoDemo: 'true', demoRaiz: raiz }));
  const b = createApp({ dataDir: base, env: { WRAPADV_DEMO: '' } });
  await b.listen(0);
  t.after(() => b.close());
  assert.equal((await request(b, 'GET', '/api/demo')).json.ativo, false);
  assert.equal(b.getIndice().casos.length, 0);
});

test('WRAPADV_DEMO=1 força o demo, e a UI não consegue desligar', async (t) => {
  const s = await subir(t, { comRaiz: false, env: { WRAPADV_DEMO: '1' } });
  const d = (await s.req('GET', '/api/demo')).json;
  assert.equal(d.ativo, true);
  assert.equal(d.forcadoPorAmbiente, true);
  const r = await s.req('PUT', '/api/demo', { body: { ativo: false } });
  assert.equal(r.status, 409);
  assert.match(r.json.error, /WRAPADV_DEMO/);
  // A variável não vira preferência salva.
  assert.equal(s.app.store.getConfig().modoDemo, false);
});

test('WRAPADV_DEMO diferente de 1 não força nada', async (t) => {
  for (const v of ['0', 'true', '']) {
    const s = await subir(t, { comRaiz: false, env: { WRAPADV_DEMO: v } });
    assert.equal((await s.req('GET', '/api/demo')).json.ativo, false, v);
  }
});

// ---------- escolher a raiz ----------
test('escolher a raiz: erros claros, sem salvar o caminho ruim', async (t) => {
  const s = await subir(t, { comRaiz: false, env: { WRAPADV_DEMO: '1' } });
  const tenta = (caminho) => s.req('POST', '/api/demo/raiz', { body: { caminho } });
  assert.equal((await tenta('')).status, 400);
  assert.equal((await tenta('relativo/pasta')).status, 400);
  assert.equal((await tenta(path.parse(process.cwd()).root)).status, 400);
  assert.equal((await tenta(s.dataDir)).status, 400);
  const inexistente = await tenta(path.join(s.raiz, 'nao-existe'));
  assert.equal(inexistente.status, 404);
  assert.equal(inexistente.json.codigo, 'nao-encontrada');
  assert.equal((await tenta(path.join(s.raiz, 'solto.txt'))).status, 400);
  assert.equal(s.app.store.getConfig().demoRaiz, null);
  assert.equal((await tenta(s.raiz)).status, 200);
  const d = (await s.req('GET', '/api/demo')).json;
  assert.equal(d.raiz, s.raiz);
  assert.equal(d.casos, 2);
  assert.equal(d.arquivosSoltos, 2);
});

test('permissão negada ao escolher a raiz: 403, mensagem clara e o servidor continua de pé', { skip: process.platform === 'win32' || process.getuid() === 0 }, async (t) => {
  const s = await subir(t, { comRaiz: false, env: { WRAPADV_DEMO: '1' } });
  const trancada = path.join(tmpDir(t), 'trancada');
  fs.mkdirSync(trancada, { mode: 0o000 });
  try {
    const r = await s.req('POST', '/api/demo/raiz', { body: { caminho: trancada } });
    assert.equal(r.status, 403);
    assert.match(r.json.error, /Sem permissão/);
    assert.equal((await s.req('GET', '/api/saude')).status, 200);
  } finally {
    fs.chmodSync(trancada, 0o700);
  }
});

test('a raiz perde a permissão depois de escolhida: o índice traz o erro, sem derrubar nada', { skip: process.platform === 'win32' || process.getuid() === 0 }, async (t) => {
  const s = await subir(t);
  fs.chmodSync(s.raiz, 0o000);
  try {
    const r = await s.req('POST', '/api/indice/atualizar', { body: {} });
    assert.equal(r.status, 200);
    assert.equal(r.json.demo.erro.codigo, 'permissao');
    assert.deepEqual(r.json.casos, []);
  } finally {
    fs.chmodSync(s.raiz, 0o700);
  }
});

// ---------- nada é gravado nem lido ----------
test('toda a navegação do demo deixa a pasta intacta e não devolve conteúdo real', async (t) => {
  const s = await subir(t);
  const antes = hashArvore(s.raiz);
  const caso = await casoPorTitulo(s, 'Ação de Cobrança');
  const respostas = [];
  for (const u of ['/api/status?cli=0', '/api/config', '/api/demo', '/api/indice', '/api/arvore', '/api/areas', '/api/areas/outros', `/api/casos/${caso.id}`, `/api/casos/${caso.id}/arquivos`, `/api/casos/${caso.id}/resumo`, `/api/casos/${caso.id}/conversas`, '/api/catalogar/candidatos']) {
    const r = await s.req('GET', u);
    assert.equal(r.status, 200, u);
    respostas.push(r.text);
  }
  assert.equal((await s.req('POST', '/api/indice/atualizar', { body: {} })).status, 200);
  assert.ok(!respostas.join('').includes('CONTEUDO-REAL-NAO-LER'));
  assert.deepEqual(hashArvore(s.raiz), antes);

  const resumo = (await s.req('GET', `/api/casos/${caso.id}/resumo`)).json;
  assert.match(resumo.dossie, /Conteúdo fictício/);
  assert.match(resumo.prazos[0].origem, /inventado/);
  const arq = (await s.req('GET', `/api/casos/${caso.id}/arquivos`)).json;
  assert.ok(arq.flatMap((p) => p.itens).every((i) => /exemplo/.test(i.nome)));
  assert.ok(!JSON.stringify(arq).includes('real.txt'));
});

test('rotas que gravam nas pastas recusam com 409 no demo e nada muda', async (t) => {
  const s = await subir(t);
  const antes = hashArvore(s.raiz);
  const caso = await casoPorTitulo(s, 'Ação de Cobrança');
  const nova = path.join(path.dirname(s.raiz), 'criada-pelo-teste');
  const chamadas = [
    ['POST', '/api/raiz', { acao: 'criar', caminho: nova }],
    ['POST', '/api/raiz', { acao: 'escolher', caminho: s.raiz }],
    ['POST', '/api/raiz', { acao: 'adotar', caminho: s.raiz }],
    ['POST', '/api/raiz/preparar', {}],
    ['POST', '/api/clientes', { tipo: 'PF', nome: 'Fulano', areas: ['civel'] }],
    ['POST', '/api/casos', { clienteId: 'x', area: 'civel', assunto: 'y' }],
    ['PUT', `/api/casos/${caso.id}/modo`, { modo: 'automatico' }],
    ['POST', `/api/casos/${caso.id}/claude-md`, {}],
    ['POST', '/api/catalogar/adotar', { caminho: caso.caminho, area: 'civel', cliente: { tipo: 'PF', nome: 'Fulano' } }],
    ['POST', '/api/catalogar/ignorar', { caminho: caso.caminho }],
  ];
  for (const [m, u, body] of chamadas) {
    const r = await s.req(m, u, { body });
    assert.equal(r.status, 409, `${m} ${u}`);
    assert.equal(r.json.codigo, 'modo-demo', `${m} ${u}`);
  }
  assert.deepEqual(hashArvore(s.raiz), antes);
  assert.equal(fs.existsSync(nova), false);
});

test('fora do demo as rotas de escrita continuam funcionando', async (t) => {
  const { req } = await setup(t, { env: { WRAPADV_DEMO: '' } });
  assert.equal((await req('POST', '/api/clientes', { body: { tipo: 'PF', nome: 'Ciclano', areas: ['civel'] } })).status, 200);
});

// ---------- só UI por padrão; Claude com confirmação ----------
test('sem confirmação não há conversa nem processo do Claude', async (t) => {
  const s = await subir(t);
  const caso = await casoPorTitulo(s, 'Ação de Cobrança');
  const r = await s.req('POST', `/api/casos/${caso.id}/conversas`, { body: {} });
  assert.equal(r.status, 409);
  assert.equal(r.json.codigo, 'confirmar-claude-demo');
  assert.deepEqual((await s.req('GET', `/api/casos/${caso.id}/conversas`)).json, []);
  assert.deepEqual(readLog(s.logFile), []);
});

test('Claude com confirmação: cwd na subpasta, regras do demo e contexto sem conteúdo real', async (t) => {
  const s = await subir(t);
  const antes = hashArvore(s.raiz);
  const caso = await casoPorTitulo(s, 'Ação de Cobrança');
  const conversa = await abrirConversa(s, caso);
  await turno(s, conversa.id, 'oi');
  const execucao = readLog(s.logFile).find((l) => l.args && l.args.includes('-p'));
  assert.equal(fs.realpathSync(execucao.cwd), fs.realpathSync(caso.caminho));
  assert.equal(execucao.args[execucao.args.indexOf('--permission-mode') + 1], 'manual');
  assert.ok(!execucao.args.includes('--dangerously-skip-permissions'));
  assert.ok(!JSON.stringify(execucao.args).includes('bypass'));
  assert.ok(!execucao.args.includes('--add-dir'));

  const dir = s.app.store.sessaoDir(caso.id, conversa.id);
  const settings = JSON.parse(fs.readFileSync(path.join(dir, 'settings.json'), 'utf8'));
  for (const f of NEGADAS_NO_DEMO) assert.ok(settings.permissions.deny.includes(f), f);
  assert.equal(settings.env.WRAPADV_DEMO, '1');
  const contexto = fs.readFileSync(path.join(dir, 'contexto.md'), 'utf8');
  assert.match(contexto, /Modo demo/);
  assert.ok(!contexto.includes('CONTEUDO-REAL-NAO-LER'));
  assert.deepEqual(hashArvore(s.raiz), antes);
});

test('demo com acervo configurado: o acervo não vai ao Claude (sem --add-dir, allow, env nem contexto)', async (t) => {
  const acervo = path.join(tmpDir(t), 'Acervo');
  fs.mkdirSync(acervo);
  const s = await subir(t, { env: { WRAPADV_ACERVO: acervo } });
  const caso = await casoPorTitulo(s, 'Ação de Cobrança');
  const conversa = await abrirConversa(s, caso);
  await turno(s, conversa.id, 'oi');
  const execucao = readLog(s.logFile).find((l) => l.args && l.args.includes('-p'));
  assert.ok(!execucao.args.includes('--add-dir'));
  const dir = s.app.store.sessaoDir(caso.id, conversa.id);
  const settings = JSON.parse(fs.readFileSync(path.join(dir, 'settings.json'), 'utf8'));
  assert.equal(settings.env.WRAPADV_ACERVO, undefined);
  assert.ok(!settings.permissions.allow.some((r) => r.includes('Acervo')));
  assert.ok(!fs.readFileSync(path.join(dir, 'contexto.md'), 'utf8').includes(acervo));
  assert.deepEqual(fs.readdirSync(acervo), []);
});

test('o modo padrão do advogado não vale no demo, nem o automático', async (t) => {
  const s = await subir(t);
  await s.req('PUT', '/api/config', { body: { modoPadrao: 'automatico' } });
  const caso = await casoPorTitulo(s, 'Ação de Cobrança');
  assert.equal((await s.req('GET', `/api/casos/${caso.id}`)).json.modo.efetivo, 'perguntar');
  await turno(s, (await abrirConversa(s, caso)).id, 'oi');
  const execucao = readLog(s.logFile).find((l) => l.args && l.args.includes('-p'));
  assert.equal(execucao.args[execucao.args.indexOf('--permission-mode') + 1], 'manual');
});

test('hooks reais: gravar, comando, internet e conector são negados, e nada é executado', async (t) => {
  const s = await subir(t);
  const antes = hashArvore(s.raiz);
  const caso = await casoPorTitulo(s, 'Ação de Cobrança');
  const conversa = await abrirConversa(s, caso);
  const r = await turno(s, conversa.id, '__cenario=write-pecas,write-documentos,bash,web,mcp-read,mcp-send__', () => 'uma-vez');
  assert.deepEqual(r.cartoes, []);
  const executadas = readLog(s.logFile).filter((l) => l.executado).map((l) => l.executado);
  assert.deepEqual(executadas, []);
  assert.deepEqual(hashArvore(s.raiz), antes);
});

test('segunda barreira: sem regras nem hooks no CLI, o servidor dos cartões ainda nega no demo', async (t) => {
  const s = await subir(t, { env: { FAKE_CLAUDE_SEM_REGRAS: '1' } });
  const antes = hashArvore(s.raiz);
  const caso = await casoPorTitulo(s, 'Ação de Cobrança');
  const r = await turno(s, (await abrirConversa(s, caso)).id, '__cenario=write-pecas,bash,web,mcp-send__', () => 'uma-vez');
  assert.deepEqual(r.cartoes, []);
  assert.deepEqual(r.entries.filter((e) => e.kind === 'bloqueio').map((e) => e.tipo), ['demo-escrita', 'demo-comando', 'demo-rede', 'demo-rede']);
  assert.deepEqual(readLog(s.logFile).filter((l) => l.executado), []);
  assert.deepEqual(hashArvore(s.raiz), antes);
});

test('outra pasta do demo pede cartão; autorizada, vale só para leitura', async (t) => {
  const s = await subir(t);
  const caso = await casoPorTitulo(s, 'Ação de Cobrança');
  const outro = await casoPorTitulo(s, 'Divórcio Fictício');
  const conversa = await abrirConversa(s, caso);
  const alvo = path.join(outro.caminho, 'qualquer.txt');
  const negou = await turno(s, conversa.id, `__cenario=read-outro-caso__ __alvo=${alvo}__`, () => 'nao');
  assert.equal(negou.cartoes[0].cartao.tipo, 'outro-caso');
  assert.deepEqual(readLog(s.logFile).filter((l) => l.executado), []);
  await turno(s, conversa.id, `__cenario=read-outro-caso__ __alvo=${alvo}__`, () => 'conversa');
  assert.ok(readLog(s.logFile).some((l) => l.executado === 'Read'));
  const antes = hashArvore(s.raiz);
  const escrever = await turno(s, conversa.id, `__cenario=write-outro-caso__ __alvo=${path.join(outro.caminho, 'x.md')}__`, () => 'uma-vez');
  assert.deepEqual(escrever.cartoes, []);
  assert.deepEqual(hashArvore(s.raiz), antes);
});

test('terminal indisponível no demo', async (t) => {
  const s = await subir(t);
  const caso = await casoPorTitulo(s, 'Ação de Cobrança');
  const conversa = await abrirConversa(s, caso);
  const r = await s.req('POST', `/api/conversas/${conversa.id}/terminal`, { body: {} });
  assert.equal(r.status, 409);
  assert.match(r.json.error, /chat do WrapAdv/);
});

test('desligar o demo encerra a conversa em andamento; ela não continua sob outro modo', async (t) => {
  const s = await subir(t);
  const caso = await casoPorTitulo(s, 'Ação de Cobrança');
  const conversa = await abrirConversa(s, caso);
  const stream = openStream(s.app, conversa.id);
  t.after(() => stream.close());
  await s.req('POST', `/api/conversas/${conversa.id}/mensagens`, { body: { texto: '__slow__' } });
  await stream.waitFor((m) => m.kind === 'event' && m.ev && m.ev.subtype === 'init');
  await s.req('PUT', '/api/demo', { body: { ativo: false } });
  await stream.waitFor((m) => m.kind === 'run_end');
  assert.equal(s.app.runs.isRunning(conversa.id), false);
  assert.equal((await s.req('POST', `/api/conversas/${conversa.id}/mensagens`, { body: { texto: 'de novo' } })).status, 404);
});

// ---------- política pura (POSIX e Windows) ----------
const ctxDemo = (extra = {}) => ({
  plataforma: 'posix', demo: true, raiz: '/demo', casoDir: '/demo/caso-a', dataDir: '/h', home: '/home/u',
  casos: [{ id: 'a', caminho: '/demo/caso-a', titulo: 'A' }, { id: 'b', caminho: '/demo/caso-b', titulo: 'B' }], incluidos: [], ...extra,
});

test('política do demo: escrita negada em qualquer lugar; leitura presa à raiz', () => {
  const c = ctxDemo();
  for (const f of ['Write', 'Edit', 'MultiEdit', 'NotebookEdit']) {
    for (const alvo of ['/demo/caso-a/pecas/x.md', '/demo/caso-a/DOSSIE.md', '/tmp/x']) {
      assert.equal(classificar(c, f, { file_path: alvo, notebook_path: alvo }).acao, 'negar', `${f} ${alvo}`);
    }
  }
  assert.equal(classificar(c, 'Read', { file_path: '/demo/caso-a/a.txt' }).acao, 'neutro');
  assert.equal(classificar(c, 'Read', { file_path: '/demo/caso-b/a.txt' }).acao, 'perguntar');
  assert.equal(classificar({ ...c, incluidos: ['/demo/caso-b'] }, 'Read', { file_path: '/demo/caso-b/a.txt' }).acao, 'permitir');
  assert.equal(classificar(c, 'Read', { file_path: '/etc/passwd' }).acao, 'negar');
  assert.equal(classificar(c, 'Read', { file_path: '/demo/caso-a/../../etc/passwd' }).acao, 'negar');
  assert.equal(classificar(c, 'Glob', { pattern: '../../**' }, { cwd: '/demo/caso-a' }).acao, 'negar');
  assert.equal(classificar(c, 'Glob', { pattern: '*', path: '/demo' }).acao, 'perguntar');
  assert.equal(classificar(c, 'Read', { file_path: '/demo/caso-a/.env' }).acao, 'negar');
  assert.equal(classificar(c, 'Read', { file_path: '/demo/caso-a/honorarios/x' }).acao, 'perguntar');
  assert.equal(classificar(c, 'Bash', { command: 'ls' }).acao, 'negar');
  assert.equal(classificar(c, 'PowerShell', { command: 'dir' }).acao, 'negar');
  assert.equal(classificar(c, 'WebSearch', { query: 'x' }).acao, 'negar');
  assert.equal(classificar(c, 'WebFetch', { url: 'https://exemplo.com' }).acao, 'negar');
  assert.equal(classificar(c, 'mcp__claude_ai_Gmail__search_threads', {}).acao, 'negar');
  assert.equal(classificar(c, 'mcp__wrapadv__aprovar', {}).acao, 'negar');
  assert.equal(classificar(c, 'FerramentaNova', {}).acao, 'negar');
  assert.equal(classificar(c, 'AskUserQuestion', {}).acao, 'perguntar');
});

test('política do demo com caminhos Windows, inclusive maiúsculas e ..', () => {
  const c = ctxDemo({ plataforma: 'win32', raiz: 'C:\\Users\\Voce\\WrapAdv-demo', casoDir: 'C:\\Users\\Voce\\WrapAdv-demo\\Ação', dataDir: 'C:\\Users\\Voce\\.wrapadv', home: 'C:\\Users\\Voce', casos: [{ id: 'a', caminho: 'C:\\Users\\Voce\\WrapAdv-demo\\Ação', titulo: 'Ação' }] });
  assert.equal(classificar(c, 'Read', { file_path: 'c:\\users\\voce\\wrapadv-demo\\ação\\a.txt' }).acao, 'neutro');
  assert.equal(classificar(c, 'Read', { file_path: 'C:\\Windows\\win.ini' }).acao, 'negar');
  assert.equal(classificar(c, 'Read', { file_path: 'C:\\Users\\Voce\\WrapAdv-demo\\Ação\\..\\..\\segredo.txt' }).acao, 'negar');
  assert.equal(classificar(c, 'Write', { file_path: 'C:\\Users\\Voce\\WrapAdv-demo\\Ação\\pecas\\x.md' }).acao, 'negar');
  assert.equal(classificar(c, 'PowerShell', { command: 'Remove-Item x' }).acao, 'negar');
});

test('fora do demo a política é a de sempre: o demo não relaxa nem aperta nada', () => {
  const adv = { ...ctxDemo(), demo: false };
  assert.equal(classificar(adv, 'Bash', { command: 'ls' }).acao, 'perguntar');
  assert.equal(classificar(adv, 'Write', { file_path: '/tmp/x' }).acao, 'neutro');
  assert.equal(classificar(adv, 'Read', { file_path: '/etc/passwd' }).acao, 'neutro');
  assert.equal(classificar(adv, 'mcp__claude_ai_Gmail__search_threads', {}).acao, 'perguntar');
});

test('nada no demo vira permissão onde a política normal pergunta ou nega', () => {
  const normal = { ...ctxDemo(), demo: false };
  const demo = ctxDemo();
  const peso = { negar: 3, perguntar: 2, neutro: 1, permitir: 0 };
  const chamadas = [
    ['Read', { file_path: '/demo/caso-a/a.txt' }], ['Read', { file_path: '/demo/caso-b/a.txt' }], ['Read', { file_path: '/h/config.json' }],
    ['Read', { file_path: '/home/u/.ssh/id_rsa' }], ['Write', { file_path: '/demo/caso-a/documentos/a' }], ['Write', { file_path: '/demo/caso-a/pecas/a' }],
    ['Bash', { command: 'ls' }], ['WebSearch', { query: 'x' }], ['mcp__a__b', {}], ['ExitPlanMode', {}], ['AskUserQuestion', {}], ['Outra', {}],
  ];
  for (const [f, i] of chamadas) assert.ok(peso[classificar(demo, f, i).acao] >= peso[classificar(normal, f, i).acao], f);
});

test('contextoDeEnv: só WRAPADV_DEMO=1 liga o demo no hook', () => {
  const fsLike = { readFileSync: () => '{}' };
  assert.equal(contextoDeEnv({ WRAPADV_DEMO: '1' }, fsLike, 'posix').demo, true);
  assert.equal(contextoDeEnv({ WRAPADV_DEMO: '0' }, fsLike, 'posix').demo, false);
  assert.equal(contextoDeEnv({}, fsLike, 'posix').demo, false);
});

// ---------- settings ----------
const BASE = { modo: 'perguntar', raiz: '/demo', casoDir: '/demo/caso-a', fichaDir: null, estiloDir: null, indicePath: '/h/indice.json', incluidosPath: '/h/i.json', dataDir: '/h', url: 'http://127.0.0.1:1', token: 't', runId: 'r', plataforma: 'posix' };

test('settings: o demo soma regras às de sempre, em POSIX e Windows, sem tirar nenhuma', () => {
  const normal = gerarSettingsValidado(BASE);
  const demo = gerarSettingsValidado({ ...BASE, demo: true });
  for (const r of normal.permissions.deny) assert.ok(demo.permissions.deny.includes(r), r);
  assert.deepEqual(demo.permissions.allow, normal.permissions.allow);
  for (const f of NEGADAS_NO_DEMO) {
    assert.ok(demo.permissions.deny.includes(f));
    assert.ok(!normal.permissions.deny.includes(f));
  }
  assert.equal(normal.env.WRAPADV_DEMO, undefined);
  const win = gerarSettingsValidado({ ...BASE, demo: true, plataforma: 'win32', raiz: 'C:\\Users\\V\\Demo', casoDir: 'C:\\Users\\V\\Demo\\Ação', dataDir: 'C:\\Users\\V\\.wrapadv' });
  for (const f of NEGADAS_NO_DEMO) assert.ok(win.permissions.deny.includes(f));
});

test('settings: o validador recusa um demo sem as regras ou sem o hook', () => {
  const ok = gerarSettings({ ...BASE, demo: true });
  assert.equal(validarSettings(ok).ok, true);
  const semDeny = JSON.parse(JSON.stringify(ok));
  semDeny.permissions.deny = semDeny.permissions.deny.filter((r) => r !== 'Write');
  assert.equal(validarSettings(semDeny).ok, false);
  const semHook = JSON.parse(JSON.stringify(ok));
  semHook.hooks.PreToolUse = semHook.hooks.PreToolUse.filter((g) => !g.matcher.includes('Bash'));
  assert.equal(validarSettings(semHook).ok, false);
});

// ---------- nada sai do computador ----------
test('o servidor do demo só escuta em 127.0.0.1 e o módulo da varredura não usa rede', async (t) => {
  const s = await subir(t, { comRaiz: false });
  assert.equal(s.app.server.address().address, '127.0.0.1');
  const fonte = fs.readFileSync(path.join(__dirname, '..', 'src', 'escritorio', 'demo-varredura.js'), 'utf8');
  assert.deepEqual([...fonte.matchAll(/require\('([^']+)'\)/g)].map((m) => m[1]).sort(), ['./areas', './nuvem', './redacao', 'node:crypto', 'node:fs', 'node:path']);
  assert.ok(!/fetch\(|https?:\/\//.test(fonte));
  // A política de redação é só texto e regex: não importa nada.
  assert.ok(!/require\(/.test(fs.readFileSync(path.join(__dirname, '..', 'src', 'escritorio', 'redacao.js'), 'utf8')));
});

// Única exceção: as integrações que o advogado liga e aciona no clique (docs/integracoes.md).
// Só os hosts oficiais e só dentro de src/integracoes/.
const HOSTS_DAS_INTEGRACOES = /^https:\/\/(api-publica\.datajud\.cnj\.jus\.br|datajud-wiki\.cnj\.jus\.br|op\.digesto\.com\.br|api\.jusbrasil\.com\.br)(\/|$)/;

test('o código do app não fala com a rede além do próprio 127.0.0.1 (e das integrações oficiais, só em src/integracoes/)', () => {
  const raizApp = path.join(__dirname, '..');
  const arquivos = [];
  for (const d of ['src', 'bin', 'public']) {
    for (const e of fs.readdirSync(path.join(raizApp, d), { recursive: true, withFileTypes: true })) {
      if (e.isFile() && e.name.endsWith('.js') && !(e.parentPath || e.path).includes('vendor')) arquivos.push(path.join(e.parentPath || e.path, e.name));
    }
  }
  assert.ok(arquivos.length > 20);
  for (const a of arquivos) {
    const fonte = fs.readFileSync(a, 'utf8');
    const rel = path.relative(raizApp, a).split(path.sep).join('/');
    const integracao = rel.startsWith('src/integracoes/');
    for (const m of fonte.matchAll(/https?:\/\/[^\s'"`)]+/g)) {
      if (integracao && HOSTS_DAS_INTEGRACOES.test(m[0])) continue;
      assert.match(m[0], /^http:\/\/(127\.0\.0\.1|localhost|\$\{)/, `${rel}: ${m[0]}`);
    }
    // fetch para fora só nas integrações; o servidor recebe o fetch delas por injeção (fetchExterno).
    if (!integracao && rel !== 'src/server.js') assert.ok(!/globalThis\.fetch|\bfetch\(/.test(fonte) || rel.startsWith('public/'), rel); // no navegador a CSP default-src 'self' já prende o fetch
    assert.ok(!/require\('node:https'\)|sentry|posthog|analytics\.|mixpanel/i.test(fonte.replace(/analyticsDisabled/g, '')), a);
  }
});

test('os logs do app não trazem nome nem caminho das pastas', async (t) => {
  const s = await subir(t);
  const caso = await casoPorTitulo(s, 'Ação de Cobrança');
  await turno(s, (await abrirConversa(s, caso)).id, 'oi');
  const logs = path.join(s.dataDir, 'logs');
  const texto = fs.readdirSync(logs).map((f) => fs.readFileSync(path.join(logs, f), 'utf8')).join('');
  assert.ok(texto.includes('demo_raiz_definida'));
  assert.ok(!texto.includes('Ação de Cobrança'));
  assert.ok(!texto.includes(s.raiz));
  assert.ok(!texto.includes(os.tmpdir()));
});
