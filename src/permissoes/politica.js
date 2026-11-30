'use strict';
// Política ÚNICA de permissões do WrapAdv (plano §5.2/§5.3). É usada pelo gerador
// de settings, pelos hooks (bin/hooks/*) e pelo servidor dos cartões. Funções puras:
// a plataforma ('posix' | 'win32') e o realpath são injetáveis para teste.
const path = require('node:path');
const { acharMarcadores } = require('../escritorio/redacao');

const DIRS_IMUTAVEIS = ['documentos', 'provas', 'decisoes'];
const ESCRITA_PERMITIDA_DIRS = ['pecas', 'audiencias', 'autos-md'];
const ESCRITA_PERMITIDA_ARQUIVOS = ['DOSSIE.md', 'HANDOFF.md', 'PRAZOS.md'];
const ARQUIVOS_IMUTAVEIS = ['caso.json', 'cliente.json', 'CLAUDE.md'];
const FERRAMENTAS_LEITURA = ['Read', 'Glob', 'Grep', 'LS', 'NotebookRead'];
const FERRAMENTAS_ESCRITA = ['Edit', 'Write', 'MultiEdit', 'NotebookEdit'];
const FERRAMENTAS_DE_CAMINHO = [...FERRAMENTAS_LEITURA, ...FERRAMENTAS_ESCRITA];
const PREFIXO_MCP_APP = 'mcp__wrapadv__';
const MOTIVO_ACERVO = 'O acervo é somente leitura: nada é gravado, movido, apagado ou criado lá (nem caso.json).';

// Verbos (separados em palavras) que tornam uma ferramenta de conector "de envio":
// nunca ganham "Permitir nesta conversa".
const VERBOS_DE_SAIDA = [
  'send', 'forward', 'reply', 'delete', 'trash', 'share', 'create', 'remove', 'upload', 'post',
  'publish', 'invite', 'update', 'write', 'move', 'destroy', 'drop', 'batch', 'apply', 'label',
  'unlabel', 'mark', 'unmark', 'untrash', 'archive', 'import', 'push', 'add', 'set', 'edit', 'comment',
];
const VERBOS_DE_LEITURA = ['get', 'list', 'search', 'read', 'query', 'fetch', 'view', 'find', 'lookup', 'describe', 'guide'];

const RE_CPF = /(?<!\d)\d{3}\.?\d{3}\.?\d{3}-?\d{2}(?!\d)/;
const RE_CNPJ = /(?<!\d)\d{2}\.?\d{3}\.?\d{3}\/?\d{4}-?\d{2}(?!\d)/;
const RE_CNJ = /(?<!\d)\d{7}-?\d{2}\.?\d{4}\.?\d\.?\d{2}\.?\d{4}(?!\d)/;

// ---------- caminhos ----------
function modulo(plataforma) {
  return plataforma === 'win32' ? path.win32 : path.posix;
}

/** Aceita \\?\C:\x, \\?\UNC\srv\share, /c/Users e //c/Users (formas do Windows) e devolve o caminho win32 comum. */
function limparPrefixoWindows(p) {
  let s = String(p);
  if (/^\\\\\?\\UNC\\/i.test(s)) return `\\\\${s.slice(8)}`;
  if (/^\\\\[?.]\\/.test(s)) return s.slice(4);
  const m = /^[/\\]{1,2}([a-zA-Z])(?:[/\\]|$)(.*)$/.exec(s);
  if (m) return `${m[1].toUpperCase()}:\\${m[2]}`;
  return s;
}

/** realpath do caminho inteiro ou, se não existir, do ancestral existente + o resto. */
function realpathParcial(realpath, abs, P) {
  if (!realpath) return abs;
  let atual = abs;
  const resto = [];
  for (let i = 0; i < 64; i++) {
    try {
      const real = realpath(atual);
      return resto.length ? P.join(real, ...resto.reverse()) : real;
    } catch {
      const pai = P.dirname(atual);
      if (pai === atual) return abs;
      resto.push(P.basename(atual));
      atual = pai;
    }
  }
  return abs;
}

