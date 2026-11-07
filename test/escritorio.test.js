'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { tmpDir, cnjValido, hashArvore } = require('./helpers');
const { prepararRaiz, criarCliente, criarCaso, SUBPASTAS_CASO } = require('../src/escritorio/criar');
const { validarCnj } = require('../src/escritorio/cnj');
const { varrer, tambemEm, textoTambemEm, arvore } = require('../src/escritorio/varredura');
const { adotarNoLugar } = require('../src/escritorio/adotar');
const { detectarNuvem } = require('../src/escritorio/nuvem');
const { slugify, slugCliente, avisoCaminhoLongo } = require('../src/escritorio/slug');
const { escreverEntreMarcas, INICIO, FIM } = require('../src/escritorio/claudemd');
const { incluirCaso, lerIncluidos, removerCaso } = require('../src/escritorio/incluidos');
const { resolverMencoes, sugerirInclusao, anexoDoPrompt } = require('../src/escritorio/mencoes');
const { mascararDocumento } = require('../src/escritorio/documento');
const { areaValida, AREAS } = require('../src/escritorio/areas');

test('CNJ: formato, dígito verificador módulo 97 e segmento J', () => {
  const ok = cnjValido();
  const v = validarCnj(ok);
  assert.equal(v.valido, true);
  assert.deepEqual(v.areasSugeridas, ['trabalhista']);
  assert.equal(validarCnj(ok.replace(/\D/g, '')).numero, ok); // sem pontuação
  const errado = ok.replace(/-\d{2}\./, (m) => (m === '-19.' ? '-20.' : '-19.'));
  assert.equal(validarCnj(errado).valido, false);
  assert.match(validarCnj(errado).motivo, /Dígito verificador/);
  assert.equal(validarCnj('123').valido, false);
  assert.equal(validarCnj('0001234-19.2024.0.12.0001').valido, false); // J inválido
  assert.ok(validarCnj(cnjValido('0000002', '8', '24', '0100')).areasSugeridas.includes('civel'));
});

test('aceite 1: criar cliente PF e caso com CNJ gera a árvore do §2.2; CNJ errado é recusado', (t) => {
  const raiz = path.join(tmpDir(t), 'Escritório');
  const { cliente, slug } = criarCliente(raiz, { tipo: 'PF', nome: 'Fulano de Tal', documento: '123.456.789-09', areas: ['trabalhista'] });
  assert.equal(slug, 'fulano-de-tal-pf');
  assert.ok(fs.existsSync(path.join(raiz, '_cadastro/clientes/fulano-de-tal-pf/cliente.json')));
  assert.ok(fs.existsSync(path.join(raiz, '_cadastro/clientes/fulano-de-tal-pf/documentos-pessoais')));
  const atalho = JSON.parse(fs.readFileSync(path.join(raiz, 'trabalhista/fulano-de-tal-pf/cliente.json'), 'utf8'));
  assert.deepEqual(atalho, { clienteId: cliente.id, area: 'trabalhista' });

  assert.throws(() => criarCaso(raiz, { clienteId: cliente.id, area: 'trabalhista', assunto: 'horas extras', numeroCnj: '0001234-00.2024.5.12.0001' }), (e) => e.status === 400 && /Dígito verificador/.test(e.message));
  assert.ok(!fs.existsSync(path.join(raiz, 'trabalhista/fulano-de-tal-pf/0001234-00.2024.5.12.0001-horas-extras')));

  const cnj = cnjValido();
  const { caso, casoDir } = criarCaso(raiz, { clienteId: cliente.id, area: 'trabalhista', assunto: 'Horas extras', titulo: 'Horas extras — Fulano x Acme Comércio Ltda', numeroCnj: cnj, parteContraria: [{ nome: 'Acme Comércio Ltda', tipo: 'PJ' }] });
  assert.equal(path.basename(casoDir), `${cnj}-horas-extras`);
  for (const sub of SUBPASTAS_CASO) assert.ok(fs.statSync(path.join(casoDir, sub)).isDirectory(), sub);
  for (const f of ['caso.json', 'CLAUDE.md', 'DOSSIE.md', 'HANDOFF.md', 'PRAZOS.md']) assert.ok(fs.existsSync(path.join(casoDir, f)), f);
  assert.equal(caso.numeroCnj, cnj);
  assert.equal(caso.claude.modo, null);

  // CLAUDE.md por nível, com marcas e sem CPF
  const claudeRaiz = fs.readFileSync(path.join(raiz, 'CLAUDE.md'), 'utf8');
  assert.ok(claudeRaiz.includes(INICIO) && claudeRaiz.includes(FIM));
  assert.ok(claudeRaiz.includes('@ESTILO/perfil-de-escrita.md'));
  for (const f of [path.join(raiz, 'trabalhista/CLAUDE.md'), path.join(raiz, 'trabalhista/fulano-de-tal-pf/CLAUDE.md'), path.join(casoDir, 'CLAUDE.md')]) {
    const txt = fs.readFileSync(f, 'utf8');
    assert.ok(txt.includes(INICIO), f);
    assert.ok(!txt.includes('123.456.789-09'), `CPF vazou em ${f}`);
  }
  assert.match(fs.readFileSync(path.join(casoDir, 'CLAUDE.md'), 'utf8'), /DOSSIE\.md, HANDOFF\.md e autos-md\/INDICE\.md/);

  // caso sem processo: AAAA-seq-assunto
  const { casoDir: c2 } = criarCaso(raiz, { clienteId: cliente.id, area: 'trabalhista', assunto: 'Consulta inicial' }, { agora: '2026-10-26T12:00:00Z' });
  assert.equal(path.basename(c2), '2026-001-consulta-inicial');
  const { casoDir: c3 } = criarCaso(raiz, { clienteId: cliente.id, area: 'trabalhista', assunto: 'Outra' }, { agora: '2026-10-26T12:00:00Z' });
  assert.equal(path.basename(c3), '2026-002-outra');
});

