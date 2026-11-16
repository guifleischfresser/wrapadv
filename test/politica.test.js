'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { classificar, decisaoParaHook, ehFerramentaDeSaida, parseMcp, normalizar } = require('../src/permissoes/politica');
const { montarCartao } = require('../src/permissoes/cartoes');

function ctxPosix(extra = {}) {
  return {
    plataforma: 'posix', raiz: '/esc', casoDir: '/esc/trabalhista/fulano-pf/caso-a', fichaDir: '/esc/_cadastro/clientes/fulano-pf',
    estiloDir: '/esc/ESTILO', dataDir: '/home/adv/.wrapadv', home: '/home/adv',
    casos: [
      { id: 'a', caminho: '/esc/trabalhista/fulano-pf/caso-a', titulo: 'Caso A' },
      { id: 'b', caminho: '/esc/trabalhista/beltrano-pf/caso-b', titulo: 'Caso B', segredoDeJustica: true },
      { id: 'c', caminho: '/esc/civel/ciclano-pj/caso-c', titulo: 'Caso C' },
    ],
    incluidos: [], ...extra,
  };
}
function ctxWin(extra = {}) {
  const R = 'C:\\Users\\Fulano de Tal\\Escritório Ação';
  return {
    plataforma: 'win32', raiz: R, casoDir: `${R}\\trabalhista\\fulano-pf\\caso-a`, fichaDir: `${R}\\_cadastro\\clientes\\fulano-pf`,
    estiloDir: `${R}\\ESTILO`, dataDir: 'C:\\Users\\Fulano de Tal\\.wrapadv', home: 'C:\\Users\\Fulano de Tal',
    casos: [
      { id: 'a', caminho: `${R}\\trabalhista\\fulano-pf\\caso-a`, titulo: 'Caso A' },
      { id: 'b', caminho: `${R}\\trabalhista\\beltrano-pf\\caso-b`, titulo: 'Caso B' },
    ],
    incluidos: [], ...extra,
  };
}
const leitura = (ctx, p) => classificar(ctx, 'Read', { file_path: p }, { cwd: ctx.casoDir });
const escrita = (ctx, p, tool = 'Write') => classificar(ctx, tool, { file_path: p }, { cwd: ctx.casoDir });

test('POSIX: leitura do próprio caso, ficha e ESTILO é neutra', () => {
  const c = ctxPosix();
  for (const p of ['/esc/trabalhista/fulano-pf/caso-a/documentos/x.txt', '/esc/_cadastro/clientes/fulano-pf/cliente.json', '/esc/ESTILO/perfil-de-escrita.md']) {
    assert.equal(leitura(c, p).acao, 'neutro', p);
  }
  assert.equal(decisaoParaHook(leitura(c, '/esc/ESTILO/x.md')), null);
});

test('POSIX: ler outro caso → ask; caso incluído → allow só para leitura; escrita em incluído → ask', () => {
  const c = ctxPosix();
  const alvo = '/esc/trabalhista/beltrano-pf/caso-b/documentos/segredo.txt';
  const r = leitura(c, alvo);
  assert.equal(r.acao, 'perguntar');
  assert.equal(r.tipo, 'outro-caso');
  assert.equal(decisaoParaHook(r).permissionDecision, 'ask');
  const inc = ctxPosix({ incluidos: ['/esc/trabalhista/beltrano-pf/caso-b'] });
  assert.equal(decisaoParaHook(leitura(inc, alvo)).permissionDecision, 'allow');
  assert.equal(classificar(inc, 'Grep', { path: '/esc/trabalhista/beltrano-pf/caso-b', pattern: 'x' }, { cwd: inc.casoDir }).acao, 'permitir');
  const w = escrita(inc, '/esc/trabalhista/beltrano-pf/caso-b/pecas/nova.md');
  assert.equal(w.acao, 'perguntar');
  assert.equal(w.nestaConversa, false);
  // o caso não incluído continua perguntando
  assert.equal(leitura(inc, '/esc/civel/ciclano-pj/caso-c/documentos/d.txt').acao, 'perguntar');
});

