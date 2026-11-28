'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const datajud = require('../src/integracoes/datajud');
const jusbrasil = require('../src/integracoes/jusbrasil');
const { lerCredenciais, salvarCredenciais, visaoPublica } = require('../src/integracoes/credenciais');
const { montarMarkdown } = require('../src/integracoes/movimentacoes');
const { modInstalado } = require('../src/integracoes/mod');
const { gerarSettings, validarSettings } = require('../src/permissoes/settings');
const { classificar } = require('../src/permissoes/politica');
const { setup } = require('./app-helpers');
const { tmpDir, cnjValido } = require('./helpers');

// Resposta no formato da documentação do DataJud (hits.hits[]._source), com dados inventados.
const HIT_DATAJUD = {
  numeroProcesso: '00012345620248160001', tribunal: 'TJPR', grau: 'G1', dataAjuizamento: '20240115000000',
  classe: { codigo: 7, nome: 'Procedimento Comum Cível' }, orgaoJulgador: { codigo: 1, nome: '1ª Vara Cível de Curitiba' },
  assuntos: [{ codigo: 1, nome: 'Indenização por Dano Moral' }],
  movimentos: [
    { codigo: 26, nome: 'Distribuição', dataHora: '2024-01-15T10:00:00.000Z', complementosTabelados: [{ nome: 'tipo de distribuição', descricao: 'sorteio' }] },
    { codigo: 11010, nome: 'Mero expediente', dataHora: '2024-03-02T14:30:00.000Z' },
  ],
};

function respostaFalsa(status, corpo) {
  return { status, ok: status >= 200 && status < 300, json: async () => corpo };
}

test('DataJud: tribunal descoberto pelo número CNJ (J e TR)', () => {
  assert.equal(datajud.aliasDoNumero('0001234-56.2024.8.16.0001'), 'tjpr');
  assert.equal(datajud.aliasDoNumero('0001234-56.2024.8.26.0100'), 'tjsp');
  assert.equal(datajud.aliasDoNumero('0001234-56.2024.8.07.0001'), 'tjdft');
  assert.equal(datajud.aliasDoNumero('0001234-56.2024.4.04.7000'), 'trf4');
  assert.equal(datajud.aliasDoNumero('0001234-56.2024.5.09.0001'), 'trt9');
  assert.equal(datajud.aliasDoNumero('0001234-56.2024.5.00.0000'), 'tst');
  assert.equal(datajud.aliasDoNumero('0001234-56.2024.6.16.0001'), 'tre-pr');
  assert.equal(datajud.aliasDoNumero('0001234-56.2024.3.00.0000'), 'stj');
  assert.equal(datajud.aliasDoNumero('0001234-56.2024.9.26.0001'), 'tjmsp');
  assert.equal(datajud.aliasDoNumero('0001234-56.2024.1.00.0000'), null); // STF não está no DataJud
  assert.throws(() => datajud.aliasDoNumero('123'), /20 dígitos/);
});

test('DataJud: requisição POST com APIKey no cabeçalho e o número só com dígitos; sem chave, nada sai', () => {
  const r = datajud.montarRequisicao({ numero: '0001234-56.2024.8.16.0001', chave: 'chave-de-teste' });
  assert.equal(r.url, 'https://api-publica.datajud.cnj.jus.br/api_publica_tjpr/_search');
  assert.equal(r.init.method, 'POST');
  assert.equal(r.init.headers.Authorization, 'APIKey chave-de-teste');
  assert.deepEqual(JSON.parse(r.init.body).query, { match: { numeroProcesso: '00012345620248160001' } });
  assert.throws(() => datajud.montarRequisicao({ numero: '0001234-56.2024.8.16.0001' }), (e) => e.codigo === 'sem-chave');
  assert.throws(() => datajud.montarRequisicao({ numero: '0001234-56.2024.1.00.0000', chave: 'x' }), (e) => e.codigo === 'tribunal');
  assert.equal(datajud.montarRequisicao({ numero: '0001234-56.2024.1.00.0000', chave: 'x', alias: 'TJPR' }).tribunal, 'tjpr');
  assert.throws(() => datajud.montarRequisicao({ numero: '0001234-56.2024.8.16.0001', chave: 'x', alias: '../admin' }), (e) => e.codigo === 'tribunal');
});

