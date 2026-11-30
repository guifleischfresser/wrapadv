'use strict';
// Política de redação: conteúdo gerado (CLAUDE.md, templates, contexto, demo) e barreira em pecas/.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { tmpDir } = require('./helpers');
const { setup: setupBase, readLog } = require('./app-helpers');

// A barreira em pecas/ é testada pelo cartão do modo "Perguntar antes de alterar" (a fábrica é "automatico").
const setup = (t, o = {}) => setupBase(t, { modoPadrao: 'perguntar', ...o });
const { POLITICA_REDACAO, acharMarcadores } = require('../src/escritorio/redacao');
const { criarCliente, criarCaso } = require('../src/escritorio/criar');
const { montarContexto } = require('../src/escritorio/contexto');
const { CONTEXTO_DEMO } = require('../src/escritorio/demo-varredura');
const { claudeCaso, claudeRaiz } = require('../src/escritorio/claudemd');
const { classificar, decisaoParaHook } = require('../src/permissoes/politica');

const executados = (log) => log.filter((l) => l.executado).map((l) => l.executado);
const CASO = '/esc/civel/fulano-pf/caso-a';
const ctx = (extra = {}) => ({
  plataforma: 'posix', raiz: '/esc', casoDir: CASO, dataDir: '/home/adv/.wrapadv', home: '/home/adv',
  casos: [{ id: 'a', caminho: CASO, titulo: 'Caso A' }], incluidos: [], ...extra,
});

test('a política manda buscar, parar, perguntar e recomendar, e só redigir depois das respostas', () => {
  for (const fonte of ['DOSSIE.md', 'HANDOFF.md', 'autos-md/', 'documentos/', 'movimentações', 'planilhas', 'pecas/ (peças anteriores)']) {
    assert.ok(POLITICA_REDACAO.includes(fonte), fonte);
  }
  assert.match(POLITICA_REDACAO, /Outro caso só com autorização/);
  assert.match(POLITICA_REDACAO, /pare antes de redigir/);
  assert.match(POLITICA_REDACAO, /lista curta e objetiva de perguntas/);
  assert.match(POLITICA_REDACAO, /numerada \(1\., 2\., 3\.\), uma pergunta por número/);
  assert.match(POLITICA_REDACAO, /já pediu expressamente para olhar aquele caso/);
  assert.match(POLITICA_REDACAO, /recomende uma/);
  assert.match(POLITICA_REDACAO, /Redija só depois das respostas/);
  assert.match(POLITICA_REDACAO, /invente dado/);
  assert.match(POLITICA_REDACAO, /\[PREENCHER\], \[inserir\], XXX/);
  assert.match(POLITICA_REDACAO, /leilão judicial ou iniciativa particular/);
});

test('geração: CLAUDE.md do caso e contexto trazem a política; templates novos não têm lacunas', (t) => {
  const raiz = path.join(tmpDir(t), 'Esc');
  const { cliente } = criarCliente(raiz, { tipo: 'PF', nome: 'Fulano de Tal', areas: ['civel'] });
  const { casoDir } = criarCaso(raiz, { clienteId: cliente.id, area: 'civel', assunto: 'Execução' });
  assert.ok(fs.readFileSync(path.join(casoDir, 'CLAUDE.md'), 'utf8').includes(POLITICA_REDACAO));
  assert.match(fs.readFileSync(path.join(raiz, 'CLAUDE.md'), 'utf8'), /pare e pergunte/);
  assert.ok(montarContexto({ raiz, casoDir }).includes(POLITICA_REDACAO));
  for (const f of ['DOSSIE.md', 'HANDOFF.md', 'PRAZOS.md']) {
    assert.deepEqual(acharMarcadores(fs.readFileSync(path.join(casoDir, f), 'utf8')), [], f);
  }
});