function normalizar(ctx, p, cwd) {
  const plataforma = ctx.plataforma || process.platform;
  const P = modulo(plataforma);
  let s = String(p);
  if (plataforma === 'win32') s = limparPrefixoWindows(s);
  const base = cwd || ctx.casoDir || (plataforma === 'win32' ? 'C:\\' : '/');
  let abs = P.resolve(plataforma === 'win32' ? limparPrefixoWindows(base) : base, s);
  abs = realpathParcial(ctx.realpath, abs, P);
  if (plataforma === 'win32') abs = limparPrefixoWindows(abs);
  return abs;
}

function dentro(ctx, a, base) {
  if (!a || !base) return false;
  const P = modulo(ctx.plataforma || process.platform);
  const rel = P.relative(base, a);
  return rel === '' || (!rel.startsWith('..') && !P.isAbsolute(rel));
}

function segmentos(ctx, a, base) {
  const P = modulo(ctx.plataforma || process.platform);
  const rel = P.relative(base, a);
  return rel === '' ? [] : rel.split(P.sep).filter(Boolean);
}

function igual(ctx, a, b) {
  const P = modulo(ctx.plataforma || process.platform);
  return Boolean(a) && Boolean(b) && P.relative(a, b) === '';
}

function ehNome(ctx, nome, alvo) {
  return (ctx.plataforma || process.platform) === 'win32' ? nome.toLowerCase() === alvo.toLowerCase() : nome === alvo;
}

function emLista(ctx, nome, lista) {
  return lista.some((x) => ehNome(ctx, nome, x));
}

// ---------- ferramentas ----------
function parseMcp(toolName) {
  const rest = String(toolName).replace(/^mcp__/, '');
  const i = rest.lastIndexOf('__');
  const servidor = i === -1 ? rest : rest.slice(0, i);
  const ferramenta = i === -1 ? '' : rest.slice(i + 2);
  const amigavel = servidor
    .replace(/^claude_ai_/, '')
    .replace(/^plugin_[^_]+_/, '')
    .replace(/_/g, ' ')
    .trim();
  return { servidor, ferramenta, servicoAmigavel: amigavel || servidor, acaoAmigavel: ferramenta.replace(/_/g, ' ') };
}

function palavras(nome) {
  return String(nome).replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
}

/** Ferramenta de envio/exclusão/compartilhamento (e desconhecida): nunca "permitir nesta conversa". */
function ehFerramentaDeSaida(toolName) {
  const w = palavras(parseMcp(toolName).ferramenta);
  if (w.some((x) => VERBOS_DE_SAIDA.includes(x))) return true;
  return !w.some((x) => VERBOS_DE_LEITURA.includes(x));
}

function candidatosDeCaminho(toolName, input, cwd) {
  const ti = input && typeof input === 'object' ? input : {};
  const out = [];
  for (const k of ['file_path', 'notebook_path']) if (typeof ti[k] === 'string' && ti[k]) out.push(ti[k]);
  if (typeof ti.path === 'string' && ti.path) out.push(ti.path);
  if (toolName === 'Glob' && typeof ti.pattern === 'string') {
    // Prefixo estático do padrão (antes do primeiro segmento com curinga).
    const fixos = [];
    for (const seg of ti.pattern.split(/[\\/]/)) {
      if (/[*?[\]{}]/.test(seg)) break;
      fixos.push(seg);
    }
    const prefixo = fixos.join('/') || (ti.pattern.startsWith('/') ? '/' : '');
    const absoluto = /^([/\\]|[a-zA-Z]:)/.test(ti.pattern);
    if (prefixo && !absoluto && typeof ti.path === 'string' && ti.path) out.push(`${ti.path}/${prefixo}`);
    else if (prefixo) out.push(prefixo);
  }
  if (!out.length && cwd) out.push(cwd);
  return [...new Set(out)];
}