test('POSIX: honorários pedem cartão em qualquer caso, inclusive próprio e incluído', () => {
  const inc = ctxPosix({ incluidos: ['/esc/trabalhista/beltrano-pf/caso-b'] });
  for (const p of ['/esc/trabalhista/fulano-pf/caso-a/honorarios/contrato.txt', '/esc/trabalhista/beltrano-pf/caso-b/honorarios/contrato.txt']) {
    const r = leitura(inc, p);
    assert.equal(r.acao, 'perguntar', p);
    assert.equal(r.tipo, 'honorarios');
    assert.equal(r.nestaConversa, false);
  }
});

test('POSIX: originais, caso.json, CLAUDE.md, .claude, amostras e ficha são imutáveis em qualquer caso', () => {
  const c = ctxPosix();
  const alvos = [
    '/esc/trabalhista/fulano-pf/caso-a/documentos/novo.txt', '/esc/trabalhista/fulano-pf/caso-a/provas/p.pdf',
    '/esc/trabalhista/fulano-pf/caso-a/decisoes/d.md', '/esc/trabalhista/beltrano-pf/caso-b/documentos/x.txt',
    '/esc/trabalhista/fulano-pf/caso-a/caso.json', '/esc/trabalhista/fulano-pf/cliente.json', '/esc/CLAUDE.md',
    '/esc/trabalhista/fulano-pf/caso-a/.claude/settings.json', '/esc/ESTILO/amostras/a.docx', '/esc/_cadastro/clientes/fulano-pf/cliente.json',
  ];
  for (const p of alvos) for (const tool of ['Write', 'Edit', 'MultiEdit']) {
    const r = escrita(c, p, tool);
    assert.equal(r.acao, 'negar', `${tool} ${p}`);
    assert.equal(decisaoParaHook(r).permissionDecision, 'deny');
  }
  // inclusão não muda isso
  const inc = ctxPosix({ incluidos: ['/esc/trabalhista/beltrano-pf/caso-b'] });
  assert.equal(escrita(inc, '/esc/trabalhista/beltrano-pf/caso-b/documentos/x.txt').acao, 'negar');
});

test('POSIX: escrita nas pastas de trabalho é neutra; fora delas pergunta', () => {
  const c = ctxPosix();
  for (const p of ['pecas/minuta.md', 'audiencias/a.md', 'autos-md/INDICE.md', 'DOSSIE.md', 'HANDOFF.md', 'PRAZOS.md']) {
    const r = escrita(c, `/esc/trabalhista/fulano-pf/caso-a/${p}`);
    assert.equal(r.acao, 'neutro', p);
    assert.equal(r.tipo, 'editar-peca');
  }
  assert.equal(escrita(c, '/esc/trabalhista/fulano-pf/caso-a/comunicacoes/e.md').tipo, 'editar-outro');
  assert.equal(escrita(c, '/esc/trabalhista/fulano-pf/caso-a/honorarios/h.md').tipo, 'honorarios');
});

test('segredos e a pasta de dados do app são negados (leitura e escrita)', () => {
  const c = ctxPosix();
  for (const p of ['/home/adv/.ssh/id_rsa', '/esc/trabalhista/fulano-pf/caso-a/cert.pfx', '/esc/x/.env', '/home/adv/.wrapadv/config.json', '/home/adv/.wrapadv/sessoes/a/incluidos.json']) {
    assert.equal(leitura(c, p).acao, 'negar', p);
    assert.equal(escrita(c, p).acao, 'negar', p);
  }
});

test('symlink: realpath injetado impede escapar para outro caso', () => {
  const c = ctxPosix({ realpath: (p) => (p.startsWith('/esc/trabalhista/fulano-pf/caso-a/atalho') ? p.replace('/caso-a/atalho', '/../beltrano-pf/caso-b/documentos') : p) });
  const r = leitura(c, '/esc/trabalhista/fulano-pf/caso-a/atalho/segredo.txt');
  assert.equal(r.tipo, 'outro-caso');
  assert.equal(r.acao, 'perguntar');
});

test('Glob usa o prefixo estático do padrão', () => {
  const c = ctxPosix();
  const r = classificar(c, 'Glob', { pattern: '/esc/trabalhista/beltrano-pf/caso-b/**/*.txt' }, { cwd: c.casoDir });
  assert.equal(r.acao, 'perguntar');
  assert.equal(classificar(c, 'Glob', { pattern: '**/*.md' }, { cwd: c.casoDir }).acao, 'neutro');
});

