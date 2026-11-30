'use strict';
// Origem: guifleischfresser/claude-code-wrap@430b050 (src/runner.js), MIT. Adaptado para o WrapAdv.
// Executa um processo do Claude por turno (--session-id no 1º, --resume depois), sempre com cwd
// na pasta do caso. Antes do spawn valida o settings da sessão; depois do init confere o modo e o
// servidor `wrapadv`; sem o sinal de carga (hook SessionStart) em até `sinalTimeoutMs`, mata o
// processo e encerra a conversa. Reaplica a política única nos pedidos de cartão.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { NdjsonParser } = require('./ndjson');
const { montarArgs, montarArgsTerminal, SESSION_ID_RE } = require('./claude-args');
const { resolveClaudeBin } = require('./which');
const { spawnClaude, killTree } = require('./proc');
const { TITULO_PADRAO, writeJsonAtomic } = require('./store');
const { verificarCli } = require('./cli-status');
const { MODOS, MODO_PADRAO_DE_FABRICA, resolverModo } = require('./permissoes/modos');
const { gerarSettingsValidado } = require('./permissoes/settings');
const { classificar } = require('./permissoes/politica');
const { montarCartao } = require('./permissoes/cartoes');
const { lerIncluidos, incluirCaso, removerCaso } = require('./escritorio/incluidos');
const { resolverMencoes, anexoDoPrompt } = require('./escritorio/mencoes');
const { montarContexto } = require('./escritorio/contexto');
const { CONTEXTO_DEMO } = require('./escritorio/demo-varredura');
const { modInstalado } = require('./integracoes/mod');

const MCP_SCRIPT = path.join(__dirname, '..', 'bin', 'permission-mcp.js');
const STDERR_TAIL = 4000;
const MAX_TOOL_RESULT = 30000;
const PERMISSION_POLL_MS = 25000;
const SINAL_TIMEOUT_MS = 10000;
const CLI_CACHE_MS = 60000;
const KEPT_SYSTEM_SUBTYPES = new Set(['init', 'compact_boundary']);
const MSG_SEM_SINAL = 'As regras de segurança não carregaram; a conversa foi encerrada.';