// ---------- contexto ----------
/** Caso conhecido que contém o caminho (o mais profundo). */
function casoDoCaminho(ctx, abs) {
  let melhor = null;
  for (const c of ctx.casos || []) {
    if (!c.caminho) continue;
    const base = normalizar(ctx, c.caminho, '/');
    if (dentro(ctx, abs, base) && (!melhor || base.length > melhor.base.length)) melhor = { caso: c, base };
  }
  return melhor;
}

function fichasConhecidas(ctx) {
  const lista = [];
  if (ctx.fichaDir) lista.push(ctx.fichaDir);
  for (const c of ctx.casos || []) if (c.fichaDir) lista.push(c.fichaDir);
  return lista;
}

function avisosDeSigilo(ctx, caso) {
  const avisos = [];
  if (!caso) return avisos;
  if (caso.segredoDeJustica) avisos.push('Este caso tem segredo de justiça.');
  if (caso.sigiloReforcado) avisos.push('Esta área exige sigilo reforçado.');
  return avisos;
}

function resultado(acao, tipo, motivo, extra = {}) {
  return { acao, tipo, motivo, ...extra };
}

/** Classifica UM caminho absoluto para leitura ou escrita. */
function classificarCaminho(ctx, abs, escrita) {
  const P = modulo(ctx.plataforma || process.platform);
  const nome = P.basename(abs);
  const dataDir = ctx.dataDir && normalizar(ctx, ctx.dataDir, '/');
  if (dataDir && dentro(ctx, abs, dataDir)) {
    return resultado('negar', 'sistema', 'A pasta interna do WrapAdv não é acessível ao Claude.', { caminho: abs });
  }
  const home = ctx.home && normalizar(ctx, ctx.home, '/');
  if (/\.(pfx|p12)$/i.test(nome) || /^\.env(\..*)?$/i.test(nome) || (home && dentro(ctx, abs, P.join(home, '.ssh')))) {
    return resultado('negar', 'segredo', 'Certificados e segredos nunca são acessados.', { caminho: abs });
  }
  // Acervo do escritório: somente leitura (o caminho já passou por realpath em normalizar).
  const acervo = ctx.acervoDir && normalizar(ctx, ctx.acervoDir, '/');
  if (acervo && dentro(ctx, abs, acervo)) {
    if (escrita) return resultado('negar', 'acervo', MOTIVO_ACERVO, { caminho: abs });
    return resultado('permitir', 'acervo', 'Consulta ao acervo do escritório (somente leitura).', { caminho: abs });
  }

  const raiz = ctx.raiz && normalizar(ctx, ctx.raiz, '/');
  const estilo = ctx.estiloDir ? normalizar(ctx, ctx.estiloDir, '/') : raiz && P.join(raiz, 'ESTILO');
  const alvo = casoDoCaminho(ctx, abs);
  const relRaiz = raiz && dentro(ctx, abs, raiz) ? segmentos(ctx, abs, raiz) : null;
  const relCaso = alvo ? segmentos(ctx, abs, alvo.base) : null;
  const dentroDoPropriocaso = Boolean(alvo && ctx.casoDir && igual(ctx, alvo.base, normalizar(ctx, ctx.casoDir, '/')));
  const caso = alvo ? alvo.caso : null;
  const base = { caminho: abs, caso, avisos: avisosDeSigilo(ctx, caso) };

  // Originais imutáveis (valem para qualquer caso).
  const fichas = fichasConhecidas(ctx).map((f) => normalizar(ctx, f, '/'));
  const imutavelPor = (() => {
    if (emLista(ctx, nome, ARQUIVOS_IMUTAVEIS)) return `${nome} é gerado pelo app e não é alterado pelo Claude.`;
    if (segmentos(ctx, abs, P.parse(abs).root).some((s) => ehNome(ctx, s, '.claude'))) return 'A pasta .claude não é alterada pelo Claude.';
    if (fichas.some((f) => dentro(ctx, abs, f)) || (relRaiz && relRaiz[0] && ehNome(ctx, relRaiz[0], '_cadastro'))) return 'A ficha do cliente não é alterada pelo Claude.';
    if (estilo && dentro(ctx, abs, P.join(estilo, 'amostras'))) return 'As amostras de estilo são somente leitura.';
    if (relCaso && relCaso[0] && emLista(ctx, relCaso[0], DIRS_IMUTAVEIS)) return `Os originais em ${relCaso[0]}/ nunca são alterados.`;
    if (!relCaso && relRaiz && relRaiz.length >= 5 && emLista(ctx, relRaiz[3], DIRS_IMUTAVEIS)) return `Os originais em ${relRaiz[3]}/ nunca são alterados.`;
    return null;
  })();
  if (escrita && imutavelPor) return resultado('negar', 'imutavel', imutavelPor, base);

  // Honorários (leitura e escrita, de qualquer caso): sempre cartão.
  const ehHonorarios = (relCaso && relCaso[0] && ehNome(ctx, relCaso[0], 'honorarios'))
    || (!relCaso && relRaiz && relRaiz.length >= 4 && ehNome(ctx, relRaiz[3], 'honorarios'));
  if (ehHonorarios) return resultado('perguntar', 'honorarios', 'Honorários sempre pedem confirmação.', { ...base, nestaConversa: false });

  const ehFicha = fichas.some((f) => dentro(ctx, abs, f));
  const ehEstilo = estilo && dentro(ctx, abs, estilo);

  // Assistente jurídico (mod) instalado: a memória de preferências e o perfil de escrita são dele.
  // Ficam com a regra normal do modo (sem cartão extra); dado de cliente nunca entra (ver classificarNormal).
  if (ctx.mod && raiz && !caso) {
    const memoria = P.join(raiz, 'MEMORIA');
    const perfil = P.join(estilo || P.join(raiz, 'ESTILO'), 'perfil-de-escrita.md');
    const ehMemoria = dentro(ctx, abs, memoria);
    if (escrita && ((ehMemoria && /\.md$/i.test(nome)) || igual(ctx, abs, perfil))) {
      return resultado('neutro', 'memoria-do-assistente', 'Memória e estilo do assistente jurídico.', base);
    }
    if (!escrita && (ehMemoria || dentro(ctx, abs, P.join(raiz, 'WIKI')))) {
      return resultado('neutro', 'memoria-do-assistente', 'Memória e biblioteca do assistente jurídico.', base);
    }
  }

  if (escrita) {
    if (dentroDoPropriocaso) {
      const primeiro = relCaso[0];
      const permitido = (relCaso.length >= 1 && emLista(ctx, primeiro, ESCRITA_PERMITIDA_DIRS) && relCaso.length > 1)
        || (relCaso.length === 1 && emLista(ctx, primeiro, ESCRITA_PERMITIDA_ARQUIVOS));
      if (permitido) return resultado('neutro', 'editar-peca', 'Escrita nas pastas de trabalho do caso.', base);
      return resultado('perguntar', 'editar-outro', 'Escrita fora das pastas de trabalho do caso (pecas/, audiencias/, autos-md/, DOSSIE, HANDOFF, PRAZOS).', { ...base, nestaConversa: false });
    }
    if (caso || relRaiz || ehFicha || ehEstilo) {
      if (ehEstilo && !caso) return resultado('perguntar', 'editar-outro', 'Escrita em ESTILO/.', { ...base, nestaConversa: false });
      return resultado('perguntar', 'outro-caso', 'Escrita em outro caso: a inclusão vale só para leitura.', { ...base, nestaConversa: false, escrita: true });
    }
    return resultado('neutro', 'fora-escritorio', 'Fora do escritório.', base);
  }

  // Leitura
  const fichaPropria = Boolean(ctx.fichaDir) && dentro(ctx, abs, normalizar(ctx, ctx.fichaDir, '/'));
  if (dentroDoPropriocaso || fichaPropria || (ehEstilo && !caso)) {
    return resultado('neutro', 'proprio', 'Faz parte do caso aberto.', base);
  }
  if (caso) {
    const incluidos = (ctx.incluidos || []).map((c) => normalizar(ctx, c, '/'));
    if (incluidos.some((i) => dentro(ctx, abs, i))) return resultado('permitir', 'incluido', 'Caso incluído nesta conversa.', base);
    return resultado('perguntar', 'outro-caso', 'Outro caso do escritório.', { ...base, nestaConversa: true });
  }
  if (relRaiz && relRaiz.length) return resultado('perguntar', 'outro-caso', 'Outro local do escritório.', { ...base, nestaConversa: false });
  if (relRaiz) return resultado('neutro', 'proprio', 'Raiz do escritório.', base);
  return resultado('neutro', 'fora-escritorio', 'Fora do escritório.', base);
}

