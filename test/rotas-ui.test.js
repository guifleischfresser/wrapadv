'use strict';
// Rotas que a interface usa para a tela do caso: arquivos, resumo (DOSSIÊ + prazos) e a raiz do mod.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { setup } = require('./app-helpers');

test('arquivos do caso: só nomes por subpasta, sem caminhos nem arquivos ocultos', async (t) => {
  const { casoB, req } = await setup(t);
  fs.writeFileSync(path.join(casoB.caminho, 'pecas', 'contestacao.md'), 'texto fictício');
  fs.writeFileSync(path.join(casoB.caminho, 'pecas', '.oculto'), 'x');
  const r = await req('GET', `/api/casos/${casoB.id}/arquivos`);
  assert.equal(r.status, 200);
  const pecas = r.json.find((p) => p.nome === 'pecas');
  assert.equal(pecas.total, 1);
  assert.equal(pecas.itens[0].nome, 'contestacao.md');
  assert.equal(pecas.itens[0].tamanho, Buffer.byteLength("texto fictício"));
  assert.ok(r.json.find((p) => p.nome === 'documentos').itens.some((i) => i.nome === 'segredo.txt'));
  assert.equal(r.json.find((p) => p.nome === 'provas').total, 0);
  assert.ok(!r.text.includes(casoB.caminho));
  assert.equal((await req('GET', '/api/casos/nao-existe/arquivos')).status, 404);
});

test('resumo do caso: DOSSIÊ e linhas da tabela de prazos', async (t) => {
  const { casoA, req } = await setup(t);
  let r = (await req('GET', `/api/casos/${casoA.id}/resumo`)).json;
  assert.match(r.dossie, /DOSSIÊ/);
  assert.deepEqual(r.prazos, []);
  fs.appendFileSync(path.join(casoA.caminho, 'PRAZOS.md'), '| 12/11/2026 | Contestação | Intimação de 28/10 | aberto |\n');
  r = (await req('GET', `/api/casos/${casoA.id}/resumo`)).json;
  assert.deepEqual(r.prazos, [{ vencimento: '12/11/2026', oQueFazer: 'Contestação', origem: 'Intimação de 28/10', status: 'aberto' }]);
});

test('status informa a pasta ESCRITORIO do mod (ou nula)', async (t) => {
  const { req } = await setup(t);
  const s = (await req('GET', '/api/status?cli=0')).json;
  assert.ok('escritorio' in s.mod);
  assert.ok(s.mod.escritorio === null || typeof s.mod.escritorio === 'string');
});
