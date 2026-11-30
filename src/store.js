'use strict';
// Origem: guifleischfresser/claude-code-wrap@430b050 (src/store.js), MIT. Adaptado para o WrapAdv.
// Persistência em JSON em ~/.wrapadv (ou WRAPADV_HOME): config.json, indice.json,
// conversas/<casoId>/<tarefaId>.json, sessoes/<casoId>/<tarefaId>/, logs/.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const { modoValido } = require('./permissoes/modos');

const TITULO_PADRAO = 'Nova conversa';
const ID_RE = /^[A-Za-z0-9_-]{1,128}$/;

function defaultDataDir(env = process.env) {
  return env.WRAPADV_HOME ? path.resolve(env.WRAPADV_HOME) : path.join(os.homedir(), '.wrapadv');
}

function sleepSync(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

/** Escrita atômica: grava num .tmp (0600; no Windows o modo é ignorado) e renomeia por cima. */
function writeJsonAtomic(file, data, { mode = 0o600 } = {}) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), { mode });
  for (let attempt = 0; ; attempt++) {
    try {
      fs.renameSync(tmp, file);
      return;
    } catch (err) {
      if (attempt >= 5 || !['EPERM', 'EBUSY', 'EACCES'].includes(err.code)) {
        try { fs.unlinkSync(tmp); } catch { /* ignora */ }
        throw err;
      }
      sleepSync(20 * (attempt + 1));
    }
  }
}

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (err) {
    if (err.code === 'ENOENT') return fallback;
    // Arquivo corrompido: guarda uma cópia e recomeça, sem derrubar o app.
    try { fs.copyFileSync(file, `${file}.corrupt-${Date.now()}`); } catch { /* ignora */ }
    return fallback;
  }
}

function idSeguro(id) {
  if (!ID_RE.test(String(id))) throw Object.assign(new Error('id inválido'), { status: 400 });
  return String(id);
}

class Store {
  constructor({ dataDir = defaultDataDir(), debounceMs = 150 } = {}) {
    this.dataDir = dataDir;
    fs.mkdirSync(dataDir, { recursive: true, mode: 0o700 });
    this.configFile = path.join(dataDir, 'config.json');
    this.indiceFile = path.join(dataDir, 'indice.json');
    this.debounceMs = debounceMs;
    const cfg = readJson(this.configFile, null);
    this.config = {
      versao: 1, raiz: null, modoPadrao: null, claudeBin: '', adotados: [], ignorados: [], avisoTreinamentoVisto: false, modoDemo: false, demoRaiz: null, acervoRaiz: null,
      ...(cfg && typeof cfg === 'object' ? cfg : {}),
    };
    this.tarefas = new Map(); // tarefaId -> { tarefa, entries }
    this.dirty = new Set();
    this.timer = null;
    this._carregarTarefas();
  }

  // ---------- caminhos ----------
  conversasDir(casoId) { return path.join(this.dataDir, 'conversas', idSeguro(casoId)); }
  conversaFile(casoId, tarefaId) { return path.join(this.conversasDir(casoId), `${idSeguro(tarefaId)}.json`); }
  sessaoDir(casoId, tarefaId) { return path.join(this.dataDir, 'sessoes', idSeguro(casoId), idSeguro(tarefaId)); }
  logsDir() { return path.join(this.dataDir, 'logs'); }

  // ---------- configuração ----------
  getConfig() { return { ...this.config }; }

  updateConfig(patch) {
    if (patch.modoPadrao !== undefined) {
      if (patch.modoPadrao !== null && !modoValido(patch.modoPadrao)) throw Object.assign(new Error('Modo de permissão inválido'), { status: 400 });
      this.config.modoPadrao = patch.modoPadrao;
    }
    for (const k of ['raiz', 'claudeBin', 'demoRaiz']) if (typeof patch[k] === 'string') this.config[k] = patch[k];
    // Acervo: caminho validado pelo servidor; '' ou null desliga.
    if (patch.acervoRaiz !== undefined) this.config.acervoRaiz = typeof patch.acervoRaiz === 'string' && patch.acervoRaiz ? patch.acervoRaiz : null;
    if (typeof patch.modoDemo === 'boolean') this.config.modoDemo = patch.modoDemo;
    for (const k of ['adotados', 'ignorados']) if (Array.isArray(patch[k])) this.config[k] = patch[k].filter((x) => typeof x === 'string');
    if (typeof patch.avisoTreinamentoVisto === 'boolean') this.config.avisoTreinamentoVisto = patch.avisoTreinamentoVisto;
    this._gravarConfig();
    return this.getConfig();
  }

  _gravarConfig() { writeJsonAtomic(this.configFile, this.config); }