const PRIORIDADE = { negar: 3, perguntar: 2, neutro: 1, permitir: 0 };

/**
 * Modo demo: só aperta a política. Lê a resposta normal e devolve algo igual ou mais restritivo;
 * nunca transforma "negar" ou "perguntar" em permissão. Fora do demo esta função não roda.
 */
function restringirDemo(ctx, nome, ti, cwd, normal) {
  const P = modulo(ctx.plataforma || process.platform);
  if (normal.acao === 'negar') return normal;
  if (FERRAMENTAS_ESCRITA.includes(nome)) return resultado('negar', 'demo-escrita', 'No modo demo as pastas são somente leitura.');
  if (nome === 'Bash' || nome === 'PowerShell') return resultado('negar', 'demo-comando', 'No modo demo não há comandos: eles poderiam alterar as pastas.');
  if (nome === 'WebFetch' || nome === 'WebSearch' || nome.startsWith('mcp__')) {
    return resultado('negar', 'demo-rede', 'No modo demo nada sai para a internet nem para conectores.');
  }
  if (!FERRAMENTAS_LEITURA.includes(nome)) {
    if (nome === 'AskUserQuestion') return normal;
    return resultado('negar', 'demo-ferramenta', 'Ferramenta indisponível no modo demo.');
  }
  // Leitura: fora da raiz nega; na própria raiz (listaria as outras pastas) pede cartão.
  const raiz = normalizar(ctx, ctx.raiz, '/');
  const base = cwd || ctx.casoDir;
  for (const c of candidatosDeCaminho(nome, ti, base)) {
    const abs = normalizar(ctx, c, base);
    if (!dentro(ctx, abs, raiz)) return resultado('negar', 'demo-fora', 'No modo demo o Claude só lê as pastas da raiz escolhida.', { caminho: abs });
    if (P.relative(raiz, abs) === '') return resultado('perguntar', 'outro-caso', 'A raiz lista as outras pastas do demo.', { caminho: abs, nestaConversa: false });
  }
  return normal;
}