test('aceite 3: mesmo cliente em duas áreas tem uma ficha só e mostra "Também em"', (t) => {
  const raiz = path.join(tmpDir(t), 'Esc');
  const a = criarCliente(raiz, { tipo: 'PF', nome: 'Fulano de Tal', areas: ['trabalhista'] });
  const b = criarCliente(raiz, { tipo: 'PF', nome: 'fulano de tal', areas: ['civel'] });
  assert.equal(a.cliente.id, b.cliente.id);
  assert.equal(fs.readdirSync(path.join(raiz, '_cadastro/clientes')).length, 1);
  criarCaso(raiz, { clienteId: a.cliente.id, area: 'trabalhista', assunto: 'x', numeroCnj: cnjValido() });
  criarCaso(raiz, { clienteId: a.cliente.id, area: 'civel', assunto: 'cobranca aluguel' });
  criarCaso(raiz, { clienteId: a.cliente.id, area: 'civel', assunto: 'outra cobranca' });
  const indice = varrer(raiz);
  assert.equal(indice.clientes.length, 1);
  assert.equal(indice.casos.length, 3);
  const te = tambemEm(indice, a.cliente.id, 'trabalhista');
  assert.deepEqual(te.map((x) => [x.area, x.casos]), [['civel', 2]]);
  assert.equal(textoTambemEm(te), 'Também em: Cível (2)');
  assert.equal(textoTambemEm(tambemEm(indice, a.cliente.id, 'civel')), 'Também em: Trabalhista (1)');
  assert.equal(indice.clientes[0].documentoMascarado, '');
  assert.equal(arvore(indice).length, 2);
  // mesmo nome mas tipo diferente → outra ficha
  const pj = criarCliente(raiz, { tipo: 'PJ', nome: 'Fulano de Tal', areas: [] });
  assert.notEqual(pj.cliente.id, a.cliente.id);
});

