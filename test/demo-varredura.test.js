'use strict';
// Varredura do modo demo: um nível, sem conteúdo, sem gravar. Só dados fictícios em pastas temporárias.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { varrerDemo, indiceDemo, chaveDoNome, idDoCaso } = require('../src/escritorio/demo-varredura');
const { tmpDir, hashArvore } = require('./helpers');

const NFC = 'Ação Revisional';
const NFD = NFC.normalize('NFD');

/** Entradas simuladas para o que este sistema de arquivos não deixa criar (NFC + NFD, só maiúsculas). */
const pasta = (name) => ({ name, isDirectory: () => true, isSymbolicLink: () => false });
const arquivo = (name) => ({ name, isDirectory: () => false, isSymbolicLink: () => false });
const link = (name) => ({ name, isDirectory: () => false, isSymbolicLink: () => true });
const fsCom = (entradas) => ({ readdirSync: () => entradas });

/** Foto de nomes e datas: revela criar, renomear, apagar e editar, além de tocar em mtime. */
function foto(raiz) {
  const mapa = {};
  const visitar = (dir) => {
    mapa[path.relative(raiz, dir) || '.'] = fs.statSync(dir).mtimeMs;
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) visitar(p); else mapa[path.relative(raiz, p)] = fs.statSync(p).mtimeMs;
    }
  };
  visitar(raiz);
  return mapa;
}

test('raiz vazia: nenhum caso, nenhum aviso, nenhum erro', (t) => {
  const r = varrerDemo(tmpDir(t));
  assert.deepEqual(r.casos, []);
  assert.equal(r.arquivosSoltos, 0);
  assert.deepEqual(r.duplicatas, []);
  assert.equal(r.erro, null);
});

test('só arquivos soltos: são contados, ignorados e não abertos', (t) => {
  const raiz = tmpDir(t);
  fs.writeFileSync(path.join(raiz, 'contrato.pdf'), 'x');
  fs.writeFileSync(path.join(raiz, 'notas.txt'), 'y');
  const r = varrerDemo(raiz);
  assert.deepEqual(r.casos, []);
  assert.equal(r.arquivosSoltos, 2);
});

test('subpastas com acentos, ç e emoji viram casos, em ordem pt-BR; subpasta vazia também aparece', (t) => {
  const raiz = tmpDir(t);
  const nomes = ['Zélia', 'Ação Trabalhista', 'Órfãos', 'caso 10', 'caso 2', 'Execução 🧾', 'Vazia'];
  for (const n of nomes) fs.mkdirSync(path.join(raiz, n));
  const r = varrerDemo(raiz);
  assert.deepEqual(r.casos.map((c) => c.titulo), ['Ação Trabalhista', 'caso 2', 'caso 10', 'Execução 🧾', 'Órfãos', 'Vazia', 'Zélia']);
  const vazia = r.casos.find((c) => c.titulo === 'Vazia');
  assert.equal(vazia.caminho, path.join(raiz, 'Vazia'));
  assert.equal(vazia.demo, true);
  assert.equal(vazia.clienteId, null);
  for (const c of r.casos) assert.match(c.id, /^demo-[0-9a-f]{20}$/);
});

test('sem recursão: nada abaixo do primeiro nível aparece, nem caso.json é lido', (t) => {
  const raiz = tmpDir(t);
  fs.mkdirSync(path.join(raiz, 'Cliente', 'Subcaso', 'Mais fundo'), { recursive: true });
  fs.writeFileSync(path.join(raiz, 'Cliente', 'caso.json'), JSON.stringify({ id: 'x', titulo: 'NÃO USAR' }));
  const r = varrerDemo(raiz);
  assert.deepEqual(r.casos.map((c) => c.titulo), ['Cliente']);
  assert.equal(r.casos[0].id, idDoCaso(raiz, 'cliente'));
  assert.ok(!JSON.stringify(r).includes('NÃO USAR'));
  assert.ok(!JSON.stringify(r).includes('Subcaso'));
});