/**
 * Classifica uma chamada de ferramenta.
 * @returns {{acao: 'negar'|'perguntar'|'permitir'|'neutro', tipo: string, motivo: string, [k: string]: any}}
 */
function classificar(ctx, toolName, input, { cwd } = {}) {
  const normal = classificarNormal(ctx, toolName, input, { cwd });
  if (!ctx.demo) return normal;
  return restringirDemo(ctx, String(toolName || ''), input && typeof input === 'object' ? input : {}, cwd, normal);
}

/** Texto que a ferramenta de escrita vai gravar (no Edit, só o trecho novo: corrigir uma lacuna antiga passa). */
function textoGravado(ti) {
  const edicoes = Array.isArray(ti.edits) ? ti.edits.map((e) => e && e.new_string) : [];
  return [ti.content, ti.new_string, ti.new_source, ...edicoes].filter((x) => typeof x === 'string').join('\n');
}

/** Peça em pecas/ do caso aberto com marcador de lacuna: negada, para o Claude voltar a buscar e perguntar. */
function lacunaEmPeca(ctx, nome, ti, cwd) {
  const cands = candidatosDeCaminho(nome, ti, cwd || ctx.casoDir);
  const casoDir = normalizar(ctx, ctx.casoDir, '/');
  const emPecas = cands.some((c) => {
    const [primeiro] = segmentos(ctx, normalizar(ctx, c, cwd || ctx.casoDir), casoDir);
    return primeiro && ehNome(ctx, primeiro, 'pecas');
  });
  if (!emPecas) return null;
  const achados = acharMarcadores(textoGravado(ti));
  if (!achados.length) return null;
  return resultado('negar', 'peca-com-lacuna', `A peça tem marcadores de lacuna (${achados.slice(0, 5).join('; ')}). Não grave: busque o dado nas fontes do caso e, se faltar dado ou decisão, pare e pergunte ao advogado antes de redigir.`, { escrita: true });
}