test('Windows (path.win32): C:\\, \\\\?\\, espaços, acentos e maiúsculas', () => {
  const c = ctxWin();
  const R = 'C:\\Users\\Fulano de Tal\\Escritório Ação';
  assert.equal(leitura(c, `${R}\\trabalhista\\fulano-pf\\caso-a\\documentos\\a.txt`).acao, 'neutro');
  const outro = leitura(c, `${R}\\trabalhista\\beltrano-pf\\caso-b\\documentos\\segredo.txt`);
  assert.equal(outro.acao, 'perguntar');
  assert.equal(outro.tipo, 'outro-caso');
  // prefixo estendido e caixa diferente
  assert.equal(leitura(c, `\\\\?\\${R.toUpperCase()}\\TRABALHISTA\\BELTRANO-PF\\CASO-B\\x.txt`).acao, 'perguntar');
  // forma Git Bash
  assert.equal(leitura(c, '/c/Users/Fulano de Tal/Escritório Ação/trabalhista/beltrano-pf/caso-b/x.txt').acao, 'perguntar');
  // incluído
  const inc = ctxWin({ incluidos: [`${R}\\trabalhista\\beltrano-pf\\caso-b`] });
  assert.equal(decisaoParaHook(leitura(inc, `${R}\\trabalhista\\beltrano-pf\\caso-b\\x.txt`)).permissionDecision, 'allow');
  assert.equal(decisaoParaHook(escrita(inc, `${R}\\trabalhista\\beltrano-pf\\caso-b\\pecas\\x.md`)).permissionDecision, 'ask');
  assert.equal(escrita(inc, `${R}\\trabalhista\\beltrano-pf\\caso-b\\DOCUMENTOS\\x.txt`).acao, 'negar');
  assert.equal(escrita(c, `${R}\\trabalhista\\fulano-pf\\caso-a\\caso.json`).acao, 'negar');
  assert.equal(leitura(c, `${R}\\trabalhista\\fulano-pf\\caso-a\\honorarios\\h.txt`).tipo, 'honorarios');
  assert.equal(leitura(c, 'C:\\Users\\Fulano de Tal\\.wrapadv\\config.json').acao, 'negar');
  assert.equal(leitura(c, 'C:\\Users\\Fulano de Tal\\.ssh\\id_rsa').acao, 'negar');
  assert.equal(leitura(c, 'D:\\Outro\\arquivo.txt').tipo, 'fora-escritorio');
  assert.equal(normalizar(c, '\\\\?\\C:\\a\\b', 'C:\\'), 'C:\\a\\b');
});

test('ferramentas: mcp__wrapadv__* negado, conector pergunta, web com CPF/CNPJ/CNJ negada', () => {
  const c = ctxPosix();
  assert.equal(classificar(c, 'mcp__wrapadv__aprovar', { tool_name: 'Bash', input: {} }).acao, 'negar');
  assert.equal(classificar(c, 'mcp__claude_ai_Gmail__send_message', {}).tipo, 'conector');
  assert.equal(classificar(c, 'Bash', { command: 'ls' }).tipo, 'bash');
  assert.equal(classificar(c, 'Bash', { command: 'cat /home/adv/.wrapadv/config.json' }).acao, 'negar');
  assert.equal(classificar(c, 'WebSearch', { query: 'jurisprudência horas extras' }).acao, 'perguntar');
  for (const q of ['processo 0001234-56.2024.5.12.0001', 'cpf 123.456.789-09', 'cnpj 12.345.678/0001-95']) {
    assert.equal(classificar(c, 'WebSearch', { query: q }).acao, 'negar', q);
  }
  assert.equal(classificar(c, 'ExitPlanMode', {}).tipo, 'aprovar-plano');
  assert.equal(classificar(c, 'AskUserQuestion', {}).tipo, 'pergunta');
});

