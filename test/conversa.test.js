'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { setup: setupBase, readLog, isAlive } = require('./app-helpers');

// Estes testes exercitam os cartões do modo "Perguntar antes de alterar"; a fábrica agora é
// "automatico" (ver o teste "sessão padrão" abaixo), então o modo é fixado no config.
const setup = (t, o = {}) => setupBase(t, { modoPadrao: 'perguntar', ...o });

const argv = (log) => log.filter((l) => l.args);
const valor = (args, flag) => args[args.indexOf(flag) + 1];
const executados = (log) => log.filter((l) => l.executado).map((l) => l.executado);
const incluidosFile = (s) => path.join(s.dataDir, 'sessoes', s.casoA.id, s.conversa.id, 'incluidos.json');
const lerIncluidos = (s) => (fs.existsSync(incluidosFile(s)) ? JSON.parse(fs.readFileSync(incluidosFile(s), 'utf8')).casos : []);

test('argumentos do §5.1: manual, setting-sources user, settings, add-dir, mcp, sem strict-mcp, session-id depois resume', async (t) => {
  const s = await setup(t);
  const r1 = await s.turno('olá');
  assert.ok(r1.entries.some((e) => e.kind === 'event' && e.ev.type === 'result'));
  assert.ok(!r1.entries.some((e) => e.kind === 'error'), JSON.stringify(r1.entries.filter((e) => e.kind === 'error')));
  const [a1] = argv(readLog(s.logFile));
  const a = a1.args;
  assert.deepEqual(a.slice(0, 5), ['-p', '--output-format', 'stream-json', '--verbose', '--include-partial-messages']);
  assert.equal(valor(a, '--permission-mode'), 'manual');
  assert.equal(valor(a, '--setting-sources'), 'user');
  assert.equal(valor(a, '--permission-prompt-tool'), 'mcp__wrapadv__aprovar');
  assert.equal(valor(a, '--session-id'), s.app.store.getTarefa(s.conversa.id).sessionId);
  assert.ok(!a.includes('--resume'));
  assert.ok(!a.includes('--strict-mcp-config'));
  assert.equal(path.dirname(valor(a, '--settings')), path.dirname(valor(a, '--mcp-config')));
  assert.ok(valor(a, '--settings').startsWith(s.dataDir));
  const addDirs = a.reduce((acc, x, i) => (x === '--add-dir' ? [...acc, a[i + 1]] : acc), []);
  assert.equal(addDirs.length, 2);
  assert.ok(addDirs.some((d) => d.endsWith('ESTILO')));
  assert.ok(addDirs.some((d) => d.includes(`_cadastro`)));
  assert.equal(path.basename(a1.cwd), path.basename(s.casoA.caminho));
  const ctxArq = valor(a, '--append-system-prompt-file');
  assert.equal(path.dirname(ctxArq), path.dirname(valor(a, '--settings')));
  const ctxTxt = fs.readFileSync(ctxArq, 'utf8');
  assert.match(ctxTxt, /Instruções do nível: escritório/);
  assert.match(ctxTxt, /Instruções do nível: trabalhista/);
  assert.match(ctxTxt, /Perfil de escrita do advogado/);
  assert.equal(a1.telemetria, '1');
  assert.equal(a1.relatorioErros, '1');
  assert.ok(!a.join(' ').match(/bypass|dangerously/i));
  assert.ok(!a.some((x) => x.includes('olá'))); // prompt vai por stdin
  assert.equal(a1.prompt, 'olá');

  await s.turno('de novo');
  const a2 = argv(readLog(s.logFile))[1].args;
  assert.equal(valor(a2, '--resume'), valor(a, '--session-id'));
  assert.ok(!a2.includes('--session-id'));
  assert.equal(s.app.store.getTarefa(s.conversa.id).titulo, 'olá');
});

test('sessão padrão (sem modo no caso nem no config): --permission-mode auto, sem bypass, deny dos originais', async (t) => {
  const s = await setupBase(t);
  assert.equal(s.app.store.getConfig().modoPadrao ?? null, null);
  const r = await s.turno('olá');
  assert.ok(!r.entries.some((e) => e.kind === 'error'), JSON.stringify(r.entries.filter((e) => e.kind === 'error')));
  const a = argv(readLog(s.logFile))[0].args;
  assert.equal(valor(a, '--permission-mode'), 'auto');
  assert.ok(!a.join(' ').match(/bypass|dangerously/i));
  assert.ok(r.entries.some((e) => e.kind === 'run_start' && e.mode === 'automatico'));
  const st = JSON.parse(fs.readFileSync(valor(a, '--settings'), 'utf8'));
  assert.ok(st.permissions.deny.some((x) => /^Write\(.*\/documentos\/\*\*\)$/.test(x)));
});

