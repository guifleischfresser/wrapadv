'use strict';
// A CI não roda o verificar-cli contra o Claude real. Aqui só o parser, o relatório e um passe
// pelas verificações que não dependem do modelo, usando o Claude falso.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { tmpDir } = require('./helpers');
const { FAKE_BIN } = require('./app-helpers');
const { parseArgs, renderizarRelatorio, selecionar, CHECKS, STATUS, main } = require('../scripts/verificar-cli');

const mudo = () => {
  const buf = { out: '', err: '' };
  return { buf, stdout: { write: (s) => { buf.out += s; } }, stderr: { write: (s) => { buf.err += s; } } };
};

test('parseArgs: --saida, --so, --modelo (padrão haiku), --claude; valores inválidos são recusados', () => {
  assert.deepEqual(parseArgs([]), { saida: null, so: null, modelo: 'haiku', claude: null, ajuda: false });
  const a = parseArgs(['--saida', 'r.md', '--so', 'versao, auth', '--modelo', 'sonnet', '--claude', '/x/claude']);
  assert.deepEqual([a.saida, a.so, a.modelo, a.claude], ['r.md', ['versao', 'auth'], 'sonnet', '/x/claude']);
  assert.throws(() => parseArgs(['--foo']), /desconhecido/);
  assert.throws(() => parseArgs(['--saida']), /precisa de um valor/);
  assert.throws(() => parseArgs(['--modelo', 'a b; rm']), /inválido/);
  assert.throws(() => selecionar(['nao-existe']), /desconhecida/);
  assert.deepEqual(selecionar(['auth']).map((c) => c.id), ['auth']);
});

test('as verificações do §9 estão todas cobertas (e nenhuma usa bypass)', () => {
  const ids = CHECKS.map((c) => c.id);
  for (const id of ['versao', 'auth', 'modos', 'settings-invalido', 'deny-originais', 'cartao-outro-caso', 'incluidos', 'mcp-ask', 'conectores', 'skills-mod', 'import-estilo', 'resume', 'purge', 'caminhos']) assert.ok(ids.includes(id), id);
  const fonte = fs.readFileSync(path.join(__dirname, '..', 'scripts', 'verificar-cli.js'), 'utf8');
  assert.ok(!/['"]--(dangerously|allow-dangerously)-skip-permissions['"]/.test(fonte));
  assert.ok(!/['"]--strict-mcp-config['"]/.test(fonte));
});

test('relatório em markdown: resumo, tabela e notas; barras verticais escapadas', () => {
  const md = renderizarRelatorio([
    { titulo: 'A | B', status: STATUS.OK, detalhe: 'tudo certo' },
    { titulo: 'C', status: STATUS.FALHA, detalhe: 'linha 1\nlinha 2', notas: ['nota x'] },
    { titulo: 'D', status: STATUS.NV, detalhe: 'mod ausente' },
  ], { data: '2026-10-26', versao: '2.1.309', plataforma: 'linux', node: 'v20', modelo: 'haiku', chamadas: 3, pasta: '/tmp/x' });
  assert.match(md, /^# Relatório de verificação/);
  assert.match(md, /\*\*Resumo:\*\* 1 OK · 1 FALHA · 0 PARCIAL · 0 INCONCLUSIVO · 1 NÃO VERIFICADO/);
  assert.match(md, /\| 1 \| A \\\| B \| \*\*OK\*\* \| tudo certo \|/);
  assert.match(md, /linha 1 linha 2/);
  assert.match(md, /### C\n\n- nota x/);
  assert.match(md, /Bypass:\*\* nenhum/);
});

test('sem login → mensagem clara e código ≠ 0', async () => {
  const io = mudo();
  const antes = process.env.FAKE_CLAUDE_LOGGED;
  process.env.FAKE_CLAUDE_LOGGED = '0';
  try {
    const code = await main(['--claude', FAKE_BIN, '--so', 'versao'], { ...io, env: process.env });
    assert.equal(code, 2);
    assert.match(io.buf.err, /não está logado/);
  } finally {
    if (antes === undefined) delete process.env.FAKE_CLAUDE_LOGGED; else process.env.FAKE_CLAUDE_LOGGED = antes;
  }
  const semCli = mudo();
  assert.equal(await main(['--claude', path.join(os.tmpdir(), 'nao-existe-claude'), '--so', 'versao'], { ...semCli, env: process.env }), 2);
  const ruim = mudo();
  assert.equal(await main(['--so', 'xyz'], { ...ruim, env: process.env }), 2);
  assert.match(ruim.buf.err, /desconhecida/);
});

test('passe completo das verificações sem modelo + modos/settings com o Claude falso; relatório gravado e pasta limpa', async (t) => {
  const dir = tmpDir(t);
  const saida = path.join(dir, 'relatorio.md');
  const io = mudo();
  const antes = new Set(fs.readdirSync(os.tmpdir()).filter((n) => n.startsWith('wrapadv verificação')));
  const code = await main(['--claude', FAKE_BIN, '--so', 'versao,auth,modos,settings-invalido,purge,caminhos', '--saida', saida], { ...io, env: process.env });
  assert.equal(code, 0, io.buf.out + io.buf.err);
  const md = fs.readFileSync(saida, 'utf8');
  assert.match(md, /\*\*Resumo:\*\* 6 OK/);
  assert.match(md, /Cada modo → init esperado/);
  assert.match(md, /manual\)|perguntar \(--permission-mode manual\)/);
  const depois = fs.readdirSync(os.tmpdir()).filter((n) => n.startsWith('wrapadv verificação') && !antes.has(n));
  assert.deepEqual(depois, []);
});