test('aceite 2: adotar no lugar não move nem altera nada além do caso.json (hash da árvore)', (t) => {
  const raiz = tmpDir(t);
  const clienteDir = path.join(raiz, 'Clientes antigos', 'Beltrano da Silva');
  const casoDir = path.join(clienteDir, 'Processo 123 - cobrança');
  fs.mkdirSync(path.join(casoDir, 'Petições'), { recursive: true });
  fs.writeFileSync(path.join(casoDir, 'Petições', 'inicial.docx'), 'conteudo fictício');
  fs.writeFileSync(path.join(casoDir, 'leia-me.txt'), 'nota');
  fs.writeFileSync(path.join(clienteDir, 'cliente.json'), JSON.stringify({ versao: 1, id: 'cli-existente', tipo: 'PF', nome: 'Beltrano da Silva', nomeExibicao: 'Beltrano da Silva' }));
  const antes = hashArvore(raiz);
  const r = adotarNoLugar({ casoDir, area: 'civel', titulo: 'Cobrança — Beltrano', numeroCnj: cnjValido('0004321', '8', '24', '0100') });
  const depois = hashArvore(raiz);
  const novos = Object.keys(depois).filter((k) => !(k in antes));
  assert.deepEqual(novos, ['Clientes antigos/Beltrano da Silva/Processo 123 - cobrança/caso.json']);
  for (const [k, h] of Object.entries(antes)) assert.equal(depois[k], h, `${k} mudou`);
  assert.equal(r.caso.adotado, true);
  assert.equal(r.caso.clienteId, 'cli-existente');
  assert.deepEqual(r.escritos.map((p) => path.basename(p)), ['caso.json']);
  assert.throws(() => adotarNoLugar({ casoDir, area: 'civel' }), (e) => e.status === 409);
  // cliente novo: grava só caso.json e cliente.json (dentro de pastas existentes)
  const c2 = path.join(raiz, 'Outro', 'Ciclano', 'Pasta');
  fs.mkdirSync(c2, { recursive: true });
  const a2 = hashArvore(raiz);
  adotarNoLugar({ casoDir: c2, area: 'trabalhista', cliente: { tipo: 'PF', nome: 'Ciclano' } });
  const d2 = hashArvore(raiz);
  assert.deepEqual(Object.keys(d2).filter((k) => !(k in a2)).sort(), ['Outro/Ciclano/Pasta/caso.json', 'Outro/Ciclano/cliente.json']);
  // a varredura enxerga os dois casos adotados, com a ficha no lugar
  const idx = varrer(raiz);
  assert.equal(idx.casos.length, 2);
  assert.ok(idx.casos.every((c) => c.adotado && c.fichaDir));
  assert.throws(() => adotarNoLugar({ casoDir: path.join(raiz, 'nao-existe'), area: 'civel' }), (e) => e.status === 400);
  const c3 = path.join(raiz, 'Outro', 'Ciclano', 'Pasta 2');
  fs.mkdirSync(c3, { recursive: true });
  assert.throws(() => adotarNoLugar({ casoDir: c3, area: 'civel', numeroCnj: '0001234-00.2024.5.12.0001' }), /inválido/);
  assert.ok(!fs.existsSync(path.join(c3, 'caso.json')));
});

test('varredura: índice reconstruível, pastas não catalogadas e raiz inexistente', (t) => {
  const raiz = path.join(tmpDir(t), 'Esc');
  prepararRaiz(raiz);
  const { cliente } = criarCliente(raiz, { tipo: 'PJ', nome: 'Acme Comércio Ltda', areas: ['civel'] });
  criarCaso(raiz, { clienteId: cliente.id, area: 'civel', assunto: 'contrato' });
  fs.mkdirSync(path.join(raiz, 'civel', 'acme-comercio-ltda-pj', 'Pasta velha'), { recursive: true });
  const a = varrer(raiz);
  const b = varrer(raiz);
  assert.deepEqual({ ...a, geradoEm: 0 }, { ...b, geradoEm: 0 });
  assert.equal(a.naoCatalogadas.length, 1);
  assert.equal(a.naoCatalogadas[0].nome, 'Pasta velha');
  assert.equal(varrer(path.join(raiz, 'nada')).casos.length, 0);
  assert.equal(varrer(raiz, { ignorados: [a.naoCatalogadas[0].caminho] }).naoCatalogadas.length, 0);
  assert.equal(a.areas.find((x) => x.id === 'civel').casos, 1);
});