/**
 * Atalho (symlink) cujo caminho escrito está no acervo mas o destino real está fora: não vira
 * leitura liberada (pede cartão) e escrita é negada. Sem realpath não há diferença possível.
 */
function atalhoDoAcervo(ctx, c, base, abs, escrita) {
  if (!ctx.acervoDir || !ctx.realpath) return null;
  const semReal = { ...ctx, realpath: undefined };
  const literal = normalizar(semReal, c, base);
  const acervoReal = normalizar(ctx, ctx.acervoDir, '/');
  const noAcervo = dentro(ctx, literal, normalizar(semReal, ctx.acervoDir, '/')) || dentro(ctx, literal, acervoReal);
  if (!noAcervo || dentro(ctx, abs, acervoReal)) return null;
  if (escrita) return resultado('negar', 'acervo', MOTIVO_ACERVO, { caminho: abs });
  return resultado('perguntar', 'acervo-atalho', 'Atalho no acervo que aponta para fora dele.', { caminho: abs, nestaConversa: false });
}

/** O comando cita o acervo (como configurado, normalizado ou com a outra barra; no Windows sem caixa)? */
function mencionaAcervo(ctx, cmd) {
  if (!ctx.acervoDir || !cmd) return false;
  const win = (ctx.plataforma || process.platform) === 'win32';
  const formas = new Set([String(ctx.acervoDir), normalizar({ ...ctx, realpath: undefined }, ctx.acervoDir, '/'), normalizar(ctx, ctx.acervoDir, '/')]);
  for (const f of [...formas]) {
    formas.add(f.replace(/\\/g, '/'));
    formas.add(f.replace(/\//g, '\\'));
  }
  // macOS grava nomes em NFD; o advogado digita em NFC. Compara nas duas formas.
  for (const f of [...formas]) {
    formas.add(f.normalize('NFC'));
    formas.add(f.normalize('NFD'));
  }
  const base = String(cmd);
  const alvos = [base, base.normalize('NFC'), base.normalize('NFD')].map((a) => (win ? a.toLowerCase() : a));
  const citaTexto = [...formas].some((f) => {
    if (f.length <= 1) return false;
    const g = win ? f.toLowerCase() : f;
    return alvos.some((a) => a.includes(g));
  });
  return citaTexto || caminhoDoComandoNoAcervo(ctx, base);
}

/**
 * Caminhos citados no comando (entre aspas ou tokens absolutos), resolvidos como o resto da
 * política (realpath incluso). Pega `/tmp/Acervo` quando o acervo real é `/private/tmp/Acervo`.
 */
function caminhosDoComando(cmd) {
  const achados = [];
  const re = /"([^"]+)"|'([^']+)'|(?:^|[\s=;|&(<>])((?:\/|[a-zA-Z]:[\\/]|\\\\)[^\s"';|&()<>]*)/g;
  let m;
  while ((m = re.exec(cmd)) !== null) achados.push(m[1] || m[2] || m[3]);
  return achados.filter(Boolean);
}