test('DataJud: lê hits e movimentos (mais recente primeiro); 401 vira aviso de chave trocada', async () => {
  let chamado = null;
  const fetch = async (url, init) => { chamado = { url, init }; return respostaFalsa(200, { hits: { hits: [{ _source: HIT_DATAJUD }] } }); };
  const r = await datajud.consultarProcesso({ numero: '0001234-56.2024.8.16.0001', chave: 'k', fetch });
  assert.match(chamado.url, /api_publica_tjpr/);
  assert.equal(r.processos.length, 1);
  const p = r.processos[0];
  assert.equal(p.classe, 'Procedimento Comum Cível');
  assert.equal(p.movimentos[0].nome, 'Mero expediente');
  assert.deepEqual(p.movimentos[1].complementos, ['tipo de distribuição: sorteio']);
  await assert.rejects(datajud.consultarProcesso({ numero: '0001234-56.2024.8.16.0001', chave: 'k', fetch: async () => respostaFalsa(401, {}) }), (e) => e.codigo === 'chave' && /wiki do DataJud/.test(e.message));
  await assert.rejects(datajud.consultarProcesso({ numero: '0001234-56.2024.8.16.0001', chave: 'k', fetch: async () => { throw new Error('offline'); } }), (e) => e.codigo === 'rede');
});

test('Jusbrasil: GET tribproc com Bearer, só em host oficial; partes nunca entram no resultado', async () => {
  const r = jusbrasil.montarRequisicao({ numero: '00012345620248160001', token: 't0k3n' });
  assert.equal(r.url, 'https://op.digesto.com.br/api/base-judicial/tribproc/0001234-56.2024.8.16.0001?tipo_numero=5');
  assert.equal(r.init.headers.Authorization, 'Bearer t0k3n');
  assert.throws(() => jusbrasil.montarRequisicao({ numero: '00012345620248160001' }), (e) => e.codigo === 'sem-token');
  assert.throws(() => jusbrasil.montarRequisicao({ numero: '00012345620248160001', token: 't', base: 'https://evil.example.com' }), (e) => e.codigo === 'base');
  assert.throws(() => jusbrasil.montarRequisicao({ numero: '00012345620248160001', token: 't', base: 'http://op.digesto.com.br' }), (e) => e.codigo === 'base');

  const corpo = { numero: '0001234-56.2024.8.16.0001', tribunal: 'TJPR', vara: '1ª Vara', classeNatureza: 'Ação', situacao: 'Ativo', partes: [['Fulano', '123.456.789-09']], movs: [['2024-02-01', 'Despacho', 'Cite-se.'], ['2024-03-01', 'Decisão', 'Defiro.']] };
  const res = await jusbrasil.consultarProcesso({ numero: '00012345620248160001', token: 't', fetch: async () => respostaFalsa(200, corpo) });
  assert.equal(res.processos[0].movimentos[0].texto, 'Defiro.');
  assert.ok(!JSON.stringify(res).includes('123.456.789-09'));
  await assert.rejects(jusbrasil.consultarProcesso({ numero: '00012345620248160001', token: 't', fetch: async () => respostaFalsa(403, {}) }), (e) => e.codigo === 'contrato');
  await assert.rejects(jusbrasil.consultarProcesso({ numero: '00012345620248160001', token: 't', fetch: async () => respostaFalsa(429, {}) }), (e) => e.codigo === 'limite');
  assert.deepEqual(await jusbrasil.consultarProcesso({ numero: '00012345620248160001', token: 't', fetch: async () => respostaFalsa(404, {}) }), { processos: [] });
});