test('o único acesso ao disco é um readdir da raiz (fs que explode em qualquer outra chamada)', () => {
  const chamadas = [];
  const espiao = new Proxy({}, {
    get(_alvo, nome) {
      if (nome !== 'readdirSync') throw new Error(`acesso proibido: fs.${String(nome)}`);
      return (dir, opts) => {
        chamadas.push(dir);
        assert.deepEqual(opts, { withFileTypes: true });
        return [pasta('Caso A'), arquivo('solto.txt')];
      };
    },
  });
  const r = varrerDemo(path.resolve('/raiz-ficticia'), { fs: espiao });
  assert.deepEqual(chamadas, [path.resolve('/raiz-ficticia')]);
  assert.equal(r.casos.length, 1);
  assert.equal(r.arquivosSoltos, 1);
});

test('a varredura não altera nada nas pastas do fixture (conteúdo, nomes e datas iguais)', (t) => {
  const raiz = tmpDir(t);
  fs.mkdirSync(path.join(raiz, 'Ação', 'documentos'), { recursive: true });
  fs.writeFileSync(path.join(raiz, 'Ação', 'documentos', 'a.txt'), 'fictício');
  fs.writeFileSync(path.join(raiz, 'solto.txt'), 'fictício');
  fs.mkdirSync(path.join(raiz, 'Vazia'));
  const antesHash = hashArvore(raiz);
  const antesFoto = foto(raiz);
  varrerDemo(raiz);
  indiceDemo(raiz);
  assert.deepEqual(hashArvore(raiz), antesHash);
  assert.deepEqual(foto(raiz), antesFoto);
});

test('nenhum método de escrita do fs é chamado durante a varredura', (t) => {
  const raiz = tmpDir(t);
  fs.mkdirSync(path.join(raiz, 'Caso'));
  const metodos = ['writeFileSync', 'mkdirSync', 'renameSync', 'rmSync', 'rmdirSync', 'unlinkSync', 'appendFileSync', 'copyFileSync', 'readFileSync', 'openSync', 'createWriteStream', 'createReadStream'];
  const espioes = metodos.map((m) => t.mock.method(fs, m));
  varrerDemo(raiz);
  for (const [i, m] of metodos.entries()) assert.equal(espioes[i].mock.callCount(), 0, m);
});

test('NFC e NFD: casos separados, com aviso, ids estáveis e caminho exato de cada um', () => {
  const raiz = path.resolve('/raiz-ficticia');
  const r = varrerDemo(raiz, { fs: fsCom([pasta(NFC), pasta(NFD), pasta('Outra')]) });
  assert.equal(r.casos.length, 3);
  assert.equal(r.duplicatas.length, 1);
  assert.deepEqual(r.duplicatas[0].nomes, [NFC, NFC]);
  const dup = r.casos.filter((c) => c.duplicado);
  assert.equal(dup.length, 2);
  assert.notEqual(dup[0].id, dup[1].id);
  assert.deepEqual(dup.map((c) => c.caminho).sort(), [path.join(raiz, NFC), path.join(raiz, NFD)].sort());
  // Em outra leitura, em outra ordem, os ids são os mesmos.
  const r2 = varrerDemo(raiz, { fs: fsCom([pasta('Outra'), pasta(NFD), pasta(NFC)]) });
  assert.deepEqual(r2.casos.map((c) => [c.caminho, c.id]).sort(), r.casos.map((c) => [c.caminho, c.id]).sort());
  assert.equal(r.casos.find((c) => c.titulo === 'Outra').duplicado, false);
});

test('só maiúsculas diferentes (Windows, caso a caso): também não colapsa', () => {
  const r = varrerDemo(path.resolve('/raiz-ficticia'), { fs: fsCom([pasta('Caso X'), pasta('CASO X')]) });
  assert.equal(r.casos.length, 2);
  assert.equal(new Set(r.casos.map((c) => c.id)).size, 2);
  assert.deepEqual(r.duplicatas[0].nomes.sort(), ['CASO X', 'Caso X']);
});