function caminhoDoComandoNoAcervo(ctx, cmd) {
  const nfc = (s) => String(s).normalize('NFC');
  const bases = [normalizar({ ...ctx, realpath: undefined }, ctx.acervoDir, '/'), normalizar(ctx, ctx.acervoDir, '/')].map(nfc);
  return caminhosDoComando(cmd).some((c) => {
    let abs;
    try {
      abs = nfc(normalizar(ctx, c, ctx.casoDir));
    } catch {
      return false;
    }
    return bases.some((b) => dentro(ctx, abs, b));
  });
}

function classificarNormal(ctx, toolName, input, { cwd } = {}) {
  const nome = String(toolName || '');
  const ti = input && typeof input === 'object' ? input : {};
  if (nome.startsWith(PREFIXO_MCP_APP)) {
    return resultado('negar', 'sistema', 'O servidor de aprovação do WrapAdv não pode ser usado pelo Claude.');
  }
  if (nome.startsWith('mcp__')) {
    const info = parseMcp(nome);
    return resultado('perguntar', 'conector', 'Conector externo.', { ...info, saida: ehFerramentaDeSaida(nome), nestaConversa: !ehFerramentaDeSaida(nome) });
  }
  if (FERRAMENTAS_DE_CAMINHO.includes(nome)) {
    const escrita = FERRAMENTAS_ESCRITA.includes(nome);
    const cands = candidatosDeCaminho(nome, ti, cwd || ctx.casoDir);
    let pior = null;
    for (const c of cands) {
      const abs = normalizar(ctx, c, cwd || ctx.casoDir);
      const r = atalhoDoAcervo(ctx, c, cwd || ctx.casoDir, abs, escrita) || classificarCaminho(ctx, abs, escrita);
      if (!pior || PRIORIDADE[r.acao] > PRIORIDADE[pior.acao]) pior = r;
    }
    if (pior && pior.tipo === 'memoria-do-assistente' && escrita) {
      const texto = textoGravado(ti);
      if (RE_CPF.test(texto) || RE_CNPJ.test(texto) || RE_CNJ.test(texto)) {
        return resultado('negar', 'memoria-sigilo', 'A memória e o perfil de escrita valem para todos os casos: não grave CPF, CNPJ nem número de processo neles. Dados do cliente ficam na pasta do caso.', { escrita: true });
      }
    }
    if (pior && pior.tipo === 'editar-peca') {
      const lacuna = lacunaEmPeca(ctx, nome, ti, cwd);
      if (lacuna) return lacuna;
    }
    return { ...(pior || resultado('neutro', 'proprio', 'Sem caminho.')), escrita };
  }
  if (nome === 'Bash' || nome === 'PowerShell') {
    const cmd = typeof ti.command === 'string' ? ti.command : '';
    if (ctx.dataDir && cmd.includes(ctx.dataDir)) return resultado('negar', 'sistema', 'A pasta interna do WrapAdv não é acessível ao Claude.');
    if (mencionaAcervo(ctx, cmd)) return resultado('negar', 'acervo', `${MOTIVO_ACERVO} Comandos não podem citar o acervo; use as ferramentas de leitura.`);
    return resultado('perguntar', 'bash', 'Comando no seu computador.', { nestaConversa: false });
  }
  if (nome === 'WebFetch' || nome === 'WebSearch') {
    const texto = [ti.url, ti.query, ti.prompt].filter((x) => typeof x === 'string').join(' ');
    if (RE_CPF.test(texto) || RE_CNPJ.test(texto) || RE_CNJ.test(texto)) {
      return resultado('negar', 'web-sigilo', 'Consultas na web não podem conter CPF, CNPJ nem número de processo.');
    }
    return resultado('perguntar', 'web', 'Consulta na internet.', { nestaConversa: false });
  }
  if (nome === 'ExitPlanMode') return resultado('perguntar', 'aprovar-plano', 'Plano para aprovação.', { nestaConversa: false });
  if (nome === 'AskUserQuestion') return resultado('perguntar', 'pergunta', 'O Claude fez uma pergunta.', { nestaConversa: false });
  return resultado('perguntar', 'generico', 'Ferramenta sem regra específica.', { nestaConversa: false });
}