test('credenciais: arquivo 0600 na pasta de dados, variável de ambiente vence, a tela só vê os 4 últimos', (t) => {
  const d = tmpDir(t);
  salvarCredenciais(d, { datajud: { chave: 'abcdefghijKLMN' }, jusbrasil: { token: 'tokentokentoken1234' } });
  if (process.platform !== 'win32') assert.equal(fs.statSync(path.join(d, 'integracoes.json')).mode & 0o777, 0o600);
  const vis = visaoPublica(lerCredenciais(d, {}));
  assert.deepEqual(vis.datajud, { configurada: true, origem: 'arquivo', final: '••••KLMN' });
  assert.ok(!JSON.stringify(vis).includes('abcdefghij'));
  assert.equal(lerCredenciais(d, { WRAPADV_DATAJUD_KEY: 'do-ambiente' }).datajud.chave, 'do-ambiente');
  salvarCredenciais(d, { datajud: { chave: null } });
  assert.equal(lerCredenciais(d, {}).datajud.chave, '');
  assert.equal(lerCredenciais(d, {}).jusbrasil.token, 'tokentokentoken1234');
  assert.throws(() => salvarCredenciais(d, { jusbrasil: { token: 'a\nb' } }), /inválido/);
});

test('MOVIMENTACOES.md: tabela com datas no formato brasileiro e aviso para conferir no tribunal', () => {
  const md = montarMarkdown({ fonte: 'datajud', numero: '0001234-56.2024.8.16.0001', processos: [datajud.normalizarProcesso(HIT_DATAJUD)], consultadoEm: new Date('2026-11-28T12:00:00Z') });
  assert.match(md, /Fonte: DataJud/);
  assert.match(md, /\| 02\/03\/2024 14:30 \| Mero expediente \|/);
  assert.match(md, /Ajuizamento: 15\/01\/2024/);
  assert.match(md, /Confira no sistema do tribunal/);
});

test('assistente jurídico: detectado pelo config.json; sessão recebe escritório e layout; política protege a memória', (t) => {
  const d = tmpDir(t);
  assert.equal(modInstalado({ CLAUDE_CONFIG_DIR: d }), false);
  fs.mkdirSync(path.join(d, 'advogado'), { recursive: true });
  fs.writeFileSync(path.join(d, 'advogado', 'config.json'), '{}');
  assert.equal(modInstalado({ CLAUDE_CONFIG_DIR: d }), true);

  const BASE = { modo: 'perguntar', raiz: '/esc', casoDir: '/esc/civel/silva-pf/caso-a', estiloDir: '/esc/ESTILO', indicePath: '/d/indice.json', incluidosPath: '/d/inc.json', dataDir: '/d', plataforma: 'linux' };
  const sem = gerarSettings(BASE);
  assert.equal(sem.env.ADVOGADO_LAYOUT, undefined);
  const com = gerarSettings({ ...BASE, mod: true });
  assert.equal(com.env.ADVOGADO_ESCRITORIO, '/esc');
  assert.equal(com.env.ADVOGADO_LAYOUT, 'wrapadv');
  assert.equal(com.env.WRAPADV_MOD, '1');
  assert.ok(com.permissions.allow.includes('Read(///esc/MEMORIA/**)'));
  assert.ok(validarSettings(com).ok, validarSettings(com).erros.join('; '));
  assert.equal(gerarSettings({ ...BASE, mod: true, demo: true }).env.ADVOGADO_LAYOUT, undefined);

  const ctx = { plataforma: 'posix', raiz: '/esc', casoDir: '/esc/civel/silva-pf/caso-a', estiloDir: '/esc/ESTILO', dataDir: '/d', home: '/home/adv', casos: [{ id: 'a', caminho: '/esc/civel/silva-pf/caso-a', titulo: 'A' }], incluidos: [] };
  const w = (arq, content, extra = {}) => classificar({ ...ctx, ...extra }, 'Write', { file_path: arq, content }, {});
  // Sem o mod: tudo como antes (cartão).
  assert.equal(w('/esc/MEMORIA/preferencias.md', 'Prefere petições curtas.').acao, 'perguntar');
  // Com o mod: regra normal do modo, mas nunca com CPF, CNPJ ou número de processo.
  assert.equal(w('/esc/MEMORIA/preferencias.md', 'Prefere petições curtas.', { mod: true }).acao, 'neutro');
  assert.equal(w('/esc/ESTILO/perfil-de-escrita.md', 'Frases curtas.', { mod: true }).acao, 'neutro');
  assert.equal(w('/esc/MEMORIA/preferencias.md', 'Cliente CPF 123.456.789-09', { mod: true }).acao, 'negar');
  assert.equal(w('/esc/ESTILO/perfil-de-escrita.md', 'Ver processo 0001234-56.2024.8.16.0001', { mod: true }).acao, 'negar');
  assert.equal(w('/esc/MEMORIA/script.sh', 'x', { mod: true }).acao, 'perguntar');
  assert.equal(w('/esc/ESTILO/amostras/peca.md', 'x', { mod: true }).acao, 'negar');
  assert.equal(w('/esc/WIKI/paginas/x.md', 'x', { mod: true }).acao, 'perguntar');
  assert.equal(classificar({ ...ctx, mod: true }, 'Read', { file_path: '/esc/WIKI/paginas/x.md' }, {}).acao, 'neutro');
  assert.equal(classificar({ ...ctx, mod: true }, 'Read', { file_path: '/esc/outra/pasta.md' }, {}).acao, 'perguntar');
});

