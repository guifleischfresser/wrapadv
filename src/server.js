'use strict';
// Origem: guifleischfresser/claude-code-wrap@430b050 (src/server.js), MIT. Adaptado para o WrapAdv.
// Núcleo de segurança mantido: escuta só em 127.0.0.1, checagem de Host e Origin, token por
// execução com timingSafeEqual, JSON obrigatório, CSP default-src 'self', token na query só no SSE.
// Rotas novas: raiz, índice, clientes, casos, catalogar, conversas, cartões, terminal e as
// internas (permissão e sinal de carga). Os endpoints de conversa/caso recebem IDs, nunca caminhos;
// só raiz/adoção recebem caminho, porque é o advogado escolhendo uma pasta.
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { Store, defaultDataDir, writeJsonAtomic, readJson } = require('./store');
const { RunManager } = require('./runner');
const { resolveClaudeBin, which } = require('./which');
const { verificarCli } = require('./cli-status');
const datajud = require('./integracoes/datajud');
const jusbrasil = require('./integracoes/jusbrasil');
const { lerCredenciais, salvarCredenciais, visaoPublica } = require('./integracoes/credenciais');
const { montarMarkdown, gravarMovimentacoes, ARQUIVO: ARQUIVO_MOVIMENTACOES } = require('./integracoes/movimentacoes');
const { modInstalado, pastaClaude } = require('./integracoes/mod');
const { abrirTerminal: abrirTerminalReal } = require('./terminal');
const { MODOS, MODO_PADRAO_DE_FABRICA, listarModos, resolverModo, modoValido } = require('./permissoes/modos');
const { AREAS, areaPorId } = require('./escritorio/areas');
const { validarCnj } = require('./escritorio/cnj');
const { detectarNuvem } = require('./escritorio/nuvem');
const { avisoCaminhoLongo } = require('./escritorio/slug');
const { prepararRaiz, criarCliente, criarCaso, SUBPASTAS_CASO } = require('./escritorio/criar');
const { adotarNoLugar } = require('./escritorio/adotar');
const { acervoEfetivo, validarAcervo, recusarNoAcervo } = require('./escritorio/acervo');
const { escreverEntreMarcas, claudeCaso } = require('./escritorio/claudemd');
const { varrer, tambemEm, textoTambemEm, arvore } = require('./escritorio/varredura');
const { sugerirInclusao } = require('./escritorio/mencoes');
const { varrerDemo, indiceDemo, resumoFicticio, arquivosFicticios } = require('./escritorio/demo-varredura');

const PUBLIC_DIR = path.join(__dirname, '..', 'public');
const MAX_BODY = 5 * 1024 * 1024;
const VERSAO_APP = '0.1.0';
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.json': 'application/json; charset=utf-8',
};
const CSP = [
  "default-src 'self'", "script-src 'self'", "style-src 'self'", "img-src 'self' data:", "font-src 'self'",
  "connect-src 'self'", "object-src 'none'", "base-uri 'none'", "frame-ancestors 'none'", "form-action 'self'",
].join('; ');
const NOMES_CLAUDE = ['claude', 'claude.exe', 'claude.cmd'];
const AVISO_TREINAMENTO = {
  texto: 'Se você usa uma conta pessoal (Pro/Max), confira em claude.ai → Configurações → Privacidade se o uso das suas conversas para treinamento está desligado. Para dados de clientes, prefira um plano comercial (Team, Enterprise ou API).',
  bloqueia: false,
};

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function securityHeaders(res) {
  res.setHeader('Content-Security-Policy', CSP);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
}

function sendJson(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(data));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > MAX_BODY) {
        reject(new HttpError(413, 'Corpo grande demais'));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => {
      const text = Buffer.concat(chunks).toString('utf8');
      if (!text) return resolve({});
      try {
        const obj = JSON.parse(text);
        resolve(obj && typeof obj === 'object' ? obj : {});
      } catch {
        reject(new HttpError(400, 'JSON inválido'));
      }
    });
    req.on('error', reject);
  });
}

