'use strict';
// Criação de raiz, clientes e casos (plano §2.2, §2.4, §4.1). Cliente tem ficha ÚNICA em
// _cadastro/clientes/<slug>/ e um atalho (cliente.json com { clienteId, area }) em cada área.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { writeJsonAtomic, readJson } = require('../store');
const { areaValida, areaPorId } = require('./areas');
const { validarCnj } = require('./cnj');
const { slugCliente, nomePastaCaso, avisoCaminhoLongo } = require('./slug');
const { escreverEntreMarcas, claudeRaiz, claudeArea, claudeCliente, claudeCaso } = require('./claudemd');

const SUBPASTAS_CASO = ['pecas', 'documentos', 'autos-md', 'provas', 'decisoes', 'audiencias', 'comunicacoes', 'honorarios'];
const FASES = ['consulta', 'ativo', 'suspenso', 'arquivado'];

function erro(status, mensagem, codigo) {
  return Object.assign(new Error(mensagem), { status, codigo });
}

const hoje = (agora) => (agora ? new Date(agora) : new Date()).toISOString().slice(0, 10);

/** Cria (idempotente) a estrutura da raiz: CLAUDE.md, ESTILO/, PRAZOS.md, _cadastro/. */
function prepararRaiz(raiz) {
  fs.mkdirSync(raiz, { recursive: true });
  for (const d of ['ESTILO/amostras', 'ESTILO/modelos', 'ESTILO/timbrado', 'ESTILO/_versoes', '_cadastro/clientes']) {
    fs.mkdirSync(path.join(raiz, d), { recursive: true });
  }
  escreverEntreMarcas(path.join(raiz, 'CLAUDE.md'), claudeRaiz());
  const perfil = path.join(raiz, 'ESTILO', 'perfil-de-escrita.md');
  if (!fs.existsSync(perfil)) fs.writeFileSync(perfil, '# Perfil de escrita\n\n(ainda não gerado — Configurações → Estilo de escrita)\n');
  const prazos = path.join(raiz, 'PRAZOS.md');
  if (!fs.existsSync(prazos)) {
    fs.writeFileSync(prazos, '# Prazos\n\n> Uma linha por prazo. Data no formato DD/MM/AAAA. A conferência é sua.\n\n| Vencimento | Caso | O que fazer | Origem (intimação/publicação) | Status |\n|---|---|---|---|---|\n');
  }
  return raiz;
}

function pastaDaArea(raiz, area) {
  const dir = path.join(raiz, area);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
    escreverEntreMarcas(path.join(dir, 'CLAUDE.md'), claudeArea(area));
  }
  return dir;
}

function lerFichas(raiz) {
  const base = path.join(raiz, '_cadastro', 'clientes');
  let nomes = [];
  try { nomes = fs.readdirSync(base); } catch { return []; }
  return nomes.map((slug) => {
    const arq = path.join(base, slug, 'cliente.json');
    const c = readJson(arq, null);
    return c && c.id ? { slug, dir: path.join(base, slug), arquivo: arq, cliente: c } : null;
  }).filter(Boolean);
}

function atalho(raiz, slug, area, clienteId) {
  const dir = path.join(pastaDaArea(raiz, area), slug);
  fs.mkdirSync(dir, { recursive: true });
  const arq = path.join(dir, 'cliente.json');
  if (!fs.existsSync(arq)) writeJsonAtomic(arq, { clienteId, area });
  return dir;
}

function areasDoCliente(raiz, slug) {
  let nomes = [];
  try { nomes = fs.readdirSync(raiz); } catch { return []; }
  return nomes.filter((a) => areaValida(a) && fs.existsSync(path.join(raiz, a, slug, 'cliente.json')));
}

function atualizarClaudeCliente(raiz, slug, cliente) {
  const areas = areasDoCliente(raiz, slug);
  for (const a of areas) escreverEntreMarcas(path.join(raiz, a, slug, 'CLAUDE.md'), claudeCliente(cliente, areas.map((x) => areaPorId(x).nome)));
}

/**
 * Cria o cliente (ficha única) e um atalho em cada área informada.
 * Se já existir cliente com o mesmo nome e tipo, reaproveita a ficha e só acrescenta as áreas.
 */
function criarCliente(raiz, { tipo, nome, documento, areas = [], contatos = [], observacoes = '' }, { agora } = {}) {
  if (tipo !== 'PF' && tipo !== 'PJ') throw erro(400, 'Tipo deve ser PF ou PJ.');
  const nomeLimpo = String(nome || '').trim();
  if (!nomeLimpo) throw erro(400, 'Informe o nome do cliente.');
  for (const a of areas) if (!areaValida(a)) throw erro(400, `Área desconhecida: ${a}`);
  prepararRaiz(raiz);
  const existentes = lerFichas(raiz);
  let ficha = existentes.find((f) => f.cliente.tipo === tipo && f.cliente.nome.toLowerCase() === nomeLimpo.toLowerCase());
  if (!ficha) {
    const base = slugCliente(nomeLimpo, tipo);
    let slug = base;
    for (let i = 2; existentes.some((f) => f.slug === slug) || fs.existsSync(path.join(raiz, '_cadastro', 'clientes', slug)); i++) {
      slug = `${base.replace(/-p[fj]$/, '')}-${i}-${tipo.toLowerCase()}`;
    }
    const dir = path.join(raiz, '_cadastro', 'clientes', slug);
    fs.mkdirSync(path.join(dir, 'documentos-pessoais'), { recursive: true });
    const cliente = {
      versao: 1, id: crypto.randomUUID(), tipo, nome: nomeLimpo, nomeExibicao: nomeLimpo,
      documento: documento ? String(documento) : null, contatos: Array.isArray(contatos) ? contatos : [],
      observacoes: String(observacoes || ''), criadoEm: hoje(agora),
    };
    writeJsonAtomic(path.join(dir, 'cliente.json'), cliente);
    ficha = { slug, dir, arquivo: path.join(dir, 'cliente.json'), cliente };
  }
  for (const a of areas) atalho(raiz, ficha.slug, a, ficha.cliente.id);
  atualizarClaudeCliente(raiz, ficha.slug, ficha.cliente);
  return { cliente: ficha.cliente, slug: ficha.slug, fichaDir: ficha.dir, areas: areasDoCliente(raiz, ficha.slug) };
}