test('caso antigo ou adotado fora da raiz: a política chega pelo contexto da sessão', (t) => {
  const base = tmpDir(t);
  const raiz = path.join(base, 'Esc');
  const adotado = path.join(base, 'fora', 'caso');
  fs.mkdirSync(adotado, { recursive: true });
  assert.ok(montarContexto({ raiz, casoDir: adotado }).includes(POLITICA_REDACAO));
  assert.ok(montarContexto({ raiz: null, casoDir: adotado }).includes(POLITICA_REDACAO));
});

test('demo: contexto traz a política, avisa que os exemplos não são fonte e que não há .docx', () => {
  assert.ok(CONTEXTO_DEMO.includes(POLITICA_REDACAO));
  assert.match(CONTEXTO_DEMO, /fictícios e não são fonte/);
  assert.match(CONTEXTO_DEMO, /não gera \.docx nem usa papel timbrado/);
});

test('sugestão de minuta na conversa não manda redigir direto', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'public', 'conversa.js'), 'utf8');
  const linha = src.split('\n').find((l) => l.includes("'Minuta de contestação'"));
  assert.match(linha, /Primeiro busque os dados/);
  assert.match(linha, /pare e me pergunte antes de redigir/);
});

test('detector: acha lacunas e opções para escolher', () => {
  for (const s of [
    'matrícula [PREENCHER]', 'no valor de [inserir valor]', '[nome do réu]', '[data]', '[a definir]',
    'por [leilão / iniciativa particular]', '[sim/não]', '[leilão ou iniciativa particular]',
    '(inserir matrícula)', '(a confirmar)', '(leilão ou iniciativa particular, escolher)',
    '**Opção A:** leilão', 'Alternativa 1 - leilão', '{{nome_cliente}}', '<inserir nome>',
    'R$ ____', 'nº ____', '__/__/____', 'R$ X.XXX,XX', 'R$ XXX,00', 'nº XXX', 'XXX.XXX.XXX-XX', 'XX/XX/XXXX',
    'Autor: XXX, brasileiro', 'matrícula XXX', 'XXXX', 'xxx',
  ]) {
    assert.ok(acharMarcadores(s).length > 0, s);
  }
});

test('detector: não confunde texto jurídico normal', () => {
  for (const s of [
    'art. 5º, XXX, da Constituição', 'incisos XXIX, XXX e XXXI', 'inciso XXX', 'XXXV', 'XXX Vara Cível', 'Capítulo XXX',
    '"o [réu] alegou" [...] [sic]', 'em [10/03/2020]', '[texto](https://x.y/a)', '- [ ] pendência', '- [x] feito',
    '____________________\nAdvogado', '(informe de rendimentos)', '(escolha do credor)', '(confirmada pela perícia)',
    'alternativamente, requer o leilão', 'a alienação por iniciativa particular ou em leilão judicial', 'R$ 1.500,00', 'o exequente pode escolher',
  ]) {
    assert.deepEqual(acharMarcadores(s), [], s);
  }
});

test('política: repro da alienação é negada em pecas/; peça completa e correção de lacuna passam', () => {
  const peca = `${CASO}/pecas/alienacao.md`;
  const lacuna = 'Requer a alienação por [leilão / iniciativa particular] do imóvel de matrícula [PREENCHER].';
  const r = classificar(ctx(), 'Write', { file_path: peca, content: lacuna });
  assert.equal(r.acao, 'negar');
  assert.equal(r.tipo, 'peca-com-lacuna');
  assert.match(r.motivo, /pergunte ao advogado antes de redigir/);
  assert.equal(decisaoParaHook(r).permissionDecision, 'deny');
  assert.equal(classificar(ctx(), 'Edit', { file_path: peca, old_string: 'a', new_string: 'valor de R$ ____' }).acao, 'negar');
  assert.equal(classificar(ctx(), 'MultiEdit', { file_path: peca, edits: [{ old_string: 'a', new_string: 'ok' }, { old_string: 'b', new_string: '[inserir]' }] }).acao, 'negar');

  assert.equal(classificar(ctx(), 'Write', { file_path: peca, content: 'Requer a alienação por iniciativa particular do imóvel de matrícula 12.345.' }).tipo, 'editar-peca');
  assert.equal(classificar(ctx(), 'Edit', { file_path: peca, old_string: '[PREENCHER]', new_string: '12.345' }).tipo, 'editar-peca');
  assert.equal(classificar(ctx(), 'Write', { file_path: `${CASO}/DOSSIE.md`, content: 'Pendente: [inserir matrícula]' }).tipo, 'editar-peca');
});