test('rotas: chaves mascaradas, consulta só com número do caso, MOVIMENTACOES.md gravado no caso', async (t) => {
  let ultima = null;
  const fetchExterno = async (url, init) => { ultima = { url, init }; return respostaFalsa(200, { hits: { hits: [{ _source: HIT_DATAJUD }] } }); };
  const { req, ok, casoA, dataDir, app } = await setup(t, { appOpts: { fetchExterno } });

  const vazio = ok(await req('GET', '/api/integracoes'), 'integracoes');
  assert.equal(vazio.datajud.configurada, false);
  const semChave = await req('POST', `/api/casos/${casoA.id}/movimentacoes`, { body: { fonte: 'datajud' } });
  assert.equal(semChave.status, 400);
  assert.equal(semChave.json.codigo, 'sem-chave');
  assert.equal(ultima, null);

  const salvo = ok(await req('PUT', '/api/integracoes', { body: { datajud: { chave: 'chave-publica-teste-1234' } } }), 'salvar');
  assert.equal(salvo.datajud.final, '••••1234');
  assert.ok(!JSON.stringify(salvo).includes('chave-publica'));

  const r = ok(await req('POST', `/api/casos/${casoA.id}/movimentacoes`, { body: { fonte: 'datajud' } }), 'movimentacoes');
  assert.equal(r.movimentacoes, 2);
  // O caso de teste é da Justiça do Trabalho (J=5, TR=12): TRT12.
  assert.equal(ultima.url, 'https://api-publica.datajud.cnj.jus.br/api_publica_trt12/_search');
  assert.equal(JSON.parse(ultima.init.body).query.match.numeroProcesso, cnjValido().replace(/\D/g, ''));
  const md = fs.readFileSync(path.join(casoA.caminho, 'MOVIMENTACOES.md'), 'utf8');
  assert.match(md, /Mero expediente/);
  // A chave não aparece em nenhum arquivo do caso nem nos logs do app.
  assert.ok(!md.includes('chave-publica'));
  const logs = fs.readdirSync(app.store.logsDir()).map((f) => fs.readFileSync(path.join(app.store.logsDir(), f), 'utf8')).join('\n');
  assert.ok(!logs.includes('chave-publica'));
  assert.ok(fs.existsSync(path.join(dataDir, 'integracoes.json')));

  const jb = await req('POST', `/api/casos/${casoA.id}/movimentacoes`, { body: { fonte: 'jusbrasil' } });
  assert.equal(jb.status, 400);
  assert.equal(jb.json.codigo, 'sem-token');
  assert.equal((await req('POST', `/api/casos/${casoA.id}/movimentacoes`, { body: { fonte: 'outra' } })).status, 400);
});