test('CLAUDE.md entre marcas preserva o que está fora', (t) => {
  const f = path.join(tmpDir(t), 'CLAUDE.md');
  fs.writeFileSync(f, 'Minhas notas antigas\n');
  escreverEntreMarcas(f, 'versão 1');
  assert.match(fs.readFileSync(f, 'utf8'), /^<!-- wrapadv:inicio -->\nversão 1\n<!-- wrapadv:fim -->\n\nMinhas notas antigas/);
  fs.appendFileSync(f, '\nNotas depois\n');
  escreverEntreMarcas(f, 'versão 2');
  const txt = fs.readFileSync(f, 'utf8');
  assert.ok(txt.includes('versão 2') && !txt.includes('versão 1'));
  assert.ok(txt.includes('Minhas notas antigas') && txt.includes('Notas depois'));
  assert.equal(escreverEntreMarcas(f, 'versão 2'), false);
});

test('nuvem: OneDrive, Google Drive, Dropbox e iCloud em Windows e POSIX', () => {
  const nuvem = [
    ['C:\\Users\\Fulano\\OneDrive - Escritório\\Clientes', 'OneDrive'], ['C:\\Users\\Fulano\\OneDrive\\x', 'OneDrive'],
    ['G:\\Meu Drive\\Casos', 'Google Drive'], ['G:\\My Drive\\Casos', 'Google Drive'], ['/Users/f/Library/CloudStorage/GoogleDrive-f@x.com/Meu Drive/c', 'Google Drive'],
    ['C:\\Users\\F\\Google Drive\\x', 'Google Drive'], ['C:\\Users\\F\\Dropbox\\Casos', 'Dropbox'],
    ['/Users/f/Library/Mobile Documents/com~apple~CloudDocs/Casos', 'iCloud'], ['/Users/f/iCloudDrive/Casos', 'iCloud'],
  ];
  for (const [p, s] of nuvem) assert.deepEqual([p, detectarNuvem(p).servico], [p, s]);
  for (const p of ['C:\\Users\\F\\Documentos\\Casos', '/home/f/escritorio', '', 'C:\\Users\\F\\Meus Drives\\x']) assert.equal(detectarNuvem(p).emNuvem, false, p);
  assert.match(detectarNuvem('C:\\Users\\F\\OneDrive\\x').aviso, /OneDrive/);
});

test('slug e utilitários', () => {
  assert.equal(slugify('Ação de Cobrança & Execução'), 'acao-de-cobranca-e-execucao');
  assert.equal(slugCliente('Acme Comércio Ltda', 'PJ'), 'acme-comercio-ltda-pj');
  assert.ok(slugCliente('x'.repeat(100), 'PF').length <= 40);
  assert.equal(slugify('CON'), 'con-x');
  assert.equal(slugify('???'), 'sem-nome');
  assert.ok(avisoCaminhoLongo('a'.repeat(201)));
  assert.equal(avisoCaminhoLongo('a'.repeat(200)), null);
  assert.equal(mascararDocumento('123.456.789-09'), '***.456.***-**');
  assert.equal(mascararDocumento('12.345.678/0001-95'), '**.345.***/****-**');
  assert.equal(AREAS.length, 12);
  assert.ok(areaValida('familia-e-sucessoes') && !areaValida('../x'));
  assert.ok(AREAS.filter((a) => a.sigiloReforcado).map((a) => a.id).sort().join() === 'criminal,familia-e-sucessoes,previdenciario');
});