function proximoSeq(raiz, area, ano) {
  let max = 0;
  const base = path.join(raiz, area);
  let clientes = [];
  try { clientes = fs.readdirSync(base); } catch { return 1; }
  for (const c of clientes) {
    let casos = [];
    try { casos = fs.readdirSync(path.join(base, c)); } catch { continue; }
    for (const n of casos) {
      const m = new RegExp(`^${ano}-(\\d{3,})-`).exec(n);
      if (m) max = Math.max(max, Number(m[1]));
    }
  }
  return max + 1;
}

/** Cria o caso com as subpastas do §2.2 e os arquivos DOSSIE/HANDOFF/PRAZOS/CLAUDE.md/caso.json. */
function criarCaso(raiz, dados, { agora } = {}) {
  const { clienteId, area, assunto, titulo, numeroCnj } = dados;
  if (!areaValida(area)) throw erro(400, `Área desconhecida: ${area}`);
  const ficha = lerFichas(raiz).find((f) => f.cliente.id === clienteId);
  if (!ficha) throw erro(404, 'Cliente não encontrado.');
  let cnj = null;
  if (numeroCnj) {
    const v = validarCnj(numeroCnj);
    if (!v.valido) throw erro(400, `Número do processo inválido: ${v.motivo}`, 'cnj-invalido');
    cnj = v.numero;
  }
  const ano = String((agora ? new Date(agora) : new Date()).getFullYear());
  const clienteDir = atalho(raiz, ficha.slug, area, clienteId);
  const seq = cnj ? null : proximoSeq(raiz, area, ano);
  const pasta = nomePastaCaso({ numeroCnj: cnj, ano, seq, assunto: assunto || titulo });
  const casoDir = path.join(clienteDir, pasta);
  if (fs.existsSync(casoDir)) throw erro(409, 'Já existe um caso com esse número/assunto para este cliente.');
  const aviso = avisoCaminhoLongo(casoDir);
  for (const sub of SUBPASTAS_CASO) fs.mkdirSync(path.join(casoDir, sub), { recursive: true });
  const areaInfo = areaPorId(area);
  const fase = FASES.includes(dados.fase) ? dados.fase : 'ativo';
  const caso = {
    versao: 1, id: crypto.randomUUID(), clienteId, area,
    titulo: String(titulo || assunto || pasta).trim(), assunto: String(assunto || '').trim(),
    numeroCnj: cnj, tribunal: dados.tribunal || null, orgao: dados.orgao || null, sistema: dados.sistema || null,
    rito: dados.rito || null, polo: dados.polo || null,
    parteContraria: Array.isArray(dados.parteContraria) ? dados.parteContraria : [],
    fase, abertoEm: hoje(agora), encerradoEm: null, responsavel: dados.responsavel || null, etiquetas: [],
    consentimentoIa: { informado: false, data: null, arquivo: null },
    privacidade: { sigiloReforcado: Boolean(areaInfo.sigiloReforcado || (dados.privacidade && dados.privacidade.sigiloReforcado)), segredoDeJustica: Boolean(dados.privacidade && dados.privacidade.segredoDeJustica) },
    claude: { modo: null }, adotado: false, retencao: { descartarApos: null },
  };
  writeJsonAtomic(path.join(casoDir, 'caso.json'), caso);
  escreverEntreMarcas(path.join(casoDir, 'CLAUDE.md'), claudeCaso(caso, ficha.cliente));
  fs.writeFileSync(path.join(casoDir, 'DOSSIE.md'), `# DOSSIÊ — ${caso.titulo}\n\n> Memória viva do caso.\n\n## Identificação\n- Cliente: ${ficha.cliente.nomeExibicao}\n- Processo nº: ${caso.numeroCnj || '(sem número)'}\n- Área: ${areaInfo.nome}\n- Fase: ${caso.fase} · Aberto em: ${caso.abertoEm}\n\n## Resumo dos fatos\n\n## Teses e estratégia\n\n## Documentos\n\n## Pendências e próximos passos\n- [ ]\n\n## Histórico (mais recente primeiro)\n- ${caso.abertoEm} — caso criado no WrapAdv\n\n## Uso de IA neste caso\n- Cliente informado sobre o uso de IA e consentimento registrado? [sim/não — data]\n`);
  fs.writeFileSync(path.join(casoDir, 'HANDOFF.md'), `# HANDOFF — ${caso.titulo}\n\n> Estado para retomar o trabalho em outra sessão.\n\n## Onde paramos\n\n## Próximo passo\n`);
  fs.writeFileSync(path.join(casoDir, 'PRAZOS.md'), '# Prazos deste caso\n\n| Vencimento | O que fazer | Origem | Status |\n|---|---|---|---|\n');
  atualizarClaudeCliente(raiz, ficha.slug, ficha.cliente);
  return { caso, casoDir, clienteDir, fichaDir: ficha.dir, aviso };
}

module.exports = { SUBPASTAS_CASO, FASES, prepararRaiz, criarCliente, criarCaso, lerFichas, areasDoCliente, pastaDaArea };