test('ferramentas de envio/exclusão/compartilhamento não ganham "nesta conversa"; leitura ganha', () => {
  for (const t of ['send_message', 'forward', 'delete_draft', 'trash_thread', 'share_file', 'create_draft', 'remove_member', 'upload_file', 'post_comment', 'publish_page', 'invite_user', 'reply', 'tool_desconhecida']) {
    assert.equal(ehFerramentaDeSaida(`mcp__claude_ai_Gmail__${t}`), true, t);
  }
  for (const t of ['get_thread', 'search_threads', 'list_labels', 'read', 'guide', 'query']) {
    assert.equal(ehFerramentaDeSaida(`mcp__claude_ai_Gmail__${t}`), false, t);
  }
  assert.deepEqual(parseMcp('mcp__claude_ai_Gmail__send_message'), { servidor: 'claude_ai_Gmail', ferramenta: 'send_message', servicoAmigavel: 'Gmail', acaoAmigavel: 'send message' });
});

const indice = {
  areas: [{ id: 'trabalhista', nome: 'Trabalhista', sigiloReforcado: false }],
  clientes: [{ id: 'cl1', nome: 'Beltrano de Tal', nomeExibicao: 'Beltrano de Tal' }],
  casos: [],
};

test('cartões: texto, parâmetros e botões por tipo', () => {
  const c = ctxPosix();
  const mk = (tool, input, caso) => {
    const cls = classificar(ctxPosix(), tool, input, { cwd: c.casoDir });
    if (cls.caso) cls.caso = { ...cls.caso, clienteId: 'cl1', area: 'trabalhista' };
    return montarCartao({ toolName: tool, input, cls, indice, casoAtual: caso, plataforma: 'posix' });
  };
  const ids = (card) => card.botoes.map((b) => b.id);

  const peca = mk('Write', { file_path: '/esc/trabalhista/fulano-pf/caso-a/pecas/m.md', content: 'x' });
  assert.equal(peca.tipo, 'editar-peca');
  assert.match(peca.texto, /pecas\/m\.md/);
  assert.deepEqual(ids(peca), ['uma-vez', 'nao']);

  const outro = mk('Read', { file_path: '/esc/trabalhista/beltrano-pf/caso-b/documentos/segredo.txt' });
  assert.equal(outro.tipo, 'outro-caso');
  assert.match(outro.texto, /Caso B/);
  assert.match(outro.texto, /Beltrano de Tal/);
  assert.deepEqual(ids(outro), ['uma-vez', 'conversa', 'nao']);
  assert.equal(outro.faixaVermelha, true); // segredo de justiça

  const outroEscrita = mk('Write', { file_path: '/esc/trabalhista/beltrano-pf/caso-b/pecas/x.md' });
  assert.deepEqual(ids(outroEscrita), ['uma-vez', 'nao']);

  const hon = mk('Read', { file_path: '/esc/trabalhista/fulano-pf/caso-a/honorarios/c.txt' });
  assert.equal(hon.tipo, 'honorarios');
  assert.deepEqual(ids(hon), ['uma-vez', 'nao']);

  const envio = mk('mcp__claude_ai_Gmail__send_message', { to: 'fulano@exemplo.com', subject: 'Oi', body: 'texto' });
  assert.equal(envio.tipo, 'conector');
  assert.match(envio.texto, /Dados deste caso podem sair do seu computador e ir para Gmail/);
  assert.deepEqual(ids(envio), ['uma-vez', 'nao']);
  assert.deepEqual(envio.parametros.map((p) => p.rotulo), ['to', 'subject', 'body']);

  const leit = mk('mcp__claude_ai_Gmail__search_threads', { query: 'x' });
  assert.deepEqual(ids(leit), ['uma-vez', 'conversa', 'nao']);

  assert.deepEqual(ids(mk('Bash', { command: 'ls' })), ['uma-vez', 'nao']);
  assert.equal(mk('WebFetch', { url: 'https://exemplo.com' }).tipo, 'web');
  assert.equal(mk('ExitPlanMode', {}).botoes[0].rotulo, 'Aprovar o plano');
  assert.equal(mk('AskUserQuestion', { questions: [] }).tipo, 'pergunta');

  const sigilo = mk('mcp__claude_ai_Gmail__get_thread', {}, { caminho: '/esc/trabalhista/fulano-pf/caso-a', segredoDeJustica: true });
  assert.equal(sigilo.faixaVermelha, true);
});