function safeEqual(a, b) {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

/** Normaliza o caminho digitado/colado pelo usuário. */
function cleanFolderPath(input) {
  let p = String(input || '').trim();
  if ((p.startsWith('"') && p.endsWith('"')) || (p.startsWith("'") && p.endsWith("'"))) p = p.slice(1, -1).trim();
  return p;
}

const ehDir = (p) => { try { return fs.statSync(p).isDirectory(); } catch { return false; } };
const dentroDe = (a, b) => { const r = path.relative(b, a); return r === '' || (!r.startsWith('..') && !path.isAbsolute(r)); };

/** O binário do Claude só pode ser claude, claude.exe ou claude.cmd existentes. */
function validarClaudeBin(valor, env) {
  const v = cleanFolderPath(valor);
  if (!v) return '';
  const base = path.basename(v).toLowerCase();
  if (!NOMES_CLAUDE.includes(base)) throw new HttpError(400, 'O programa deve se chamar claude, claude.exe ou claude.cmd.');
  const achado = which(v, { env });
  if (!achado) throw new HttpError(400, 'Programa não encontrado.');
  return achado;
}

function createApp({
  dataDir = defaultDataDir(), host = '127.0.0.1', log = () => {}, env = process.env, storeDebounceMs, sinalTimeoutMs,
  abrirTerminal = abrirTerminalReal, plataforma = process.platform, fetchExterno = globalThis.fetch,
} = {}) {
  const store = new Store({ dataDir, debounceMs: storeDebounceMs });
  const token = crypto.randomBytes(24).toString('hex');
  let port = 0;
  let indice = null;
  let cliCache = null;

  const vazio = () => ({ versao: 1, raiz: null, geradoEm: null, nuvem: detectarNuvem(''), areas: AREAS.map((a) => ({ ...a, clientes: 0, casos: 0 })), clientes: [], casos: [], naoCatalogadas: [] });
  const demoForcado = () => env.WRAPADV_DEMO === '1';
  const demoAtivo = () => demoForcado() || store.getConfig().modoDemo === true;
  function reindexar() {
    const cfg = store.getConfig();
    if (demoAtivo()) indice = indiceDemo(cfg.demoRaiz);
    else indice = cfg.raiz && ehDir(cfg.raiz) ? varrer(cfg.raiz, { adotados: cfg.adotados, ignorados: cfg.ignorados }) : vazio();
    store.setIndice(indice);
    return indice;
  }
  const getIndice = () => indice || reindexar();

  // Acervo somente leitura: env (WRAPADV_ACERVO) → config.json → desligado. Validado a cada uso.
  const escritorios = () => [store.getConfig().raiz, escritorioDoMod()];
  const acervoView = () => acervoEfetivo({ config: store.getConfig(), env, escritorios: escritorios(), dataDir });
  const acervoAtual = () => acervoView().caminho;

  const runs = new RunManager({ store, log, env, getBaseUrl: () => `http://127.0.0.1:${port}`, getIndice, getAcervo: acervoAtual, sinalTimeoutMs, plataforma });
  const indexTemplate = fs.readFileSync(path.join(PUBLIC_DIR, 'index.html'), 'utf8');
  reindexar();

  const allowedHosts = () => new Set([`127.0.0.1:${port}`, `localhost:${port}`]);
  const allowedOrigins = () => new Set([`http://127.0.0.1:${port}`, `http://localhost:${port}`]);

  function serveStatic(req, res, pathname) {
    if (pathname === '/' || pathname === '/index.html') {
      const html = indexTemplate.replace('__WRAPADV_TOKEN__', token);
      res.writeHead(200, { 'Content-Type': MIME['.html'], 'Cache-Control': 'no-store' });
      return res.end(html);
    }
    let rel;
    try { rel = decodeURIComponent(pathname); } catch { throw new HttpError(400, 'URL inválida'); }
    const file = path.normalize(path.join(PUBLIC_DIR, rel));
    if (!file.startsWith(PUBLIC_DIR + path.sep)) throw new HttpError(404, 'Não encontrado');
    let stat;
    try { stat = fs.statSync(file); } catch { stat = null; }
    if (!stat || !stat.isFile()) throw new HttpError(404, 'Não encontrado');
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Content-Length': stat.size, 'Cache-Control': 'no-cache' });
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(file).pipe(res);
    return undefined;
  }

  function openSse(req, res) {
    res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
    res.write('retry: 2000\n\n');
    const send = (data) => res.write(`data: ${JSON.stringify(data)}\n\n`);
    const ping = setInterval(() => res.write(': ping\n\n'), 15000);
    ping.unref();
    req.on('close', () => clearInterval(ping));
    return send;
  }

  // ---------- helpers de domínio ----------
  const raizAtual = () => store.getConfig().raiz;
  /** Rotas que gravam nas pastas do usuário: no demo, nenhuma delas roda. */
  function exigirModoAdvogado() {
    if (demoAtivo()) throw Object.assign(new HttpError(409, 'Indisponível no modo demo: as pastas são somente leitura.'), { codigo: 'modo-demo' });
  }
  function exigirRaiz() {
    const r = raizAtual();
    if (!r || !ehDir(r)) throw new HttpError(400, 'Escolha a pasta do escritório primeiro.');
    return r;
  }
  function requireCaso(id) {
    const caso = getIndice().casos.find((c) => c.id === id);
    if (!caso) throw new HttpError(404, 'Caso não encontrado');
    return caso;
  }
  function requireTarefa(id) {
    const t = store.getTarefa(id);
    if (!t) throw new HttpError(404, 'Conversa não encontrada');
    return t;
  }
  const clienteDe = (clienteId) => getIndice().clientes.find((c) => c.id === clienteId) || null;
  const erroDeDominio = (err) => (err.status ? new HttpError(err.status, err.message) : err);

  function casoView(caso) {
    const cfg = store.getConfig();
    const cliente = clienteDe(caso.clienteId);
    const area = areaPorId(caso.area);
    const modo = caso.demo ? MODO_PADRAO_DE_FABRICA : resolverModo({ caso: { claude: { modo: caso.claudeModo } }, config: cfg });
    return {
      ...caso,
      cliente: cliente ? { id: cliente.id, nome: cliente.nomeExibicao, tipo: cliente.tipo } : null,
      areaNome: area ? area.nome : caso.area,
      modo: { configurado: caso.claudeModo, efetivo: modo, rotulo: MODOS[modo].rotulo, aviso: Boolean(MODOS[modo].aviso) },
      nuvem: detectarNuvem(caso.caminho),
      avisoCaminho: avisoCaminhoLongo(caso.caminho),
      tambemEm: textoTambemEm(tambemEm(getIndice(), caso.clienteId, caso.area)),
      conversas: store.listTarefas(caso.id).length,
    };
  }

  function clienteView(cli) {
    const ind = getIndice();
    return {
      id: cli.id, tipo: cli.tipo, nome: cli.nome, nomeExibicao: cli.nomeExibicao, documentoMascarado: cli.documentoMascarado,
      areas: cli.areas.map((a) => ({ area: a.area, nome: (areaPorId(a.area) || {}).nome || a.area, casos: ind.casos.filter((c) => c.clienteId === cli.id && c.area === a.area).length })),
      casos: ind.casos.filter((c) => c.clienteId === cli.id).map((c) => ({ id: c.id, titulo: c.titulo, area: c.area, fase: c.fase, numeroCnj: c.numeroCnj })),
    };
  }

  function tarefaView(t) {
    return { id: t.id, casoId: t.casoId, titulo: t.titulo, atualizadoEm: t.atualizadoEm, running: runs.isRunning(t.id), temSessao: Boolean(t.sessaoIniciada) };
  }

  function demoView() {
    const cfg = store.getConfig();
    const ind = getIndice();
    const v = { ativo: demoAtivo(), forcadoPorAmbiente: demoForcado(), preferencia: cfg.modoDemo === true, raiz: cfg.demoRaiz };
    return v.ativo ? { ...v, ...ind.demo, casos: ind.casos.length, nuvem: ind.nuvem } : v;
  }

  /** Liga ou desliga: conversas em andamento são encerradas para nenhuma rodar sob as regras do outro modo. */
  function trocarModoDemo(ligar) {
    if (!ligar && demoForcado()) throw new HttpError(409, 'O demo está forçado por WRAPADV_DEMO=1. Feche o app, tire a variável e abra de novo.');
    if (store.getConfig().modoDemo !== ligar) store.updateConfig({ modoDemo: ligar });
    runs.stopAll();
    store.log(ligar ? 'demo_ligado' : 'demo_desligado');
    reindexar();
    runs.emitGlobal({ type: 'state' });
  }

  async function statusView(consultarCli) {
    const cfg = store.getConfig();
    const bin = resolveClaudeBin({ configured: cfg.claudeBin, env });
    let cli = { encontrado: Boolean(bin), versao: null, versaoOk: false, loggedIn: null, projectsDirectory: null, erro: bin ? null : 'Claude Code não encontrado.' };
    if (bin && consultarCli) {
      if (!cliCache || cliCache.file !== bin.file || Date.now() - cliCache.em > 30000) cliCache = { file: bin.file, em: Date.now(), r: await verificarCli(bin, { env }) };
      cli = cliCache.r;
    }
    const modoPadrao = resolverModo({ config: cfg });
    return {
      app: { nome: 'WrapAdv', versao: VERSAO_APP, plataforma },
      cli: { ...cli, caminho: bin ? bin.file : null },
      raiz: { definida: Boolean(cfg.raiz), caminho: cfg.raiz, sugerida: path.join(os.homedir(), 'WrapAdv'), existe: Boolean(cfg.raiz && ehDir(cfg.raiz)), nuvem: detectarNuvem(cfg.raiz || '') },
      modoPadrao, modos: listarModos(), demo: demoView(), acervo: acervoView(),
      avisoTreinamento: { ...AVISO_TREINAMENTO, visto: cfg.avisoTreinamentoVisto },
      mod: { detectado: modInstalado(env), escritorio: escritorioDoMod(), integrado: modInstalado(env) },
    };
  }

  /** Pasta ESCRITORIO do mod (config.json do assistente jurídico), se existir; senão ~/ESCRITORIO. */
  function escritorioDoMod() {
    const cfg = readJson(path.join(pastaClaude(env), 'advogado', 'config.json'), null);
    const candidatos = [cfg && typeof cfg.escritorio === 'string' ? cfg.escritorio : null, path.join(os.homedir(), 'ESCRITORIO')].filter(Boolean);
    return candidatos.find(ehDir) || null;
  }

  /** Arquivos de cada subpasta do caso (só nomes, tamanhos e datas; nunca caminhos). */
  function arquivosDoCaso(caso) {
    if (caso.demo) return arquivosFicticios();
    return SUBPASTAS_CASO.map((nome) => {
      let itens = [];
      try {
        itens = fs.readdirSync(path.join(caso.caminho, nome), { withFileTypes: true })
          .filter((e) => !e.name.startsWith('.'))
          .map((e) => {
            let st = null;
            try { st = fs.statSync(path.join(caso.caminho, nome, e.name)); } catch { /* sumiu */ }
            return { nome: e.name, pasta: e.isDirectory(), tamanho: st && !e.isDirectory() ? st.size : null, modificadoEm: st ? st.mtime.toISOString() : null };
          })
          .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
      } catch { /* pasta ausente em caso adotado */ }
      return { nome, total: itens.length, itens: itens.slice(0, 100) };
    });
  }

  /** Linhas da tabela do PRAZOS.md do caso: [{ vencimento, oQueFazer, origem, status }]. */
  function prazosDoCaso(caso) {
    let texto = '';
    try { texto = fs.readFileSync(path.join(caso.caminho, 'PRAZOS.md'), 'utf8'); } catch { return []; }
    return texto.split(/\r?\n/).filter((l) => l.trim().startsWith('|'))
      .map((l) => l.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim()))
      .filter((c) => c.length >= 3 && !/^-+$/.test(c[0].replace(/[:\s]/g, '')) && !/^vencimento$/i.test(c[0]) && c.some(Boolean))
      .map((c) => ({ vencimento: c[0], oQueFazer: c[1], origem: c[2] || '', status: c[3] || '' }));
  }

  function caminhoEscolhido(body) {
    const p = cleanFolderPath(body.caminho);
    if (!p) throw new HttpError(400, 'Informe o caminho da pasta.');
    if (!path.isAbsolute(p)) throw new HttpError(400, 'Use um caminho absoluto (ex.: C:\\Users\\voce\\Escritório ou /home/voce/escritorio).');
    const resolvido = path.resolve(p);
    if (dentroDe(resolvido, path.resolve(dataDir)) || dentroDe(path.resolve(dataDir), resolvido)) throw new HttpError(400, 'Esta pasta não pode ser usada.');
    return resolvido;
  }

  /** Valida o acervo vindo da UI: '' ou null limpa; recusado se WRAPADV_ACERVO estiver forçando. */
  function acervoDoCorpo(valor) {
    if (acervoView().forcadoPorAmbiente) throw new HttpError(409, 'O acervo está definido por WRAPADV_ACERVO. Feche o app, tire a variável e abra de novo para editar aqui.');
    if (valor === null || (typeof valor === 'string' && !valor.trim())) return null;
    if (typeof valor !== 'string') throw new HttpError(400, 'Informe o caminho da pasta do acervo.');
    try {
      return validarAcervo(valor, { escritorios: escritorios(), dataDir });
    } catch (err) { throw erroDeDominio(err); }
  }

  /** O app nunca grava no acervo: rotas que escrevem em pastas do usuário passam por aqui. */
  function naoGravarNoAcervo(caminho) {
    try { recusarNoAcervo(caminho, acervoAtual()); } catch (err) { throw erroDeDominio(err); }
  }

  const STATUS_DO_ERRO_DEMO ={ permissao: 403, 'nao-encontrada': 404 };

  /** Erros das integrações viram resposta com a mensagem em português (nunca com a chave). */
  const erroDeIntegracao = (err) => (err instanceof datajud.ErroDatajud || err instanceof jusbrasil.ErroJusbrasil
    ? Object.assign(new HttpError(err.status || 424, err.message), { codigo: err.codigo })
    : err);

  /** Consulta a fonte escolhida e grava MOVIMENTACOES.md no caso. Só roda no clique do advogado. */
  async function buscarMovimentacoes(caso, body) {
    const fonte = body.fonte === 'jusbrasil' ? 'jusbrasil' : (body.fonte === 'datajud' || body.fonte === undefined ? 'datajud' : null);
    if (!fonte) throw new HttpError(400, 'Fonte inválida (use datajud ou jusbrasil).');
    const numero = typeof body.numero === 'string' && body.numero.trim() ? body.numero : caso.numeroCnj;
    if (!numero) throw new HttpError(400, 'Este caso não tem número de processo. Preencha o número CNJ no caso primeiro.');
    const cred = lerCredenciais(dataDir, env);
    let r;
    try {
      r = fonte === 'datajud'
        ? await datajud.consultarProcesso({ numero, alias: typeof body.tribunal === 'string' && body.tribunal.trim() ? body.tribunal.trim() : undefined, chave: cred.datajud.chave, fetch: fetchExterno })
        : await jusbrasil.consultarProcesso({ numero, token: cred.jusbrasil.token, base: cred.jusbrasil.base || undefined, fetch: fetchExterno });
    } catch (err) {
      store.log('integracao_falhou', { fonte, casoId: caso.id, codigo: err.codigo || null });
      throw erroDeIntegracao(err);
    }
    const md = montarMarkdown({ fonte, numero: String(numero), processos: r.processos });
    gravarMovimentacoes(caso.caminho, md);
    const total = r.processos.reduce((n, p) => n + p.movimentos.length, 0);
    // Registro local do que saiu da máquina: só a fonte e o caso (o número fica no caso.json).
    store.log('integracao_consulta', { fonte, casoId: caso.id, registros: r.processos.length, movimentacoes: total });
    return { fonte, arquivo: ARQUIVO_MOVIMENTACOES, registros: r.processos.length, movimentacoes: total, tribunal: r.tribunal || null, ultima: (r.processos[0] && r.processos[0].movimentos[0]) || null };
  }

  // [método, regex, handler(req, res, params, url)]
  const routes = [
    ['GET', /^\/api\/integracoes$/, (req, res) => sendJson(res, 200, visaoPublica(lerCredenciais(dataDir, env)))],
    ['PUT', /^\/api\/integracoes$/, async (req, res) => {
      const body = await readBody(req);
      try { salvarCredenciais(dataDir, body); } catch (err) { throw erroDeDominio(err); }
      store.log('integracoes_alteradas', { datajud: Boolean(body.datajud), jusbrasil: Boolean(body.jusbrasil) });
      sendJson(res, 200, visaoPublica(lerCredenciais(dataDir, env)));
    }],
    ['POST', /^\/api\/integracoes\/datajud\/testar$/, async (req, res) => {
      exigirModoAdvogado();
      try { await datajud.testarChave({ chave: lerCredenciais(dataDir, env).datajud.chave, fetch: fetchExterno }); } catch (err) { throw erroDeIntegracao(err); }
      sendJson(res, 200, { ok: true });
    }],
    ['POST', /^\/api\/casos\/([\w-]+)\/movimentacoes$/, async (req, res, [id]) => {
      exigirModoAdvogado();
      const caso = requireCaso(id);
      naoGravarNoAcervo(caso.caminho);
      const body = await readBody(req);
      sendJson(res, 200, await buscarMovimentacoes(caso, body));
    }],
    ['GET', /^\/api\/status$/, async (req, res, _p, url) => sendJson(res, 200, await statusView(url.searchParams.get('cli') !== '0'))],

    ['GET', /^\/api\/config$/, (req, res) => {
      const cfg = store.getConfig();
      sendJson(res, 200, { raiz: cfg.raiz, modoPadrao: cfg.modoPadrao, modoPadraoEfetivo: resolverModo({ config: cfg }), claudeBin: cfg.claudeBin, modos: listarModos(), avisoTreinamentoVisto: cfg.avisoTreinamentoVisto, acervo: acervoView() });
    }],
    ['PUT', /^\/api\/config$/, async (req, res) => {
      const body = await readBody(req);
      const patch = {};
      if (body.modoPadrao !== undefined) {
        if (body.modoPadrao !== null && !modoValido(body.modoPadrao)) throw new HttpError(400, 'Modo de permissão inválido');
        patch.modoPadrao = body.modoPadrao;
      }
      if (body.claudeBin !== undefined) patch.claudeBin = validarClaudeBin(typeof body.claudeBin === 'string' ? body.claudeBin : '', env);
      if (typeof body.avisoTreinamentoVisto === 'boolean') patch.avisoTreinamentoVisto = body.avisoTreinamentoVisto;
      if (body.acervoRaiz !== undefined) patch.acervoRaiz = acervoDoCorpo(body.acervoRaiz);
      const cfg = store.updateConfig(patch);
      if (patch.acervoRaiz !== undefined) store.log(patch.acervoRaiz ? 'acervo_definido' : 'acervo_removido');
      cliCache = null;
      runs.cliCache = null;
      runs.emitGlobal({ type: 'state' });
      sendJson(res, 200, { modoPadrao: cfg.modoPadrao, modoPadraoEfetivo: resolverModo({ config: cfg }), claudeBin: cfg.claudeBin, acervo: acervoView() });
    }],

    // Modo demo: o cliente manda só a preferência e o caminho que o usuário escolheu.
    ['GET', /^\/api\/demo$/, (req, res) => sendJson(res, 200, demoView())],
    ['PUT', /^\/api\/demo$/, async (req, res) => {
      const body = await readBody(req);
      if (typeof body.ativo !== 'boolean') throw new HttpError(400, 'Informe ativo: true ou false.');
      trocarModoDemo(body.ativo);
      sendJson(res, 200, demoView());
    }],
    ['POST', /^\/api\/demo\/raiz$/, async (req, res) => {
      if (!demoAtivo()) throw new HttpError(409, 'Ligue o modo demo antes de escolher a pasta.');
      const body = await readBody(req);
      const caminho = caminhoEscolhido(body);
      if (path.parse(caminho).root === caminho) throw new HttpError(400, 'Escolha uma pasta, não a raiz do disco.');
      const { erro } = varrerDemo(caminho);
      if (erro) throw Object.assign(new HttpError(STATUS_DO_ERRO_DEMO[erro.codigo] || 400, erro.mensagem), { codigo: erro.codigo });
      runs.stopAll();
      store.updateConfig({ demoRaiz: caminho });
      store.log('demo_raiz_definida');
      reindexar();
      runs.emitGlobal({ type: 'state' });
      sendJson(res, 200, demoView());
    }],

    ['POST', /^\/api\/raiz$/, async (req, res) => {
      exigirModoAdvogado();
      const body = await readBody(req);
      const caminho = caminhoEscolhido(body);
      const acervo = acervoAtual();
      const real = (() => { try { return fs.realpathSync(caminho); } catch { return caminho; } })();
      if (acervo && (dentroDe(real, acervo) || dentroDe(acervo, real))) throw new HttpError(400, 'A pasta do escritório não pode ser o acervo nem ficar dentro ou acima dele: o acervo é somente leitura.');
      const acao = body.acao;
      if (!['escolher', 'criar', 'adotar'].includes(acao)) throw new HttpError(400, 'Ação inválida (escolher, criar ou adotar).');
      if (acao === 'criar') {
        if (fs.existsSync(caminho) && (!ehDir(caminho) || fs.readdirSync(caminho).length)) throw new HttpError(400, 'A pasta já existe e não está vazia. Use "adotar" ou escolha outra.');
        prepararRaiz(caminho);
      } else {
        if (!ehDir(caminho)) throw new HttpError(400, 'Pasta não encontrada.');
        if (acao === 'escolher') {
          const vazia = fs.readdirSync(caminho).length === 0;
          const jaTem = fs.existsSync(path.join(caminho, 'ESTILO')) || fs.existsSync(path.join(caminho, '_cadastro'));
          if (!vazia && !jaTem) throw Object.assign(new HttpError(400, 'Esta pasta já tem arquivos. Para usá-la sem mudar nada, escolha "Adotar no lugar".'), { codigo: 'usar-adotar' });
          prepararRaiz(caminho);
        }
        // adotar: não grava nada na pasta
      }
      store.updateConfig({ raiz: caminho });
      store.log('raiz_definida', { acao });
      reindexar();
      runs.emitGlobal({ type: 'state' });
      sendJson(res, 200, { raiz: caminho, acao, nuvem: detectarNuvem(caminho), avisoCaminho: avisoCaminhoLongo(caminho), casos: getIndice().casos.length });
    }],
    ['POST', /^\/api\/raiz\/preparar$/, (req, res) => {
      exigirModoAdvogado();
      prepararRaiz(exigirRaiz());
      reindexar();
      sendJson(res, 200, { ok: true });
    }],

    ['GET', /^\/api\/indice$/, (req, res) => sendJson(res, 200, getIndice())],
    ['POST', /^\/api\/indice\/atualizar$/, (req, res) => {
      reindexar();
      runs.emitGlobal({ type: 'state' });
      sendJson(res, 200, getIndice());
    }],
    ['GET', /^\/api\/arvore$/, (req, res) => sendJson(res, 200, { raiz: getIndice().raiz, areas: arvore(getIndice()), naoCatalogadas: getIndice().naoCatalogadas.length })],
    ['GET', /^\/api\/areas$/, (req, res) => sendJson(res, 200, getIndice().areas)],
    ['GET', /^\/api\/areas\/([\w-]+)$/, (req, res, [id]) => {
      const area = getIndice().areas.find((a) => a.id === id);
      if (!area) throw new HttpError(404, 'Área não encontrada');
      const clientes = getIndice().clientes.filter((c) => c.areas.some((x) => x.area === id)).map(clienteView);
      sendJson(res, 200, { ...area, clientes });
    }],
    ['GET', /^\/api\/clientes\/([\w-]+)$/, (req, res, [id]) => {
      const cli = clienteDe(id);
      if (!cli) throw new HttpError(404, 'Cliente não encontrado');
      const view = clienteView(cli);
      sendJson(res, 200, { ...view, tambemEm: tambemEm(getIndice(), id, null), tambemEmTexto: textoTambemEm(tambemEm(getIndice(), id, null)) });
    }],
    ['GET', /^\/api\/casos\/([\w-]+)$/, (req, res, [id]) => sendJson(res, 200, casoView(requireCaso(id)))],
    ['GET', /^\/api\/casos\/([\w-]+)\/arquivos$/, (req, res, [id]) => sendJson(res, 200, arquivosDoCaso(requireCaso(id)))],
    ['GET', /^\/api\/casos\/([\w-]+)\/resumo$/, (req, res, [id]) => {
      const caso = requireCaso(id);
      if (caso.demo) return sendJson(res, 200, resumoFicticio(caso));
      let dossie = '';
      try { dossie = fs.readFileSync(path.join(caso.caminho, 'DOSSIE.md'), 'utf8').slice(0, 8000); } catch { /* sem dossiê */ }
      return sendJson(res, 200, { dossie, prazos: prazosDoCaso(caso) });
    }],
    ['PUT', /^\/api\/casos\/([\w-]+)\/modo$/, async (req, res, [id]) => {
      exigirModoAdvogado();
      const caso = requireCaso(id);
      naoGravarNoAcervo(caso.caminho);
      const body = await readBody(req);
      if (body.modo !== null && !modoValido(body.modo)) throw new HttpError(400, 'Modo de permissão inválido');
      const arq = path.join(caso.caminho, 'caso.json');
      const dados = readJson(arq, null);
      if (!dados || dados.id !== caso.id) throw new HttpError(409, 'caso.json não encontrado');
      writeJsonAtomic(arq, { ...dados, claude: { ...(dados.claude || {}), modo: body.modo } });
      reindexar();
      sendJson(res, 200, casoView(requireCaso(id)));
    }],
    ['POST', /^\/api\/casos\/([\w-]+)\/claude-md$/, (req, res, [id]) => {
      // Ação explícita: gera o CLAUDE.md (entre marcas) de um caso adotado. O adotar não faz isso.
      exigirModoAdvogado();
      const caso = requireCaso(id);
      naoGravarNoAcervo(caso.caminho);
      const dados = readJson(path.join(caso.caminho, 'caso.json'), null);
      if (!dados) throw new HttpError(409, 'caso.json não encontrado');
      const cli = clienteDe(caso.clienteId);
      escreverEntreMarcas(path.join(caso.caminho, 'CLAUDE.md'), claudeCaso(dados, cli ? { nomeExibicao: cli.nomeExibicao, nome: cli.nome } : null));
      sendJson(res, 200, { ok: true });
    }],

    ['GET', /^\/api\/cnj$/, (req, res, _p, url) => sendJson(res, 200, validarCnj(url.searchParams.get('numero') || ''))],
    ['GET', /^\/api\/nuvem$/, (req, res, _p, url) => sendJson(res, 200, detectarNuvem(url.searchParams.get('caminho') || ''))],

    ['POST', /^\/api\/clientes$/, async (req, res) => {
      exigirModoAdvogado();
      const raiz = exigirRaiz();
      const body = await readBody(req);
      try {
        const r = criarCliente(raiz, { tipo: body.tipo, nome: body.nome, documento: body.documento, areas: Array.isArray(body.areas) ? body.areas : [], contatos: body.contatos, observacoes: body.observacoes });
        reindexar();
        runs.emitGlobal({ type: 'state' });
        sendJson(res, 200, clienteView(clienteDe(r.cliente.id)));
      } catch (err) { throw erroDeDominio(err); }
    }],
    ['POST', /^\/api\/casos$/, async (req, res) => {
      exigirModoAdvogado();
      const raiz = exigirRaiz();
      const body = await readBody(req);
      try {
        const r = criarCaso(raiz, body);
        reindexar();
        runs.emitGlobal({ type: 'state' });
        sendJson(res, 200, { ...casoView(requireCaso(r.caso.id)), aviso: r.aviso });
      } catch (err) { throw erroDeDominio(err); }
    }],

    ['GET', /^\/api\/catalogar\/candidatos$/, (req, res) => sendJson(res, 200, getIndice().naoCatalogadas)],
    ['POST', /^\/api\/catalogar\/adotar$/, async (req, res) => {
      exigirModoAdvogado();
      const body = await readBody(req);
      const casoDir = caminhoEscolhido({ caminho: body.caminho });
      const clienteDir = body.clienteDir ? caminhoEscolhido({ caminho: body.clienteDir }) : undefined;
      try {
        const r = adotarNoLugar({
          casoDir, clienteDir, area: body.area, clienteId: body.clienteId, cliente: body.cliente, titulo: body.titulo,
          assunto: body.assunto, numeroCnj: body.numeroCnj, fase: body.fase, parteContraria: body.parteContraria, privacidade: body.privacidade,
        }, { acervo: acervoAtual() });
        const raiz = raizAtual();
        if (!raiz || !dentroDe(casoDir, raiz)) store.updateConfig({ adotados: [...new Set([...store.getConfig().adotados, casoDir])] });
        store.log('caso_adotado', { casoId: r.caso.id });
        reindexar();
        runs.emitGlobal({ type: 'state' });
        sendJson(res, 200, { ...casoView(requireCaso(r.caso.id)), escritos: r.escritos.map((p) => path.basename(p)) });
      } catch (err) { throw erroDeDominio(err); }
    }],
    ['POST', /^\/api\/catalogar\/ignorar$/, async (req, res) => {
      exigirModoAdvogado();
      const body = await readBody(req);
      const p = caminhoEscolhido({ caminho: body.caminho });
      store.updateConfig({ ignorados: [...new Set([...store.getConfig().ignorados, p])] });
      reindexar();
      sendJson(res, 200, { ok: true });
    }],

    // ---------- conversas ----------
    ['GET', /^\/api\/casos\/([\w-]+)\/conversas$/, (req, res, [id]) => {
      requireCaso(id);
      sendJson(res, 200, store.listTarefas(id).map(tarefaView));
    }],
    ['POST', /^\/api\/casos\/([\w-]+)\/conversas$/, async (req, res, [id]) => {
      const caso = requireCaso(id);
      const body = await readBody(req);
      // No demo o padrão é "só UI": o Claude só abre com a confirmação explícita, feita na tela do caso.
      if (caso.demo && body.confirmarClaudeDemo !== true) throw Object.assign(new HttpError(409, 'Confirme antes de abrir o Claude nesta pasta.'), { codigo: 'confirmar-claude-demo' });
      const t = store.createTarefa(id, body.titulo);
      runs.emitGlobal({ type: 'state' });
      sendJson(res, 200, tarefaView(t));
    }],
    ['GET', /^\/api\/conversas\/([\w-]+)$/, (req, res, [id]) => {
      requireTarefa(id);
      sendJson(res, 200, runs.snapshot(id));
    }],
    ['DELETE', /^\/api\/conversas\/([\w-]+)$/, (req, res, [id]) => {
      requireTarefa(id);
      runs.stop(id);
      store.deleteTarefa(id);
      runs.emit(id, { kind: 'deleted' });
      runs.emitGlobal({ type: 'state' });
      sendJson(res, 200, { ok: true });
    }],
    ['GET', /^\/api\/conversas\/([\w-]+)\/stream$/, (req, res, [id]) => {
      requireTarefa(id);
      const send = openSse(req, res);
      send(runs.snapshot(id));
      const off = runs.subscribe(id, send);
      req.on('close', off);
    }],
    ['GET', /^\/api\/eventos$/, (req, res) => {
      const send = openSse(req, res);
      send({ type: 'hello' });
      const off = runs.subscribeGlobal(send);
      req.on('close', off);
    }],
    ['POST', /^\/api\/conversas\/([\w-]+)\/mensagens$/, async (req, res, [id]) => {
      requireTarefa(id);
      const body = await readBody(req);
      const texto = typeof body.texto === 'string' ? body.texto : '';
      if (!texto.trim()) throw new HttpError(400, 'Mensagem vazia');
      const incluir = Array.isArray(body.incluir) ? body.incluir.filter((x) => typeof x === 'string') : [];
      try { sendJson(res, 200, await runs.start(id, texto, { incluir })); } catch (err) { throw erroDeDominio(err); }
    }],
    ['POST', /^\/api\/conversas\/([\w-]+)\/parar$/, (req, res, [id]) => {
      requireTarefa(id);
      sendJson(res, 200, { stopped: runs.stop(id) });
    }],
    ['GET', /^\/api\/conversas\/([\w-]+)\/incluidos$/, (req, res, [id]) => {
      requireTarefa(id);
      sendJson(res, 200, runs.incluidos(id));
    }],
    ['POST', /^\/api\/conversas\/([\w-]+)\/incluidos$/, async (req, res, [id]) => {
      requireTarefa(id);
      const body = await readBody(req);
      if (typeof body.casoId !== 'string') throw new HttpError(400, 'Informe o caso.');
      try { sendJson(res, 200, runs.incluir(id, body.casoId, 'botao').lista); } catch (err) { throw erroDeDominio(err); }
    }],
    ['DELETE', /^\/api\/conversas\/([\w-]+)\/incluidos\/([\w-]+)$/, (req, res, [id, casoId]) => {
      requireTarefa(id);
      sendJson(res, 200, runs.remover(id, casoId));
    }],
    ['POST', /^\/api\/conversas\/([\w-]+)\/sugestoes$/, async (req, res, [id]) => {
      const t = requireTarefa(id);
      const body = await readBody(req);
      const ja = runs.incluidos(id).map((c) => c.casoId);
      // Só sugere: nada é gravado aqui.
      sendJson(res, 200, sugerirInclusao(String(body.texto || ''), getIndice(), { excluir: [...ja, t.casoId] }));
    }],
    ['GET', /^\/api\/conversas\/([\w-]+)\/mencoes$/, (req, res, [id], url) => {
      const t = requireTarefa(id);
      const q = (url.searchParams.get('q') || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
      const ind = getIndice();
      const lista = ind.casos.filter((c) => c.id !== t.casoId).map((c) => {
        const cli = ind.clientes.find((x) => x.id === c.clienteId);
        return { casoId: c.id, titulo: c.titulo, cliente: cli ? cli.nomeExibicao : null, area: c.area, numeroCnj: c.numeroCnj };
      }).filter((c) => !q || `${c.titulo} ${c.cliente} ${c.numeroCnj || ''}`.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().includes(q));
      sendJson(res, 200, lista.slice(0, 10));
    }],
    ['POST', /^\/api\/conversas\/([\w-]+)\/terminal$/, async (req, res, [id]) => {
      requireTarefa(id);
      let preparo;
      try { preparo = runs.prepararTerminal(id); } catch (err) { throw erroDeDominio(err); }
      const r = await abrirTerminal({ plataforma, ...preparo });
      sendJson(res, 200, { aberto: r.aberto, comando: r.copiar });
    }],
    ['POST', /^\/api\/cartoes\/([\w-]+)$/, async (req, res, [id]) => {
      const body = await readBody(req);
      try { sendJson(res, 200, runs.decide(id, body)); } catch (err) { throw erroDeDominio(err); }
    }],
  ];

  async function handleInternal(req, res, pathname) {
    const runToken = req.headers['x-wrapadv-run-token'];
    const body = await readBody(req);
    try {
      if (pathname === '/api/interno/permissao') return sendJson(res, 200, await runs.handlePermissionRequest(body, runToken));
      return sendJson(res, 200, runs.sessaoCarregada(body, runToken));
    } catch (err) { throw erroDeDominio(err); }
  }

  async function handle(req, res) {
    securityHeaders(res);
    // Proteção contra DNS rebinding: só aceita Host local na porta certa.
    const hostHeader = String(req.headers.host || '').toLowerCase();
    if (!allowedHosts().has(hostHeader)) throw new HttpError(421, 'Host não permitido');

    const url = new URL(req.url, `http://${hostHeader}`);
    const pathname = url.pathname;
    const origin = req.headers.origin;
    const safeMethod = req.method === 'GET' || req.method === 'HEAD';
    if (origin !== undefined && !allowedOrigins().has(origin)) throw new HttpError(403, 'Origem não permitida');

    // Saúde pública mínima: só diz que é o WrapAdv.
    // Vem depois da checagem de Host e Origin e não expõe dados nem token.
    if (pathname === '/api/saude') {
      if (!safeMethod) throw new HttpError(405, 'Método não permitido');
      return sendJson(res, 200, { app: 'wrapadv', ok: true });
    }

    if (pathname === '/api/interno/permissao' || pathname === '/api/interno/sessao-carregada') {
      if (req.method !== 'POST') throw new HttpError(405, 'Método não permitido');
      if (origin !== undefined) throw new HttpError(403, 'Origem não permitida');
      return handleInternal(req, res, pathname);
    }

    if (pathname.startsWith('/api/')) {
      // O token vai no cabeçalho; na query só nas rotas SSE (EventSource não envia cabeçalhos).
      const sse = /^\/api\/conversas\/[\w-]+\/stream$/.test(pathname) || pathname === '/api/eventos';
      const given = req.headers['x-wrapadv-token'] || (sse ? url.searchParams.get('token') : '') || '';
      if (!safeEqual(given, token)) throw new HttpError(401, 'Token inválido');
      if (!safeMethod) {
        const ct = String(req.headers['content-type'] || '');
        if (req.method !== 'DELETE' && !ct.startsWith('application/json')) throw new HttpError(415, 'Use application/json');
      }
      for (const [method, re, fn] of routes) {
        if (method !== req.method) continue;
        const m = re.exec(pathname);
        if (m) return fn(req, res, m.slice(1), url);
      }
      throw new HttpError(404, 'Rota não encontrada');
    }

    if (!safeMethod) throw new HttpError(405, 'Método não permitido');
    return serveStatic(req, res, pathname);
  }

  const server = http.createServer((req, res) => {
    Promise.resolve()
      .then(() => handle(req, res))
      .catch((err) => {
        const status = err.status || 500;
        if (status >= 500) log(`erro: ${err.message}`);
        if (res.headersSent) { res.end(); return; }
        sendJson(res, status, { error: status >= 500 ? 'Erro interno' : err.message, ...(err.codigo ? { codigo: err.codigo } : {}) });
      });
  });
  // Pedidos de permissão ficam abertos (long-poll); não derrube por timeout.
  server.requestTimeout = 0;
  server.headersTimeout = 30000;

  function listenOn(p) {
    return new Promise((resolve, reject) => {
      const onError = (err) => { server.off('listening', onListening); reject(err); };
      const onListening = () => { server.off('error', onError); resolve(server.address().port); };
      server.once('error', onError);
      server.once('listening', onListening);
      server.listen(p, host);
    });
  }

  /** Escuta na porta pedida; se ocupada, tenta as próximas. */
  async function listen(wantedPort = 3790, { tries = 20 } = {}) {
    for (let i = 0; ; i++) {
      const p = wantedPort === 0 ? 0 : wantedPort + i;
      try {
        port = await listenOn(p);
        return port;
      } catch (err) {
        if (err.code !== 'EADDRINUSE' || wantedPort === 0 || i >= tries - 1) throw err;
      }
    }
  }

  async function close() {
    runs.stopAll();
    const deadline = Date.now() + 5000;
    while (runs.runs.size && Date.now() < deadline) await new Promise((r) => setTimeout(r, 50));
    store.flush();
    await new Promise((resolve) => {
      server.close(() => resolve());
      if (server.closeAllConnections) server.closeAllConnections();
    });
  }

  return {
    server, store, runs, token, listen, close, reindexar, getIndice,
    get port() { return port; },
    get url() { return `http://127.0.0.1:${port}`; },
  };
}

module.exports = { createApp, cleanFolderPath, validarClaudeBin, CSP, AVISO_TREINAMENTO };