function safeEqual(a, b) {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

function truncate(s, max) {
  return s.length > max ? `${s.slice(0, max)}\n… [truncado: ${s.length - max} caracteres]` : s;
}

/** Limita o tamanho dos tool_result guardados no histórico (Read de arquivos grandes etc.). */
function compactEvent(ev) {
  if (ev.type !== 'user' || !ev.message || !Array.isArray(ev.message.content)) return ev;
  const content = ev.message.content.map((block) => {
    if (!block || block.type !== 'tool_result') return block;
    if (typeof block.content === 'string') return { ...block, content: truncate(block.content, MAX_TOOL_RESULT) };
    if (Array.isArray(block.content)) {
      return {
        ...block,
        content: block.content.map((c) => {
          if (c && c.type === 'text' && typeof c.text === 'string') return { ...c, text: truncate(c.text, MAX_TOOL_RESULT) };
          if (c && c.type === 'image') return { type: 'text', text: '[imagem omitida]' };
          return c;
        }),
      };
    }
    return block;
  });
  const { tool_use_result: _omit, ...rest } = ev;
  return { ...rest, message: { ...ev.message, content } };
}

function titleFrom(text) {
  const line = text.replace(/\s+/g, ' ').trim();
  return line.length > 60 ? `${line.slice(0, 57)}…` : line || TITULO_PADRAO;
}

function httpError(status, message) {
  return Object.assign(new Error(message), { status });
}

function decisaoPermitir(perm, answers) {
  const updatedInput = { ...(perm.input || {}) };
  if (answers && typeof answers === 'object') {
    const clean = {};
    for (const [k, v] of Object.entries(answers)) clean[String(k)] = String(v);
    updatedInput.answers = clean;
  }
  return { behavior: 'allow', updatedInput };
}

class RunManager {
  /**
   * @param {object} o
   * @param {import('./store').Store} o.store
   * @param {() => string} o.getBaseUrl URL do próprio servidor (para o MCP e os hooks)
   * @param {() => object} o.getIndice índice atual (casos, clientes, areas, raiz)
   * @param {(msg: string) => void} [o.log]
   * @param {number} [o.sinalTimeoutMs] prazo do sinal de carga (padrão 10 s; env WRAPADV_SINAL_TIMEOUT_MS)
   */
  constructor({ store, getBaseUrl, getIndice, getAcervo = () => null, log = () => {}, env = process.env, sinalTimeoutMs, plataforma = process.platform }) {
    this.store = store;
    this.getBaseUrl = getBaseUrl;
    this.getIndice = getIndice;
    // Pasta do acervo (somente leitura) já validada, ou null.
    this.getAcervo = getAcervo;
    this.log = log;
    this.env = env;
    this.plataforma = plataforma;
    const doEnv = Number(env.WRAPADV_SINAL_TIMEOUT_MS);
    this.sinalTimeoutMs = sinalTimeoutMs ?? (Number.isFinite(doEnv) && doEnv > 0 ? doEnv : SINAL_TIMEOUT_MS);
    this.runs = new Map(); // tarefaId -> run
    this.runsById = new Map();
    this.permissions = new Map();
    this.permByRequest = new Map();
    this.subscribers = new Map();
    this.globalSubs = new Set();
    this.conversaPermite = new Map(); // tarefaId -> Set<toolName> ("Permitir nesta conversa" de conectores)
    this.cliCache = null;
  }

  // ---------- assinaturas (SSE) ----------
  subscribe(tarefaId, fn) {
    if (!this.subscribers.has(tarefaId)) this.subscribers.set(tarefaId, new Set());
    this.subscribers.get(tarefaId).add(fn);
    return () => {
      const set = this.subscribers.get(tarefaId);
      if (set) {
        set.delete(fn);
        if (!set.size) this.subscribers.delete(tarefaId);
      }
    };
  }

  subscribeGlobal(fn) {
    this.globalSubs.add(fn);
    return () => this.globalSubs.delete(fn);
  }

  emit(tarefaId, payload) {
    const set = this.subscribers.get(tarefaId);
    if (set) for (const fn of set) fn(payload);
  }

  emitGlobal(payload) {
    for (const fn of this.globalSubs) fn(payload);
  }

  snapshot(tarefaId) {
    const run = this.runs.get(tarefaId);
    return {
      kind: 'snapshot',
      tarefa: this.store.getTarefa(tarefaId),
      entries: this.store.getEntries(tarefaId),
      running: Boolean(run),
      runId: run ? run.id : null,
      partial: run ? run.partial : '',
      incluidos: this.incluidos(tarefaId),
    };
  }

  isRunning(tarefaId) {
    return this.runs.has(tarefaId);
  }

  _append(tarefaId, entry) {
    const stored = this.store.appendEntry(tarefaId, entry);
    if (stored) this.emit(tarefaId, stored);
    return stored;
  }

  _status(tarefaId) {
    const running = this.isRunning(tarefaId);
    this.emit(tarefaId, { kind: 'status', running, runId: running ? this.runs.get(tarefaId).id : null });
    this.emitGlobal({ type: 'status', tarefaId, running });
  }

  // ---------- contexto ----------
  _tarefaECaso(tarefaId) {
    const tarefa = this.store.getTarefa(tarefaId);
    if (!tarefa) throw httpError(404, 'Conversa não encontrada');
    const indice = this.getIndice() || { casos: [], clientes: [], areas: [] };
    const caso = indice.casos.find((c) => c.id === tarefa.casoId);
    if (!caso) throw httpError(404, 'Caso não encontrado');
    return { tarefa, caso, indice };
  }

  _modoDoCaso(caso) {
    // No demo o modo é fixo: a preferência do modo advogado não vale aqui.
    if (caso.demo) return MODO_PADRAO_DE_FABRICA;
    const casoJson = { claude: { modo: caso.claudeModo || null } };
    return resolverModo({ caso: casoJson, config: this.store.getConfig() });
  }

  incluidosFile(tarefa) {
    return path.join(this.store.sessaoDir(tarefa.casoId, tarefa.id), 'incluidos.json');
  }

  incluidos(tarefaId) {
    const tarefa = this.store.getTarefa(tarefaId);
    return tarefa ? lerIncluidos(this.incluidosFile(tarefa)) : [];
  }

  /** Inclusão explícita (botão, @caso ou cartão). Só o servidor grava o incluidos.json. */
  incluir(tarefaId, casoId, origem) {
    const { tarefa, caso, indice } = this._tarefaECaso(tarefaId);
    const alvo = indice.casos.find((c) => c.id === casoId);
    if (!alvo) throw httpError(404, 'Caso não encontrado');
    if (alvo.id === caso.id) throw httpError(400, 'Este já é o caso aberto na conversa.');
    const r = incluirCaso(this.incluidosFile(tarefa), { casoId: alvo.id, caminho: alvo.caminho, titulo: alvo.titulo, origem });
    if (r.novo) {
      this.store.log('caso_incluido', { tarefaId, casoId: alvo.id, origem });
      this.emit(tarefaId, { kind: 'incluidos', incluidos: r.lista });
    }
    return r;
  }

  remover(tarefaId, casoId) {
    const { tarefa } = this._tarefaECaso(tarefaId);
    const lista = removerCaso(this.incluidosFile(tarefa), casoId);
    this.store.log('caso_removido', { tarefaId, casoId });
    this.emit(tarefaId, { kind: 'incluidos', incluidos: lista });
    return lista;
  }

  _ctxPolitica(tarefa, caso, indice) {
    const raiz = indice.raiz || path.dirname(caso.caminho);
    return {
      plataforma: this.plataforma, demo: Boolean(caso.demo),
      raiz, casoDir: caso.caminho, fichaDir: caso.fichaDir || null, estiloDir: path.join(raiz, 'ESTILO'),
      dataDir: this.store.dataDir, home: os.homedir(), casos: indice.casos, mod: !caso.demo && modInstalado(this.env || process.env),
      // Também no demo: a política nega escrita no acervo mesmo sem ele ter sido passado ao Claude.
      acervoDir: this.getAcervo(),
      incluidos: lerIncluidos(this.incluidosFile(tarefa)).map((c) => c.caminho),
      realpath: (p) => fs.realpathSync(p),
    };
  }

  _resolverBin() {
    return resolveClaudeBin({ configured: this.store.getConfig().claudeBin, env: this.env });
  }

  async _cli(bin) {
    const agora = Date.now();
    if (this.cliCache && this.cliCache.file === bin.file && agora - this.cliCache.em < CLI_CACHE_MS && this.cliCache.resultado.versaoOk && this.cliCache.resultado.loggedIn) return this.cliCache.resultado;
    const resultado = await verificarCli(bin, { env: this.env });
    this.cliCache = { file: bin.file, em: agora, resultado };
    return resultado;
  }

  /** Grava settings.json e mcp.json da sessão (regerados a cada turno). */
  _prepararSessao({ tarefa, caso, indice, modo, run, terminal = false }) {
    const dir = this.store.sessaoDir(tarefa.casoId, tarefa.id);
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    const raiz = indice.raiz || path.dirname(caso.caminho);
    const demo = Boolean(caso.demo);
    // No demo as pastas não têm ESTILO/ nem ficha: nada além do caminho do caso é consultado.
    const estiloDir = demo ? null : path.join(raiz, 'ESTILO');
    // Acervo somente leitura: nunca vai ao Claude no demo.
    const acervoDir = demo ? null : this.getAcervo();
    const incluidosPath = this.incluidosFile(tarefa);
    if (!fs.existsSync(incluidosPath)) writeJsonAtomic(incluidosPath, { casos: [] });
    const settings = gerarSettingsValidado({
      modo, raiz, casoDir: caso.caminho, fichaDir: caso.fichaDir || null, estiloDir: estiloDir && fs.existsSync(estiloDir) ? estiloDir : null,
      casosAdotadosFora: indice.casos.filter((c) => c.foraDaRaiz).map((c) => c.caminho),
      indicePath: this.store.indiceFile, incluidosPath, dataDir: this.store.dataDir,
      url: this.getBaseUrl(), token: run ? run.token : '', runId: run ? run.id : '', plataforma: this.plataforma,
      comSinal: !terminal, realpath: (p) => fs.realpathSync(p), demo, mod: !demo && modInstalado(this.env || process.env),
      acervoDir,
    });
    const settingsPath = path.join(dir, terminal ? 'settings-terminal.json' : 'settings.json');
    writeJsonAtomic(settingsPath, settings);
    let mcpConfigPath = null;
    if (!terminal) {
      mcpConfigPath = path.join(dir, 'mcp.json');
      writeJsonAtomic(mcpConfigPath, {
        mcpServers: {
          wrapadv: {
            type: 'stdio', command: process.execPath, args: [MCP_SCRIPT],
            env: { WRAPADV_URL: this.getBaseUrl(), WRAPADV_TOKEN: run.token, WRAPADV_RUN_ID: run.id },
          },
        },
      });
    }
    const addDirs = [caso.fichaDir, estiloDir, acervoDir].filter((d) => d && fs.existsSync(d));
    // Contexto em camadas: o CLI não carrega os CLAUDE.md das pastas-mãe com --setting-sources user.
    const contexto = demo ? CONTEXTO_DEMO : montarContexto({ raiz, casoDir: caso.caminho, acervoDir });
    let contextoPath = null;
    if (contexto) {
      contextoPath = path.join(dir, 'contexto.md');
      fs.writeFileSync(contextoPath, contexto, { mode: 0o600 });
    }
    return { dir, settingsPath, mcpConfigPath, addDirs, contextoPath };
  }

  /** Dados para "Abrir no terminal": mesmo settings (sem o hook de sinal, que não tem quem escute), setting-sources e modo. */
  prepararTerminal(tarefaId) {
    const { tarefa, caso, indice } = this._tarefaECaso(tarefaId);
    // No terminal não há cartões nem sinal de carga: o demo só abre o Claude pelo chat do app.
    if (caso.demo) throw httpError(409, 'No modo demo o Claude só abre pelo chat do WrapAdv.');
    const bin = this._resolverBin();
    if (!bin) throw httpError(400, 'Claude Code CLI não encontrado.');
    const modo = this._modoDoCaso(caso);
    const s = this._prepararSessao({ tarefa, caso, indice, modo, run: null, terminal: true });
    const args = montarArgsTerminal({ modo, sessionId: tarefa.sessionId, settingsPath: s.settingsPath, addDirs: s.addDirs, retomar: tarefa.sessaoIniciada, contextoPath: s.contextoPath });
    return { bin: bin.file, args, cwd: caso.caminho };
  }

  // ---------- execução ----------
  async start(tarefaId, texto, { incluir = [] } = {}) {
    const { tarefa, caso, indice } = this._tarefaECaso(tarefaId);
    if (this.runs.has(tarefaId)) throw httpError(409, 'Esta conversa já está em execução');

    // Inclusão por @caso (chips estruturados): grava incluidos.json ANTES do turno.
    const mencionados = resolverMencoes(indice, incluir).filter((c) => c.id !== caso.id);
    for (const c of mencionados) this.incluir(tarefaId, c.id, 'mencao');

    this._append(tarefaId, { kind: 'user', text: texto, mencoes: mencionados.map((c) => ({ casoId: c.id, titulo: c.titulo })) });
    if (tarefa.titulo === TITULO_PADRAO) {
      this.store.updateTarefa(tarefaId, { titulo: titleFrom(texto) });
      this.emitGlobal({ type: 'state' });
    }
    const fail = (message, detail) => {
      this._append(tarefaId, { kind: 'error', message, detail: detail || null });
      return { started: false };
    };

    let stat = null;
    try { stat = fs.statSync(caso.caminho); } catch { /* inexistente */ }
    if (!stat || !stat.isDirectory()) return fail(`A pasta do caso não existe mais: ${caso.caminho}`);

    const bin = this._resolverBin();
    if (!bin) {
      return fail('Claude Code CLI não encontrado.',
        'Instale com "npm install -g @anthropic-ai/claude-code" e faça login, ou informe o caminho do binário em Configurações (ou na variável CLAUDE_BIN).');
    }

    const modo = this._modoDoCaso(caso);
    const run = {
      id: crypto.randomUUID(), tarefaId, token: crypto.randomBytes(32).toString('hex'), modo,
      child: null, partial: '', stderrTail: '', stopped: false, finished: false, spawnError: null,
      sinal: false, sinalTimer: null, abortMsg: null, viuInit: false, caso, tarefa,
    };
    this.runs.set(tarefaId, run);
    this.runsById.set(run.id, run);
    this._status(tarefaId);

    // Versão mínima e login (cache de 60 s).
    const cli = await this._cli(bin);
    if (run.stopped) { this._finish(run, null, null); return { started: false }; }
    if (!cli.versaoOk || !cli.loggedIn) {
      run.abortMsg = cli.erro || 'Claude Code indisponível.';
      this._append(tarefaId, { kind: 'error', message: run.abortMsg, detail: null });
      this._finish(run, null, null);
      return { started: false };
    }

    let sessao;
    try {
      sessao = this._prepararSessao({ tarefa, caso, indice, modo, run });
    } catch (err) {
      run.abortMsg = 'Não foi possível preparar as regras de segurança da conversa.';
      this._append(tarefaId, { kind: 'error', message: run.abortMsg, detail: err.message });
      this._finish(run, null, null);
      return { started: false };
    }

    const anexo = anexoDoPrompt(mencionados);
    const prompt = anexo ? `${texto}\n\n${anexo}` : texto;
    const sessionId = SESSION_ID_RE.test(tarefa.sessionId) ? tarefa.sessionId : crypto.randomUUID();
    let args;
    try {
      args = montarArgs({
        modo, sessionId, primeiroTurno: !tarefa.sessaoIniciada, settingsPath: sessao.settingsPath,
        mcpConfigPath: sessao.mcpConfigPath, addDirs: sessao.addDirs, contextoPath: sessao.contextoPath, modelo: this.env.WRAPADV_MODELO || undefined,
      });
    } catch (err) {
      run.abortMsg = 'Configuração da conversa inválida.';
      this._append(tarefaId, { kind: 'error', message: run.abortMsg, detail: err.message });
      this._finish(run, null, null);
      return { started: false };
    }
    const env = { ...this.env, DISABLE_TELEMETRY: '1', DISABLE_ERROR_REPORTING: '1' };
    if (caso.demo) env.CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC = '1';
    if (!env.MCP_TOOL_TIMEOUT) env.MCP_TOOL_TIMEOUT = String(24 * 60 * 60 * 1000);

    this._append(tarefaId, { kind: 'run_start', runId: run.id, resume: tarefa.sessaoIniciada, mode: modo, modeLabel: MODOS[modo].rotulo });
    this.store.log('turno_iniciado', { tarefaId, casoId: caso.id, modo });

    let child;
    try {
      child = spawnClaude(bin, args, { cwd: caso.caminho, env });
    } catch (err) {
      run.spawnError = err;
      this._finish(run, null, null);
      return { started: false };
    }
    run.child = child;

    const parser = new NdjsonParser({
      onObject: (ev) => this._onEvent(run, ev),
      onInvalid: (line) => this.log(`debug: linha não-JSON ignorada (${line.length} chars)`),
    });
    run.parser = parser;
    child.stdout.on('data', (c) => parser.push(c));
    child.stderr.on('data', (c) => { run.stderrTail = (run.stderrTail + c.toString('utf8')).slice(-STDERR_TAIL); });
    child.stdin.on('error', () => { /* processo pode fechar stdin cedo */ });
    child.on('error', (err) => {
      run.spawnError = err;
      if (!child.pid) this._finish(run, null, null);
    });
    child.on('close', (code, signal) => this._finish(run, code, signal));
    child.stdin.end(prompt, 'utf8');
    return { started: true, runId: run.id };
  }

  _abortar(run, mensagem) {
    if (run.abortMsg || run.finished) return;
    run.abortMsg = mensagem;
    clearTimeout(run.sinalTimer);
    this._append(run.tarefaId, { kind: 'error', message: mensagem, detail: null });
    this.store.log('conversa_encerrada', { tarefaId: run.tarefaId, motivo: mensagem });
    for (const perm of this.permissions.values()) {
      if (perm.runId === run.id && perm.status === 'pending') this._resolvePermission(perm, { behavior: 'deny', message: 'Conversa encerrada pelo WrapAdv' }, 'cancelled');
    }
    if (run.child) killTree(run.child);
  }

  _conferirInit(run, ev) {
    const def = MODOS[run.modo];
    if (ev.permissionMode !== def.initEsperado) {
      return this._abortar(run, `O modo de permissão do Claude (${ev.permissionMode}) não é o esperado (${def.initEsperado}); a conversa foi encerrada.`);
    }
    const servidor = Array.isArray(ev.mcp_servers) ? ev.mcp_servers.find((s) => s && s.name === 'wrapadv') : null;
    if (!servidor || servidor.status !== 'connected') {
      return this._abortar(run, 'O servidor de aprovação do WrapAdv não conectou; a conversa foi encerrada.');
    }
    if (!run.sinal) {
      run.sinalTimer = setTimeout(() => {
        if (!run.sinal) this._abortar(run, MSG_SEM_SINAL);
      }, this.sinalTimeoutMs);
      run.sinalTimer.unref();
    }
    return undefined;
  }

  /** Sinal de carga (hook SessionStart → POST /api/interno/sessao-carregada). */
  sessaoCarregada(body, token) {
    const run = body && typeof body.runId === 'string' ? this.runsById.get(body.runId) : null;
    if (!run || !safeEqual(token || '', run.token)) throw httpError(403, 'não autorizado');
    run.sinal = true;
    clearTimeout(run.sinalTimer);
    this.store.log('sinal_de_carga', { tarefaId: run.tarefaId });
    return { ok: true };
  }

  _onEvent(run, ev) {
    if (run.finished || run.abortMsg) return;
    const tarefaId = run.tarefaId;
    if (ev.type === 'system' && ev.subtype === 'init') {
      run.viuInit = true;
      this.store.updateTarefa(tarefaId, { sessaoIniciada: true });
      run.tarefa.sessaoIniciada = true;
    }
    if (ev.type === 'stream_event') {
      const e = ev.event || {};
      if (e.type === 'content_block_delta' && e.delta && e.delta.type === 'text_delta' && typeof e.delta.text === 'string') {
        run.partial += e.delta.text;
        this.emit(tarefaId, { kind: 'partial', runId: run.id, text: e.delta.text });
      } else if (e.type === 'message_start') {
        if (run.partial) this.emit(tarefaId, { kind: 'partial_reset', runId: run.id });
        run.partial = '';
      }
      return;
    }
    if (ev.type === 'system' && !KEPT_SYSTEM_SUBTYPES.has(ev.subtype)) return;
    if (ev.type === 'assistant') run.partial = '';
    this._append(tarefaId, { kind: 'event', runId: run.id, ev: compactEvent(ev) });
    if (ev.type === 'system' && ev.subtype === 'init') this._conferirInit(run, ev);
  }

  _finish(run, code, signal) {
    if (run.finished) return;
    if (run.parser) run.parser.end();
    run.finished = true;
    clearTimeout(run.sinalTimer);
    const tarefaId = run.tarefaId;
    for (const perm of this.permissions.values()) {
      if (perm.runId === run.id && perm.status === 'pending') {
        this._resolvePermission(perm, { behavior: 'deny', message: 'Execução interrompida' }, 'cancelled');
      }
    }
    if (this.store.getTarefa(tarefaId)) {
      if (run.abortMsg) {
        // a mensagem já foi registrada em _abortar/fail
      } else if (run.spawnError) {
        const notFound = run.spawnError.code === 'ENOENT';
        this._append(tarefaId, {
          kind: 'error',
          message: notFound ? 'Claude Code CLI não encontrado.' : 'Não foi possível iniciar o Claude Code.',
          detail: run.spawnError.message,
        });
      } else if (run.stopped) {
        this._append(tarefaId, { kind: 'notice', text: 'Execução interrompida.' });
      } else if (code !== 0) {
        const emUso = /already in use/i.test(run.stderrTail);
        if (emUso) this.store.updateTarefa(tarefaId, { sessaoIniciada: true });
        this._append(tarefaId, {
          kind: 'error',
          message: emUso ? 'A sessão desta conversa já existe; envie a mensagem de novo para retomá-la.' : `O Claude Code terminou com código ${code === null ? signal : code}.`,
          detail: run.stderrTail.trim() || null,
        });
      }
      this._append(tarefaId, { kind: 'run_end', runId: run.id, code, signal, stopped: run.stopped, encerrada: Boolean(run.abortMsg) });
    }
    this.runs.delete(tarefaId);
    this.runsById.delete(run.id);
    for (const [id, perm] of this.permissions) {
      if (perm.runId === run.id) {
        this.permissions.delete(id);
        this.permByRequest.delete(perm.requestId);
      }
    }
    this.store.flush();
    this._status(tarefaId);
  }

  stop(tarefaId) {
    const run = this.runs.get(tarefaId);
    if (!run) return false;
    run.stopped = true;
    for (const perm of this.permissions.values()) {
      if (perm.runId === run.id && perm.status === 'pending') {
        this._resolvePermission(perm, { behavior: 'deny', message: 'Execução interrompida pelo usuário' }, 'cancelled');
      }
    }
    if (run.child) killTree(run.child);
    return true;
  }

  stopAll() {
    for (const tarefaId of [...this.runs.keys()]) this.stop(tarefaId);
  }

  // ---------- permissões (cartões) ----------
  /**
   * Chamado pelo permission-mcp (long-poll). Reaplica a política única (segunda barreira) antes
   * de qualquer cartão. Resolve com { decision } ou { status: 'pending' }.
   */
  handlePermissionRequest(body, token, { pollMs = PERMISSION_POLL_MS } = {}) {
    const run = body && typeof body.runId === 'string' ? this.runsById.get(body.runId) : null;
    if (!run || !safeEqual(token || '', run.token)) {
      return Promise.reject(httpError(403, 'não autorizado'));
    }
    if (run.finished || run.stopped || run.abortMsg) {
      return Promise.resolve({ decision: { behavior: 'deny', message: 'Conversa encerrada' } });
    }
    const requestId = typeof body.requestId === 'string' ? body.requestId.slice(0, 100) : crypto.randomUUID();
    let perm = this.permByRequest.get(requestId);
    if (perm && perm.runId !== run.id) return Promise.reject(httpError(403, 'não autorizado'));
    if (!perm) perm = this._criarPedido(run, body, requestId);
    if (perm.decision) return Promise.resolve({ decision: perm.decision });
    return new Promise((resolve) => {
      const waiter = (decision) => {
        clearTimeout(timer);
        perm.waiters.delete(waiter);
        resolve({ decision });
      };
      const timer = setTimeout(() => {
        perm.waiters.delete(waiter);
        resolve({ status: 'pending' });
      }, pollMs);
      perm.waiters.add(waiter);
    });
  }

  _criarPedido(run, body, requestId) {
    const { tarefa, caso, indice } = this._tarefaECaso(run.tarefaId);
    const toolName = String(body.tool_name || 'desconhecida');
    const input = body.input && typeof body.input === 'object' ? body.input : {};
    const ctx = this._ctxPolitica(tarefa, caso, indice);
    const cls = classificar(ctx, toolName, input, { cwd: caso.caminho });
    const perm = {
      id: crypto.randomUUID(), requestId, runId: run.id, tarefaId: run.tarefaId, toolName, input,
      toolUseId: body.tool_use_id || null, status: 'pending', decision: null, waiters: new Set(), cls, cartao: null,
    };
    this.permissions.set(perm.id, perm);
    this.permByRequest.set(requestId, perm);

    if (cls.acao === 'negar') {
      perm.decision = { behavior: 'deny', message: `Bloqueado pelo WrapAdv: ${cls.motivo}` };
      perm.status = 'blocked';
      this._append(run.tarefaId, { kind: 'bloqueio', toolName, tipo: cls.tipo, motivo: cls.motivo, input });
      this.store.log('pedido_bloqueado', { tarefaId: run.tarefaId, toolName, tipo: cls.tipo });
      return perm;
    }
    const permitidas = this.conversaPermite.get(run.tarefaId);
    if (cls.acao === 'permitir' || (cls.tipo === 'conector' && permitidas && permitidas.has(toolName) && !cls.saida)) {
      perm.decision = decisaoPermitir(perm);
      perm.status = 'allowed';
      this.store.log('pedido_permitido_automatico', { tarefaId: run.tarefaId, toolName, tipo: cls.tipo });
      return perm;
    }
    perm.cartao = montarCartao({ toolName, input, cls, indice, casoAtual: caso, plataforma: this.plataforma, ultimaFrase: this._ultimaFrase(run.tarefaId) });
    this._append(run.tarefaId, {
      kind: 'permission', runId: run.id, permId: perm.id, toolName, input, toolUseId: perm.toolUseId, status: 'pending', cartao: perm.cartao,
    });
    this.emitGlobal({ type: 'permission', tarefaId: run.tarefaId });
    return perm;
  }

  _ultimaFrase(tarefaId) {
    const entries = this.store.getEntries(tarefaId);
    for (let i = entries.length - 1; i >= 0; i--) {
      const ev = entries[i].ev;
      if (entries[i].kind === 'event' && ev && ev.type === 'assistant' && ev.message && Array.isArray(ev.message.content)) {
        const t = ev.message.content.filter((b) => b.type === 'text').map((b) => b.text).join(' ').trim();
        if (t) return t;
      }
    }
    return null;
  }

  /** Decisão vinda da UI: escolha = 'uma-vez' | 'conversa' | 'nao'. */
  decide(permId, { escolha, answers, message } = {}) {
    const perm = this.permissions.get(permId);
    if (!perm || !perm.cartao) throw httpError(404, 'Pedido de permissão não encontrado ou já encerrado');
    if (perm.status !== 'pending') throw httpError(409, 'Pedido já respondido');
    if (!['uma-vez', 'conversa', 'nao'].includes(escolha)) throw httpError(400, 'Escolha inválida');
    if (escolha !== 'nao' && !perm.cartao.botoes.some((b) => b.id === escolha)) throw httpError(400, 'Esta opção não está disponível neste cartão');
    if (escolha === 'nao') {
      const msg = typeof message === 'string' && message.trim() ? message.trim() : 'O advogado negou';
      this.store.log('cartao_negado', { tarefaId: perm.tarefaId, tipo: perm.cartao.tipo });
      this._resolvePermission(perm, { behavior: 'deny', message: msg }, 'denied');
      return { status: perm.status };
    }
    if (escolha === 'conversa') {
      if (perm.cartao.tipo === 'outro-caso' && perm.cartao.caso) this.incluir(perm.tarefaId, perm.cartao.caso.id, 'cartao');
      else if (perm.cartao.tipo === 'conector') {
        if (!this.conversaPermite.has(perm.tarefaId)) this.conversaPermite.set(perm.tarefaId, new Set());
        this.conversaPermite.get(perm.tarefaId).add(perm.toolName);
      } else throw httpError(400, 'Esta opção não está disponível neste cartão');
    }
    this.store.log('cartao_permitido', { tarefaId: perm.tarefaId, tipo: perm.cartao.tipo, escolha });
    this._resolvePermission(perm, decisaoPermitir(perm, answers), 'allowed', { answers });
    return { status: perm.status };
  }

  _resolvePermission(perm, decision, status, choice) {
    perm.decision = decision;
    perm.status = status;
    const response = {};
    if (choice && choice.answers) response.answers = decision.updatedInput && decision.updatedInput.answers;
    if (decision.behavior === 'deny') response.message = decision.message;
    this.store.patchEntry(perm.tarefaId, (e) => e.kind === 'permission' && e.permId === perm.id, { status, response });
    this.emit(perm.tarefaId, { kind: 'permission_update', permId: perm.id, status, response });
    for (const w of [...perm.waiters]) w(decision);
  }
}

module.exports = { RunManager, compactEvent, titleFrom, MCP_SCRIPT, MSG_SEM_SINAL, SINAL_TIMEOUT_MS };