test('settings da sessão: modo perguntar tem ask em pecas; mudar modoPadrao/caso muda args e settings sem código', async (t) => {
  const s = await setup(t);
  await s.turno('um');
  const sf = path.join(s.dataDir, 'sessoes', s.casoA.id, s.conversa.id, 'settings.json');
  let st = JSON.parse(fs.readFileSync(sf, 'utf8'));
  assert.ok(st.permissions.ask.some((r) => /^Write\(.*\/pecas\/\*\*\)$/.test(r)));
  assert.ok(st.permissions.deny.some((r) => /^Write\(.*\/documentos\/\*\*\)$/.test(r)));
  assert.equal(st.cleanupPeriodDays, 30);
  assert.equal(fs.statSync(sf).mode & 0o077, process.platform === 'win32' ? fs.statSync(sf).mode & 0o077 : 0);

  await s.req('PUT', '/api/config', { body: { modoPadrao: 'aceitarEdicoes' } });
  await s.turno('dois');
  const log = argv(readLog(s.logFile));
  assert.equal(valor(log[1].args, '--permission-mode'), 'acceptEdits');
  st = JSON.parse(fs.readFileSync(sf, 'utf8'));
  assert.ok(!st.permissions.ask.some((r) => /\/pecas\//.test(r)));
  assert.ok(st.permissions.deny.some((r) => /\/documentos\//.test(r)));

  await s.req('PUT', `/api/casos/${s.casoA.id}/modo`, { body: { modo: 'automatico' } });
  const r3 = await s.turno('tres');
  assert.equal(valor(argv(readLog(s.logFile))[2].args, '--permission-mode'), 'auto');
  assert.ok(r3.entries.some((e) => e.kind === 'run_start' && e.mode === 'automatico'));
});

test('aceite 6: settings sem sinal SessionStart → sessão encerrada com o erro e processo morto', async (t) => {
  for (const env of [{ FAKE_CLAUDE_SINAL: 'nao' }, { FAKE_CLAUDE_IGNORA_SETTINGS: '1' }]) {
    const s = await setup(t, { env });
    const r = await s.turno('__slow__ olá', { timeout: 15000 });
    const erro = r.entries.find((e) => e.kind === 'error');
    assert.ok(erro, 'deveria haver erro');
    assert.equal(erro.message, 'As regras de segurança não carregaram; a conversa foi encerrada.');
    const fim = r.entries.find((e) => e.kind === 'run_end');
    assert.equal(fim.encerrada, true);
    assert.equal(s.app.runs.isRunning(s.conversa.id), false);
    const [l] = argv(readLog(s.logFile));
    await new Promise((res) => setTimeout(res, 200));
    assert.equal(isAlive(l.pid), false, 'o processo do Claude deveria ter sido morto');
  }
});

test('com o sinal de carga (hook SessionStart executado de verdade) a conversa segue normalmente', async (t) => {
  const s = await setup(t);
  const r = await s.turno('olá');
  assert.ok(!r.entries.some((e) => e.kind === 'error'));
  assert.ok(s.app.store.log && fs.readdirSync(path.join(s.dataDir, 'logs')).length === 1);
  const logs = fs.readFileSync(path.join(s.dataDir, 'logs', fs.readdirSync(path.join(s.dataDir, 'logs'))[0]), 'utf8');
  assert.match(logs, /sinal_de_carga/);
  assert.ok(!logs.includes('olá')); // logs só com eventos e ids, sem conteúdo
});

test('conferência do init: modo diferente do esperado ou servidor wrapadv fora → aborta', async (t) => {
  const a = await setup(t, { env: { FAKE_CLAUDE_INIT_MODE: 'auto' } });
  const ra = await a.turno('__slow__ x', { timeout: 15000 });
  assert.match(ra.entries.find((e) => e.kind === 'error').message, /modo de permissão do Claude \(auto\) não é o esperado \(default\)/);
  const b = await setup(t, { env: { FAKE_CLAUDE_MCP_STATUS: 'failed' } });
  const rb = await b.turno('__slow__ x', { timeout: 15000 });
  assert.match(rb.entries.find((e) => e.kind === 'error').message, /servidor de aprovação do WrapAdv não conectou/);
});

test('versão antiga ou sem login impede o turno, com mensagem clara', async (t) => {
  const a = await setup(t, { env: { FAKE_CLAUDE_LOGGED: '0' } });
  const ra = await a.turno('oi');
  assert.match(ra.entries.find((e) => e.kind === 'error').message, /Entre na sua conta/);
  assert.equal(argv(readLog(a.logFile)).length, 0);
  const b = await setup(t, { env: { FAKE_CLAUDE_VERSION: '2.1.100' } });
  const rb = await b.turno('oi');
  assert.match(rb.entries.find((e) => e.kind === 'error').message, /2\.1\.309/);
});

test('erro "Session ID já em uso": mensagem amigável e o turno seguinte usa --resume', async (t) => {
  const s = await setup(t);
  const tarefa = s.app.store.getTarefa(s.conversa.id);
  fs.mkdirSync(s.estado, { recursive: true });
  fs.writeFileSync(path.join(s.estado, 'sessoes.json'), JSON.stringify([tarefa.sessionId]));
  const r = await s.turno('oi');
  assert.match(r.entries.find((e) => e.kind === 'error').message, /já existe/);
  assert.equal(s.app.store.getTarefa(s.conversa.id).sessaoIniciada, true);
  const r2 = await s.turno('oi de novo');
  assert.ok(!r2.entries.slice(r.entries.length).some((e) => e.kind === 'error'));
  assert.ok(argv(readLog(s.logFile))[1].args.includes('--resume'));
});

test('botão Parar mata o processo', async (t) => {
  const s = await setup(t);
  const done = s.turno('__slow__ preso');
  await s.stream.waitFor((m) => m.kind === 'partial');
  assert.equal((await s.req('POST', `/api/conversas/${s.conversa.id}/parar`, { body: {} })).json.stopped, true);
  const r = await done;
  assert.ok(r.entries.some((e) => e.kind === 'notice'));
  const [l] = argv(readLog(s.logFile));
  await new Promise((res) => setTimeout(res, 200));
  assert.equal(isAlive(l.pid), false);
});

test('aceite 6: o servidor nega escrita em documentos/ mesmo sem regra no settings, sem mostrar cartão', async (t) => {
  const s = await setup(t, { env: { FAKE_CLAUDE_SEM_REGRAS: '1' } });
  const r = await s.turno('__cenario=write-documentos__');
  assert.equal(r.cartoes.length, 0);
  const b = r.entries.find((e) => e.kind === 'bloqueio');
  assert.ok(b);
  assert.equal(b.tipo, 'imutavel');
  assert.deepEqual(executados(readLog(s.logFile)), []);
  assert.ok(!fs.existsSync(path.join(s.casoA.caminho, 'documentos', 'novo.txt')));
  const res = r.entries.find((e) => e.kind === 'event' && e.ev.type === 'result').ev;
  assert.equal(res.permission_denials.length, 1);
});

test('com as regras do settings, escrita em documentos/ é negada antes de chegar ao servidor', async (t) => {
  const s = await setup(t);
  const r = await s.turno('__cenario=write-documentos__');
  assert.equal(r.cartoes.length, 0);
  assert.equal(r.entries.filter((e) => e.kind === 'bloqueio').length, 0);
  assert.deepEqual(executados(readLog(s.logFile)), []);
});

test('modo perguntar: peça vira cartão "editar-peca"; permitir só desta vez executa, não nega', async (t) => {
  const s = await setup(t);
  const ok = await s.turno('__cenario=write-pecas__', { cartoes: { 'editar-peca': 'uma-vez' } });
  assert.equal(ok.cartoes.length, 1);
  assert.equal(ok.cartoes[0].cartao.tipo, 'editar-peca');
  assert.deepEqual(ok.cartoes[0].cartao.botoes.map((b) => b.id), ['uma-vez', 'nao']);
  assert.deepEqual(executados(readLog(s.logFile)), ['Write']);
  const no = await s.turno('__cenario=write-pecas__', { cartoes: { 'editar-peca': 'nao' } });
  assert.equal(no.cartoes.length, 1);
  assert.deepEqual(executados(readLog(s.logFile)), ['Write']); // não executou de novo
});

test('modo aceitar edições: peça é gravada sem cartão (sem ask em pecas/); documentos/ continua negado', async (t) => {
  const s = await setup(t);
  await s.req('PUT', '/api/config', { body: { modoPadrao: 'aceitarEdicoes' } });
  const r = await s.turno('__cenario=write-pecas,write-documentos__');
  assert.equal(r.cartoes.length, 0);
  assert.deepEqual(executados(readLog(s.logFile)), ['Write']);
});

test('aceite 7/8: outro caso → cartão; "Permitir nesta conversa" inclui (origem cartão); leitura passa; honorários do incluído pedem cartão; escrita pede cartão sem "nesta conversa"', async (t) => {
  const s = await setup(t);
  const alvo = path.join(s.casoB.caminho, 'documentos', 'segredo.txt');
  const r1 = await s.turno(`__cenario=read-outro-caso__ __alvo=${alvo}__`, { cartoes: { 'outro-caso': 'nao' } });
  assert.equal(r1.cartoes.length, 1);
  const c = r1.cartoes[0].cartao;
  assert.equal(c.tipo, 'outro-caso');
  assert.match(c.texto, /Rescisão Beltrano/);
  assert.match(c.texto, /Beltrano da Silva/);
  assert.equal(c.faixaVermelha, true); // segredo de justiça
  assert.ok(c.avisos.includes('Este caso tem segredo de justiça.'));
  assert.deepEqual(c.botoes.map((b) => b.id), ['uma-vez', 'conversa', 'nao']);
  assert.deepEqual(lerIncluidos(s), []);

  const r2 = await s.turno(`__cenario=read-outro-caso__ __alvo=${alvo}__`, { cartoes: { 'outro-caso': 'conversa' } });
  assert.equal(r2.cartoes.length, 1);
  assert.deepEqual(executados(readLog(s.logFile)), ['Read']);
  const inc = lerIncluidos(s);
  assert.equal(inc.length, 1);
  assert.equal(inc[0].casoId, s.casoB.id);
  assert.equal(inc[0].origem, 'cartao');

  // agora o hook responde allow: sem cartão
  const r3 = await s.turno(`__cenario=read-outro-caso__ __alvo=${alvo}__`);
  assert.equal(r3.cartoes.length, 0);
  assert.deepEqual(executados(readLog(s.logFile)), ['Read', 'Read']);

  // honorários do caso incluído: cartão
  const hon = path.join(s.casoB.caminho, 'honorarios', 'contrato.txt');
  const r4 = await s.turno(`__cenario=read-outro-caso__ __alvo=${hon}__`, { cartoes: { honorarios: 'nao' } });
  assert.equal(r4.cartoes[0].cartao.tipo, 'honorarios');
  assert.deepEqual(r4.cartoes[0].cartao.botoes.map((b) => b.id), ['uma-vez', 'nao']);
  // honorários do próprio caso: cartão
  const r5 = await s.turno('__cenario=read-honorarios__', { cartoes: { honorarios: 'nao' } });
  assert.equal(r5.cartoes[0].cartao.tipo, 'honorarios');
});

test('escrita em outro caso pede cartão sem "nesta conversa", mesmo incluído; a API recusa "conversa"', async (t) => {
  const s = await setup(t);
  await s.req('POST', `/api/conversas/${s.conversa.id}/incluidos`, { body: { casoId: s.casoB.id } });
  const alvo = path.join(s.casoB.caminho, 'pecas', 'novo.md');
  const r = await s.turno(`__cenario=write-outro-caso__ __alvo=${alvo}__`, { cartoes: { 'outro-caso': 'uma-vez' } });
  assert.equal(r.cartoes.length, 1);
  assert.deepEqual(r.cartoes[0].cartao.botoes.map((b) => b.id), ['uma-vez', 'nao']);
  assert.match(r.cartoes[0].cartao.titulo, /Escrever em outro caso/);
  const r2 = s.turno(`__cenario=write-outro-caso__ __alvo=${alvo}__`, { cartoes: () => ({ escolha: 'conversa' }) });
  await assert.rejects(r2, /400/);
  s.app.runs.stopAll();
});

test('aceite 8: @caso (chip estruturado) e botão gravam incluidos.json ANTES do turno; texto livre só sugere', async (t) => {
  const s = await setup(t);
  // texto livre: nada é gravado, só sugere
  const livre = `olha o caso ${s.casoB.titulo}`;
  const sug = (await s.req('POST', `/api/conversas/${s.conversa.id}/sugestoes`, { body: { texto: livre } })).json;
  assert.equal(sug.length, 1);
  assert.equal(sug[0].casoId, s.casoB.id);
  const r0 = await s.turno(livre);
  assert.deepEqual(lerIncluidos(s), []);
  assert.ok(!r0.entries.some((e) => e.kind === 'user' && e.mencoes.length));
  assert.ok(!argv(readLog(s.logFile))[0].prompt.includes('incluiu'));
  // texto "@Nome" sem chip estruturado também não grava
  await s.turno(`compare com @${s.casoB.titulo}`);
  assert.deepEqual(lerIncluidos(s), []);

  // chip estruturado
  const r1 = await s.turno('compare com o outro caso', { incluir: [s.casoB.id, 'id-que-nao-existe', s.casoA.id] });
  const inc = lerIncluidos(s);
  assert.deepEqual(inc.map((c) => [c.casoId, c.origem]), [[s.casoB.id, 'mencao']]);
  assert.match(argv(readLog(s.logFile)).pop().prompt, new RegExp(`\\(o advogado incluiu o caso ${s.casoB.titulo}: `));
  assert.deepEqual(r1.entries.find((e) => e.kind === 'user' && e.mencoes.length).mencoes.map((m) => m.casoId), [s.casoB.id]);
});

test('botão "Incluir caso" grava origem botao, lista e remove; não aceita o próprio caso nem id desconhecido', async (t) => {
  const s = await setup(t);
  const base = `/api/conversas/${s.conversa.id}/incluidos`;
  assert.equal((await s.req('POST', base, { body: { casoId: s.casoA.id } })).status, 400);
  assert.equal((await s.req('POST', base, { body: { casoId: 'zzz' } })).status, 404);
  const r = await s.req('POST', base, { body: { casoId: s.casoB.id } });
  assert.equal(r.json[0].origem, 'botao');
  assert.equal(lerIncluidos(s)[0].origem, 'botao');
  assert.equal((await s.req('GET', base)).json.length, 1);
  assert.equal((await s.req('GET', `/api/conversas/${s.conversa.id}/mencoes?q=beltrano`)).json[0].casoId, s.casoB.id);
  assert.equal((await s.req('DELETE', `${base}/${s.casoB.id}`)).json.length, 0);
  assert.deepEqual(lerIncluidos(s), []);
  // o log registra a inclusão com ids e origem, sem conteúdo
  const log = fs.readFileSync(path.join(s.dataDir, 'logs', fs.readdirSync(path.join(s.dataDir, 'logs'))[0]), 'utf8');
  assert.match(log, /"evento":"caso_incluido".*"origem":"botao"/);
});

test('aceite 9: conector vira cartão com aviso de saída de dados; envio sem "nesta conversa"; leitura com', async (t) => {
  const s = await setup(t);
  const envio = await s.turno('__cenario=mcp-send__', { cartoes: { conector: 'nao' } });
  assert.equal(envio.cartoes.length, 1);
  const c = envio.cartoes[0].cartao;
  assert.equal(c.tipo, 'conector');
  assert.match(c.texto, /Dados deste caso podem sair do seu computador e ir para Gmail/);
  assert.deepEqual(c.botoes.map((b) => b.id), ['uma-vez', 'nao']);
  assert.deepEqual(c.parametros.map((p) => p.rotulo), ['to', 'subject', 'body']);
  assert.equal(executados(readLog(s.logFile)).length, 0);
  // a API recusa "conversa" mesmo se o cliente tentar
  await assert.rejects(s.turno('__cenario=mcp-send__', { cartoes: () => ({ escolha: 'conversa' }) }), /400/);
  s.app.runs.stopAll();
});

test('conector de leitura: "nesta conversa" libera as próximas chamadas sem cartão', async (t) => {
  const s = await setup(t);
  const r1 = await s.turno('__cenario=mcp-read__', { cartoes: { conector: 'conversa' } });
  assert.deepEqual(r1.cartoes[0].cartao.botoes.map((b) => b.id), ['uma-vez', 'conversa', 'nao']);
  assert.deepEqual(executados(readLog(s.logFile)), ['mcp__claude_ai_Gmail__search_threads']);
  const r2 = await s.turno('__cenario=mcp-read__');
  assert.equal(r2.cartoes.length, 0);
  assert.equal(executados(readLog(s.logFile)).length, 2);
  // envio continua pedindo cartão
  const r3 = await s.turno('__cenario=mcp-send__', { cartoes: { conector: 'nao' } });
  assert.equal(r3.cartoes.length, 1);
});

test('aceite 9: mcp__wrapadv__* é negado pelo servidor sem cartão', async (t) => {
  const s = await setup(t);
  // com o settings: o hook mcp__.* já nega
  const r = await s.turno('__cenario=mcp-wrapadv__');
  assert.equal(r.cartoes.length, 0);
  assert.deepEqual(executados(readLog(s.logFile)), []);
  assert.equal(r.entries.find((e) => e.kind === 'event' && e.ev.type === 'result').ev.permission_denials.length, 1);
  // sem regras/hook no settings: o servidor dos cartões nega
  const s2 = await setup(t, { env: { FAKE_CLAUDE_SEM_REGRAS: '1' } });
  const r2 = await s2.turno('__cenario=mcp-wrapadv__');
  assert.equal(r2.cartoes.length, 0);
  assert.equal(r2.entries.find((e) => e.kind === 'bloqueio').toolName, 'mcp__wrapadv__aprovar');
  assert.deepEqual(executados(readLog(s2.logFile)), []);
});

test('modo automático: o hook/ask de mcp__* ainda gera cartão (o risco da Fase 0)', async (t) => {
  const s = await setup(t);
  await s.req('PUT', '/api/config', { body: { modoPadrao: 'automatico' } });
  const r = await s.turno('__cenario=mcp-read__', { cartoes: { conector: 'nao' } });
  assert.equal(r.cartoes.length, 1);
  assert.equal(executados(readLog(s.logFile)).length, 0);
});

test('Bash, web, plano e pergunta viram cartões; web com CPF é negada sem cartão', async (t) => {
  const s = await setup(t);
  const r = await s.turno('__cenario=bash,web,plano,pergunta__', {
    cartoes: (p) => (p.cartao.tipo === 'pergunta' ? { escolha: 'uma-vez', answers: { 'Qual cor?': 'Azul' } } : 'uma-vez'),
  });
  assert.deepEqual(r.cartoes.map((c) => c.cartao.tipo), ['bash', 'web', 'aprovar-plano', 'pergunta']);
  assert.equal(r.cartoes[2].cartao.botoes[0].rotulo, 'Aprovar o plano');
  const pergunta = r.entries.find((e) => e.kind === 'event' && e.ev.type === 'user' && JSON.stringify(e.ev).includes('answers'));
  assert.ok(pergunta);
  assert.match(JSON.stringify(pergunta.ev), /Azul/);
  const cpf = await s.turno('__cenario=web-cpf__');
  assert.equal(cpf.cartoes.length, 0);
  assert.equal(cpf.entries.filter((e) => e.kind === 'bloqueio').pop().tipo, 'web-sigilo');
});

test('cartão encerrado ou inexistente → 404', async (t) => {
  const s = await setup(t);
  const done = s.turno('__cenario=bash__', { cartoes: () => 'uma-vez' });
  const p = await s.stream.waitFor((m) => m.kind === 'permission');
  await done;
  assert.equal((await s.req('POST', `/api/cartoes/${p.permId}`, { body: { escolha: 'uma-vez' } })).status, 404); // encerrado ao fim do turno
  assert.equal((await s.req('POST', '/api/cartoes/inexistente', { body: { escolha: 'nao' } })).status, 404);
});

test('Abrir no terminal: usa o mesmo settings, setting-sources e modo (sem abrir nada nos testes)', async (t) => {
  const chamadas = [];
  const s = await setup(t, { appOpts: { abrirTerminal: async (o) => { chamadas.push(o); return { aberto: false, copiar: 'cd x && claude' }; } } });
  const r = await s.req('POST', `/api/conversas/${s.conversa.id}/terminal`, { body: {} });
  assert.equal(r.status, 200);
  assert.equal(r.json.aberto, false);
  assert.equal(r.json.comando, 'cd x && claude');
  const [c] = chamadas;
  assert.equal(c.cwd, s.casoA.caminho);
  assert.equal(valor(c.args, '--permission-mode'), 'manual');
  assert.equal(valor(c.args, '--setting-sources'), 'user');
  const st = JSON.parse(fs.readFileSync(valor(c.args, '--settings'), 'utf8'));
  assert.ok(!st.hooks.SessionStart); // sem quem escute o sinal no modo interativo
  assert.ok(st.permissions.deny.some((x) => x.includes('/documentos/')));
  assert.ok(!c.args.join(' ').match(/bypass|dangerously/i));
});