test('incluidos.json: gravação, idempotência, origem validada, remoção', (t) => {
  const arq = path.join(tmpDir(t), 's', 'incluidos.json');
  assert.deepEqual(lerIncluidos(arq), []);
  const r = incluirCaso(arq, { casoId: 'b', caminho: '/esc/b', origem: 'botao', titulo: 'B' }, { agora: () => '2026-10-26T12:00:00Z' });
  assert.equal(r.novo, true);
  assert.equal(incluirCaso(arq, { casoId: 'b', caminho: '/esc/b', origem: 'cartao' }).novo, false);
  assert.deepEqual(lerIncluidos(arq), [{ casoId: 'b', caminho: '/esc/b', titulo: 'B', origem: 'botao', em: '2026-10-26T12:00:00Z' }]);
  assert.throws(() => incluirCaso(arq, { casoId: 'c', caminho: '/c', origem: 'texto' }), /Origem/);
  assert.deepEqual(removerCaso(arq, 'b'), []);
});

test('menções: ids estruturados resolvem; texto livre só sugere', () => {
  const indice = {
    clientes: [{ id: 'k1', nome: 'Beltrano da Silva' }],
    casos: [
      { id: 'a', titulo: 'Caso A', caminho: '/esc/a', clienteId: 'k1', numeroCnj: '0001234-19.2024.5.12.0001' },
      { id: 'b', titulo: 'Cobrança Beltrano x Acme', caminho: '/esc/b', clienteId: 'k1' },
    ],
  };
  const r = resolverMencoes(indice, [{ casoId: 'b' }, 'b', { casoId: 'zzz' }, { casoId: 123 }, null]);
  assert.deepEqual(r.map((c) => c.id), ['b']);
  assert.equal(anexoDoPrompt(r), '(o advogado incluiu o caso Cobrança Beltrano x Acme: /esc/b)');
  assert.deepEqual(sugerirInclusao('olha o caso cobranca beltrano x acme', indice).map((s) => s.casoId), ['b']);
  assert.equal(sugerirInclusao('veja o processo 00012341920245120001', indice)[0].casoId, 'a');
  assert.deepEqual(sugerirInclusao('olha o caso cobranca beltrano x acme', indice, { excluir: ['b'] }).map((s) => s.casoId), []);
  assert.deepEqual(sugerirInclusao('nada a ver', indice), []);
});

test('contexto em camadas: CLAUDE.md de cada nível da raiz + perfil, sem os @imports (o CLI não os carrega com --setting-sources user)', (t) => {
  const { montarContexto, niveisAcima } = require('../src/escritorio/contexto');
  const raiz = path.join(tmpDir(t), 'Esc');
  const { cliente } = criarCliente(raiz, { tipo: 'PF', nome: 'Fulano de Tal', documento: '123.456.789-09', areas: ['trabalhista'] });
  const { casoDir } = criarCaso(raiz, { clienteId: cliente.id, area: 'trabalhista', assunto: 'x', numeroCnj: cnjValido() });
  fs.writeFileSync(path.join(raiz, 'ESTILO', 'perfil-de-escrita.md'), '# Perfil\n\nMARCADOR-PERFIL\n');
  assert.deepEqual(niveisAcima(raiz, casoDir).map((d) => path.relative(raiz, d)), ['', 'trabalhista', path.join('trabalhista', 'fulano-de-tal-pf')]);
  const ctx = montarContexto({ raiz, casoDir });
  assert.match(ctx, /Instruções do nível: escritório/);
  assert.match(ctx, /Instruções do nível: trabalhista\n/);
  assert.match(ctx, /Instruções do nível: trabalhista\/fulano-de-tal-pf/);
  assert.match(ctx, /MARCADOR-PERFIL/);
  assert.ok(!ctx.includes('@ESTILO'));
  assert.ok(!ctx.includes('123.456.789-09'));
  assert.ok(!ctx.includes('Caso:')); // o CLAUDE.md do caso o CLI carrega sozinho (cwd)
  assert.ok(!montarContexto({ raiz: null, casoDir }).includes('Instruções do nível'));
  assert.ok(!montarContexto({ raiz, casoDir: path.dirname(raiz) }).includes('Instruções do nível'));
});