  getIndice() { return readJson(this.indiceFile, null); }
  setIndice(indice) { writeJsonAtomic(this.indiceFile, indice); }

  // ---------- logs (só eventos e ids, sem conteúdo) ----------
  log(evento, dados = {}) {
    try {
      fs.mkdirSync(this.logsDir(), { recursive: true, mode: 0o700 });
      const dia = new Date().toISOString().slice(0, 10);
      const linha = JSON.stringify({ em: new Date().toISOString(), evento, ...dados });
      fs.appendFileSync(path.join(this.logsDir(), `wrapadv-${dia}.jsonl`), `${linha}\n`, { mode: 0o600 });
    } catch { /* log é best-effort */ }
  }

  // ---------- conversas ----------
  _carregarTarefas() {
    const base = path.join(this.dataDir, 'conversas');
    let casos = [];
    try { casos = fs.readdirSync(base); } catch { return; }
    for (const casoId of casos) {
      let arqs = [];
      try { arqs = fs.readdirSync(path.join(base, casoId)).filter((f) => f.endsWith('.json')); } catch { continue; }
      for (const f of arqs) {
        const data = readJson(path.join(base, casoId, f), null);
        if (data && data.tarefa && data.tarefa.id) this.tarefas.set(data.tarefa.id, { tarefa: data.tarefa, entries: Array.isArray(data.entries) ? data.entries : [] });
      }
    }
  }

  listTarefas(casoId) {
    return [...this.tarefas.values()].map((t) => t.tarefa).filter((t) => t.casoId === casoId).sort((a, b) => b.atualizadoEm - a.atualizadoEm);
  }

  getTarefa(id) {
    const t = this.tarefas.get(id);
    return t ? t.tarefa : null;
  }

  createTarefa(casoId, titulo) {
    idSeguro(casoId);
    const agora = Date.now();
    const tarefa = {
      id: crypto.randomUUID(), casoId, titulo: (titulo && String(titulo).trim().slice(0, 200)) || TITULO_PADRAO,
      sessionId: crypto.randomUUID(), sessaoIniciada: false, criadoEm: agora, atualizadoEm: agora,
    };
    this.tarefas.set(tarefa.id, { tarefa, entries: [] });
    this._touch(tarefa.id);
    return tarefa;
  }

  updateTarefa(id, patch) {
    const t = this.tarefas.get(id);
    if (!t) return null;
    if (typeof patch.titulo === 'string' && patch.titulo.trim()) t.tarefa.titulo = patch.titulo.trim().slice(0, 200);
    if (typeof patch.sessaoIniciada === 'boolean') t.tarefa.sessaoIniciada = patch.sessaoIniciada;
    t.tarefa.atualizadoEm = Date.now();
    this._touch(id);
    return t.tarefa;
  }

  deleteTarefa(id) {
    const t = this.tarefas.get(id);
    if (!t) return false;
    this.tarefas.delete(id);
    this.dirty.delete(id);
    try { fs.unlinkSync(this.conversaFile(t.tarefa.casoId, id)); } catch { /* ignora */ }
    return true;
  }

  getEntries(id) {
    const t = this.tarefas.get(id);
    return t ? t.entries : [];
  }

  appendEntry(id, entry) {
    const t = this.tarefas.get(id);
    if (!t) return null;
    const list = t.entries;
    const stored = { seq: list.length ? list[list.length - 1].seq + 1 : 1, ts: Date.now(), ...entry };
    list.push(stored);
    t.tarefa.atualizadoEm = stored.ts;
    this._touch(id);
    return stored;
  }

  patchEntry(id, predicate, patch) {
    const entry = this.getEntries(id).find(predicate);
    if (!entry) return null;
    Object.assign(entry, patch);
    this._touch(id);
    return entry;
  }

  // ---------- gravação agrupada ----------
  _touch(id) {
    this.dirty.add(id);
    if (this.debounceMs <= 0) return this.flush();
    if (!this.timer) {
      this.timer = setTimeout(() => { this.timer = null; this.flush(); }, this.debounceMs);
      this.timer.unref();
    }
    return undefined;
  }

  flush() {
    if (this.timer) { clearTimeout(this.timer); this.timer = null; }
    const ids = [...this.dirty];
    this.dirty.clear();
    for (const id of ids) {
      const t = this.tarefas.get(id);
      if (t) writeJsonAtomic(this.conversaFile(t.tarefa.casoId, id), { tarefa: t.tarefa, entries: t.entries });
    }
  }
}

module.exports = { Store, TITULO_PADRAO, ID_RE, idSeguro, defaultDataDir, writeJsonAtomic, readJson };