/** Tradução para a resposta de um hook PreToolUse (null = sem decisão). */
function decisaoParaHook(cls) {
  const mapa = { negar: 'deny', perguntar: 'ask', permitir: 'allow' };
  const decisao = mapa[cls.acao];
  if (!decisao) return null;
  const rotulo = { 'outro-caso': 'outro caso', honorarios: 'honorários', incluido: 'caso incluído nesta conversa', 'peca-com-lacuna': 'peça com lacuna', 'acervo-atalho': 'atalho no acervo' }[cls.tipo] || cls.tipo;
  const nomeCaso = cls.caso && cls.caso.titulo ? `: ${cls.caso.titulo}` : '';
  return { permissionDecision: decisao, permissionDecisionReason: `WrapAdv (${rotulo}${nomeCaso}) — ${cls.motivo}` };
}

// ---------- contexto a partir de variáveis de ambiente (hooks) ----------
/**
 * Monta o contexto no processo do hook. Lê o índice e incluidos.json A CADA chamada.
 * @param {Record<string,string>} env
 * @param {{ readFileSync: Function, realpathSync?: Function }} fsLike
 */
function contextoDeEnv(env, fsLike, plataforma = process.platform) {
  const lerJson = (arq, padrao) => {
    if (!arq) return padrao;
    try { return JSON.parse(fsLike.readFileSync(arq, 'utf8')); } catch { return padrao; }
  };
  const indice = lerJson(env.WRAPADV_INDICE, {});
  const incluidos = lerJson(env.WRAPADV_INCLUIDOS, {});
  const casos = (Array.isArray(indice.casos) ? indice.casos : []).map((c) => ({
    id: c.id, caminho: c.caminho, titulo: c.titulo, fichaDir: c.fichaDir || null,
    area: c.area, sigiloReforcado: Boolean(c.sigiloReforcado), segredoDeJustica: Boolean(c.segredoDeJustica),
  }));
  return {
    plataforma,
    demo: env.WRAPADV_DEMO === '1',
    raiz: env.WRAPADV_RAIZ || null,
    casoDir: env.WRAPADV_CASO || null,
    fichaDir: env.WRAPADV_FICHA || null,
    estiloDir: env.WRAPADV_ESTILO || null,
    mod: env.WRAPADV_MOD === '1',
    dataDir: env.WRAPADV_HOME || null,
    acervoDir: env.WRAPADV_ACERVO || null,
    home: env.HOME || env.USERPROFILE || null,
    casos,
    incluidos: (Array.isArray(incluidos.casos) ? incluidos.casos : []).map((c) => c && c.caminho).filter(Boolean),
    realpath: fsLike.realpathSync ? (p) => fsLike.realpathSync(p) : undefined,
  };
}

module.exports = {
  DIRS_IMUTAVEIS, ESCRITA_PERMITIDA_DIRS, ESCRITA_PERMITIDA_ARQUIVOS, ARQUIVOS_IMUTAVEIS,
  FERRAMENTAS_LEITURA, FERRAMENTAS_ESCRITA, FERRAMENTAS_DE_CAMINHO, PREFIXO_MCP_APP,
  normalizar, dentro, parseMcp, ehFerramentaDeSaida, classificar, classificarCaminho,
  decisaoParaHook, contextoDeEnv, casoDoCaminho, limparPrefixoWindows, candidatosDeCaminho,
};
