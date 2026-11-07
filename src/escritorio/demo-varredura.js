'use strict';
// Varredura do modo demo: lista SÓ as entradas imediatas da pasta raiz e transforma cada subpasta
// em um caso fictício. Único acesso ao disco: um readdir da raiz. Sem recursão, sem stat de links e
// sem abrir arquivo nenhum, nem caso.json. Nada aqui grava ou envia dados para lugar algum.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { AREAS } = require('./areas');
const { detectarNuvem } = require('./nuvem');
const { POLITICA_REDACAO } = require('./redacao');

const AREA_DEMO = 'outros';
const MSG_PERMISSAO = 'Sem permissão para ler esta pasta. O WrapAdv não tenta contornar isso: escolha outra pasta ou ajuste as permissões por conta própria.';
const MSG_NAO_ACHOU = 'Pasta não encontrada. Confira o caminho.';
const MSG_NAO_E_PASTA = 'Este caminho não é uma pasta.';
const MSG_LEITURA = 'Não foi possível ler esta pasta.';

/** Chave de comparação: mesma pasta para NFC/NFD e para diferenças só de maiúsculas. */
function chaveDoNome(nome) {
  return String(nome).normalize('NFC').toLowerCase();
}

function hash(texto) {
  return crypto.createHash('sha256').update(texto, 'utf8').digest('hex').slice(0, 20);
}

/**
 * Id estável e sem o nome da pasta (o id aparece em logs e em nomes de arquivo do app). A raiz entra na
 * conta: uma pasta de mesmo nome em outra raiz é outra pasta real e não herda conversa nem confirmação.
 */
function idDoCaso(raiz, chave) {
  return `demo-${hash(`${chaveDoNome(raiz)}\0${chave}`)}`;
}

function erroDeLeitura(err) {
  if (err.code === 'EACCES' || err.code === 'EPERM') return { codigo: 'permissao', mensagem: MSG_PERMISSAO };
  if (err.code === 'ENOENT') return { codigo: 'nao-encontrada', mensagem: MSG_NAO_ACHOU };
  if (err.code === 'ENOTDIR') return { codigo: 'nao-e-pasta', mensagem: MSG_NAO_E_PASTA };
  return { codigo: 'leitura', mensagem: MSG_LEITURA };
}

function casoFicticio(raiz, nome, id, duplicado) {
  return {
    id, clienteId: null, area: AREA_DEMO, titulo: nome.normalize('NFC'),
    assunto: 'Caso fictício de demonstração', numeroCnj: null, fase: 'ativo',
    // O caminho usa o nome exato do disco: normalizar aqui apontaria para uma pasta que não existe.
    caminho: path.join(raiz, nome), fichaDir: null, adotado: false, sigiloReforcado: false,
    segredoDeJustica: false, claudeModo: null, foraDaRaiz: false,
    parteContraria: ['Parte Contrária Fictícia'], orgao: 'Juízo fictício (demonstração)', consentimentoIa: null,
    demo: true, duplicado,
  };
}

/**
 * @param {string} raiz pasta escolhida pelo usuário
 * @param {{ fs?: { readdirSync: Function } }} [o] fs injetável para teste
 * @returns {{ raiz: string, casos: object[], arquivosSoltos: number, ocultas: number, links: number, duplicatas: { titulo: string, nomes: string[] }[], erro: null|{ codigo: string, mensagem: string } }}
 */
function varrerDemo(raiz, { fs: fsLike = fs } = {}) {
  const r = { raiz, casos: [], arquivosSoltos: 0, ocultas: 0, links: 0, duplicatas: [], erro: null };
  let entradas;
  try {
    entradas = fsLike.readdirSync(raiz, { withFileTypes: true });
  } catch (err) {
    r.erro = erroDeLeitura(err);
    return r;
  }
  const pastas = [];
  for (const e of entradas) {
    // Links e junções apontam para fora da raiz escolhida: não são seguidos.
    if (e.isSymbolicLink()) r.links += 1;
    else if (!e.isDirectory()) r.arquivosSoltos += 1;
    else if (e.name.startsWith('.')) r.ocultas += 1;
    else pastas.push(e.name);
  }

  const grupos = new Map();
  for (const nome of pastas) {
    const chave = chaveDoNome(nome);
    if (!grupos.has(chave)) grupos.set(chave, []);
    grupos.get(chave).push(nome);
  }
  for (const [chave, nomes] of grupos) {
    if (nomes.length === 1) {
      r.casos.push(casoFicticio(raiz, nomes[0], idDoCaso(raiz, chave), false));
      continue;
    }
    // Nomes que colidem continuam casos separados. Cada um ganha um sufixo do nome exato, e nenhum
    // herda o id base: se um deles sumir, uma conversa antiga não passa a apontar para a pasta errada.
    for (const nome of nomes) r.casos.push(casoFicticio(raiz, nome, `${idDoCaso(raiz, chave)}-${hash(nome)}`, true));
    r.duplicatas.push({ titulo: nomes[0].normalize('NFC'), nomes: nomes.map((n) => n.normalize('NFC')) });
  }
  // NFC e NFD empatam na comparação: o desempate pelo caminho deixa a ordem determinística.
  r.casos.sort((a, b) => a.titulo.localeCompare(b.titulo, 'pt-BR', { numeric: true }) || (a.caminho < b.caminho ? -1 : 1));
  return r;
}