test('política: a barreira não afrouxa nada e, no Windows, compara sem diferenciar maiúsculas', () => {
  // Original continua negado pelo motivo original; outro caso continua pedindo cartão.
  assert.equal(classificar(ctx(), 'Write', { file_path: `${CASO}/documentos/x.md`, content: '[PREENCHER]' }).tipo, 'imutavel');
  const outro = ctx({ casos: [{ id: 'a', caminho: CASO, titulo: 'Caso A' }, { id: 'b', caminho: '/esc/civel/b-pf/caso-b', titulo: 'Caso B' }] });
  assert.equal(classificar(outro, 'Write', { file_path: '/esc/civel/b-pf/caso-b/pecas/x.md', content: 'completa' }).tipo, 'outro-caso');
  // No demo a escrita segue negada como antes.
  assert.equal(classificar(ctx({ demo: true }), 'Write', { file_path: `${CASO}/pecas/x.md`, content: '[PREENCHER]' }).acao, 'negar');
  const win = 'C:\\Esc\\civel\\f-pf\\caso-a';
  const cw = { plataforma: 'win32', raiz: 'C:\\Esc', casoDir: win, casos: [{ id: 'a', caminho: win, titulo: 'A' }], incluidos: [] };
  assert.equal(classificar(cw, 'Write', { file_path: `${win}\\PECAS\\x.md`, content: '[inserir]' }).tipo, 'peca-com-lacuna');
});

test('fluxo real com o Claude falso: contexto com a política, lacuna bloqueada sem cartão e sem gravar', async (t) => {
  const s = await setup(t);
  const r = await s.turno('__cenario=write-pecas-lacuna__', { cartoes: { 'editar-peca': 'uma-vez' } });
  assert.deepEqual(r.cartoes, []);
  assert.deepEqual(executados(readLog(s.logFile)), []);
  const execucao = readLog(s.logFile).find((l) => l.args);
  const ctxArq = execucao.args[execucao.args.indexOf('--append-system-prompt-file') + 1];
  assert.ok(fs.readFileSync(ctxArq, 'utf8').includes(POLITICA_REDACAO));
  assert.ok(fs.readFileSync(path.join(s.casoA.caminho, 'CLAUDE.md'), 'utf8').includes('Antes de redigir qualquer peça'));
});

test('segunda barreira: sem regras nem hooks no CLI, o servidor dos cartões nega a peça com lacuna', async (t) => {
  const s = await setup(t, { env: { FAKE_CLAUDE_SEM_REGRAS: '1' } });
  const r = await s.turno('__cenario=write-pecas-lacuna__', { cartoes: { 'editar-peca': 'uma-vez' } });
  assert.deepEqual(r.cartoes, []);
  assert.deepEqual(r.entries.filter((e) => e.kind === 'bloqueio').map((e) => e.tipo), ['peca-com-lacuna']);
  assert.deepEqual(executados(readLog(s.logFile)), []);
});

test('claudeCaso e claudeRaiz seguem sem documento do cliente', () => {
  const txt = claudeCaso({ titulo: 'x', area: 'civel' }, { nome: 'Fulano', documento: '123.456.789-09' }) + claudeRaiz();
  assert.ok(!txt.includes('123.456.789-09'));
  assert.match(claudeRaiz(), /já pediu expressamente para olhar aquele caso, não peça de novo/);
});