test('id: o mesmo em NFC e NFD, sem revelar o nome; pasta sozinha não muda de id ao trocar a forma', () => {
  const raiz = path.resolve('/raiz-ficticia');
  assert.equal(chaveDoNome(NFC), chaveDoNome(NFD));
  const a = varrerDemo(raiz, { fs: fsCom([pasta(NFC)]) }).casos[0];
  const b = varrerDemo(raiz, { fs: fsCom([pasta(NFD)]) }).casos[0];
  assert.equal(a.id, b.id);
  assert.ok(!a.id.toLowerCase().includes('revisional'));
});

test('pasta de mesmo nome em outra raiz tem outro id: não herda conversa nem confirmação', () => {
  const a = varrerDemo(path.resolve('/raiz-a'), { fs: fsCom([pasta('Caso')]) }).casos[0];
  const b = varrerDemo(path.resolve('/raiz-b'), { fs: fsCom([pasta('Caso')]) }).casos[0];
  assert.notEqual(a.id, b.id);
});

test('quando a duplicata some, o que sobra não herda conversas de outra pasta', () => {
  const raiz = path.resolve('/raiz-ficticia');
  const juntos = varrerDemo(raiz, { fs: fsCom([pasta(NFC), pasta(NFD)]) });
  const sozinho = varrerDemo(raiz, { fs: fsCom([pasta(NFC)]) }).casos[0];
  for (const c of juntos.casos) assert.notEqual(c.id, sozinho.id);
});

test('links e pastas ocultas não viram casos', () => {
  const r = varrerDemo(path.resolve('/raiz-ficticia'), { fs: fsCom([pasta('.git'), link('Atalho para fora'), pasta('Caso')]) });
  assert.deepEqual(r.casos.map((c) => c.titulo), ['Caso']);
  assert.equal(r.ocultas, 1);
  assert.equal(r.links, 1);
});

test('permissão negada (EACCES e EPERM): erro claro, sem exceção, sem casos', () => {
  for (const code of ['EACCES', 'EPERM']) {
    const stub = { readdirSync: () => { throw Object.assign(new Error('negado'), { code }); } };
    const r = varrerDemo(path.resolve('/raiz-ficticia'), { fs: stub });
    assert.equal(r.erro.codigo, 'permissao');
    assert.match(r.erro.mensagem, /Sem permissão/);
    assert.deepEqual(r.casos, []);
  }
});

test('permissão negada de verdade, quando o sistema permite testar', { skip: process.platform === 'win32' || process.getuid() === 0 }, (t) => {
  const raiz = path.join(tmpDir(t), 'trancada');
  fs.mkdirSync(raiz, { mode: 0o000 });
  try {
    assert.equal(varrerDemo(raiz).erro.codigo, 'permissao');
  } finally {
    fs.chmodSync(raiz, 0o700);
  }
});

test('pasta que não existe ou arquivo no lugar da pasta: erro claro', (t) => {
  const d = tmpDir(t);
  assert.equal(varrerDemo(path.join(d, 'nao-existe')).erro.codigo, 'nao-encontrada');
  fs.writeFileSync(path.join(d, 'arquivo'), 'x');
  assert.equal(varrerDemo(path.join(d, 'arquivo')).erro.codigo, 'nao-e-pasta');
});

test('índice do demo tem o formato do índice normal e fica vazio sem raiz', (t) => {
  const raiz = tmpDir(t);
  fs.mkdirSync(path.join(raiz, 'Caso'));
  fs.writeFileSync(path.join(raiz, 'solto.txt'), 'x');
  const i = indiceDemo(raiz);
  assert.equal(i.raiz, raiz);
  assert.equal(i.casos.length, 1);
  assert.deepEqual(i.clientes, []);
  assert.deepEqual(i.naoCatalogadas, []);
  assert.equal(i.areas.find((a) => a.id === 'outros').casos, 1);
  assert.equal(i.demo.arquivosSoltos, 1);
  const sem = indiceDemo(null);
  assert.equal(sem.raiz, null);
  assert.deepEqual(sem.casos, []);
});