/** Índice no mesmo formato do modo advogado: as telas e a política leem `casos`, `areas` e `raiz`. */
function indiceDemo(raiz, opts) {
  const v = raiz ? varrerDemo(raiz, opts) : { raiz: null, casos: [], arquivosSoltos: 0, ocultas: 0, links: 0, duplicatas: [], erro: null };
  return {
    versao: 1, raiz: v.raiz, geradoEm: new Date().toISOString(), nuvem: detectarNuvem(v.raiz || ''),
    areas: AREAS.map((a) => ({ id: a.id, nome: a.nome, sigiloReforcado: a.sigiloReforcado, clientes: 0, casos: a.id === AREA_DEMO ? v.casos.length : 0 })),
    clientes: [], casos: v.casos, naoCatalogadas: [],
    demo: { arquivosSoltos: v.arquivosSoltos, ocultas: v.ocultas, links: v.links, duplicatas: v.duplicatas, erro: v.erro },
  };
}

// ---------- conteúdo inventado (nunca vem do disco) ----------
function resumoFicticio(caso) {
  return {
    dossie: [
      `# ${caso.titulo}`,
      '',
      '> **Conteúdo fictício.** Este texto é fixo e igual para todos os casos do demo. O WrapAdv não abriu nenhum arquivo desta pasta para escrevê-lo.',
      '',
      '## Fatos',
      'Maria Exemplo contratou a Empresa Modelo Ltda. em março. Depois de três meses, a entrega combinada ainda não tinha acontecido.',
      '',
      '## Próximos passos',
      '- Conferir o contrato de exemplo.',
      '- Redigir uma notificação de exemplo.',
    ].join('\n'),
    prazos: [
      { vencimento: '15/12/2099', oQueFazer: 'Responder à notificação de exemplo', origem: 'Prazo inventado', status: 'aberto' },
      { vencimento: '20/01/2100', oQueFazer: 'Audiência de exemplo', origem: 'Prazo inventado', status: 'aberto' },
    ],
  };
}

function arquivosFicticios() {
  const item = (nome, tamanho) => ({ nome, pasta: false, tamanho, modificadoEm: null });
  return [
    { nome: 'pecas', total: 1, itens: [item('minuta-de-exemplo.md', 2048)] },
    { nome: 'documentos', total: 1, itens: [item('contrato-de-exemplo.pdf', 184320)] },
    { nome: 'provas', total: 0, itens: [] },
    { nome: 'decisoes', total: 0, itens: [] },
  ];
}

const CONTEXTO_DEMO = `# Modo demo do WrapAdv

Esta conversa é uma demonstração, sem cliente real. A pasta atual é uma pasta real do computador do usuário, aberta só para leitura.

- Não tente criar, editar, renomear ou apagar arquivos: essas ferramentas estão bloqueadas neste modo.
- Comandos de terminal, internet e conectores também estão bloqueados.
- Outras pastas da mesma raiz só podem ser lidas com a autorização do usuário.
- Avise o usuário se ele pedir algo que dependa de gravar arquivos.
- A pasta pode não ter a estrutura de um caso: para buscar dados, procure com Glob, Grep e Read em tudo que houver nela.
- Sem comandos, formatos como .docx e .xlsx podem não abrir. Diga qual arquivo ficou sem leitura e pergunte o dado.
- Os exemplos mostrados na tela do app (Maria Exemplo, Empresa Modelo, prazos e arquivos de exemplo) são fictícios e não são fonte.
- A peça completa sai só na conversa. Este modo não gera .docx nem usa papel timbrado: avise se pedirem, e siga as regras abaixo mesmo assim.

${POLITICA_REDACAO}
`;

module.exports = { varrerDemo, indiceDemo, chaveDoNome, idDoCaso, resumoFicticio, arquivosFicticios, CONTEXTO_DEMO };
