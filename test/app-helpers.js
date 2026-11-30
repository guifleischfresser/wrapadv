'use strict';
// Sobe o app com o Claude falso, uma raiz fictícia e dois casos de clientes diferentes.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { createApp } = require('../src/server');
const { cnjValido } = require('./helpers');

const FIXTURES = path.join(__dirname, 'fixtures');
// Windows: exercita o caminho .cmd (shell: true). posix: script sh executado direto.
const FAKE_BIN = process.platform === 'win32' ? path.join(FIXTURES, 'fake-claude.cmd') : path.join(FIXTURES, 'fake-claude');

function request(app, method, url, { body, headers = {}, token = app.token, host } = {}) {
  return new Promise((resolve, reject) => {
    const data = body === undefined ? null : Buffer.from(JSON.stringify(body));
    const h = { ...headers };
    if (token) h['x-wrapadv-token'] = token;
    if (host) h.host = host;
    if (data) {
      h['content-type'] = 'application/json';
      h['content-length'] = data.length;
    }
    const req = http.request({ host: '127.0.0.1', port: app.port, method, path: url, headers: h }, (res) => {
      let text = '';
      res.setEncoding('utf8');
      res.on('data', (c) => { text += c; });
      res.on('end', () => {
        let json = null;
        try { json = JSON.parse(text); } catch { /* não-JSON */ }
        resolve({ status: res.statusCode, headers: res.headers, text, json });
      });
    });
    req.on('error', reject);
    req.end(data);
  });
}

function openStream(app, tarefaId) {
  const messages = [];
  const waiters = [];
  const req = http.get({ host: '127.0.0.1', port: app.port, path: `/api/conversas/${tarefaId}/stream?token=${app.token}` }, (res) => {
    let buf = '';
    res.setEncoding('utf8');
    res.on('data', (c) => {
      buf += c;
      let i;
      while ((i = buf.indexOf('\n\n')) !== -1) {
        const block = buf.slice(0, i);
        buf = buf.slice(i + 2);
        const line = block.split('\n').find((l) => l.startsWith('data: '));
        if (!line) continue;
        messages.push(JSON.parse(line.slice(6)));
        for (const w of [...waiters]) w();
      }
    });
  });
  req.on('error', () => {});
  const waitFor = (pred, ms = 20000) => new Promise((resolve, reject) => {
    const check = () => {
      const found = messages.find(pred);
      if (found) {
        const i = waiters.indexOf(check);
        if (i !== -1) waiters.splice(i, 1);
        clearTimeout(timer);
        resolve(found);
        return true;
      }
      return false;
    };
    const timer = setTimeout(() => {
      const i = waiters.indexOf(check);
      if (i !== -1) waiters.splice(i, 1);
      reject(new Error(`timeout esperando SSE; recebido: ${messages.map((m) => m.kind || m.type).join(',')}`));
    }, ms);
    waiters.push(check);
    check();
  });
  return { messages, waitFor, close: () => req.destroy() };
}

function readLog(file) {
  if (!fs.existsSync(file)) return [];
  return fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
}

function isAlive(pid) {
  try { process.kill(pid, 0); return true; } catch (err) { return err.code === 'EPERM'; }
}

/**
 * @param {object} t contexto do node:test
 * @param {{ env?: object, appOpts?: object, modoPadrao?: string }} [o] modoPadrao: grava no config
 *   antes de abrir a conversa (testes de cartão usam 'perguntar'; a fábrica é 'automatico').
 */
async function setup(t, { env = {}, appOpts = {}, modoPadrao } = {}) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'wrapadv ação '));
  const dataDir = path.join(base, 'dados');
  const raiz = path.join(base, 'Escritório');
  const logFile = path.join(base, 'fake.log');
  const estado = path.join(base, 'fake-estado');
  const appEnv = { ...process.env, WRAPADV_DEMO: '', CLAUDE_BIN: FAKE_BIN, FAKE_CLAUDE_LOG: logFile, FAKE_CLAUDE_STATE: estado, FAKE_CLAUDE_PROJECTS: path.join(base, 'projects'), ...env };
  const app = createApp({ dataDir, env: appEnv, storeDebounceMs: 0, sinalTimeoutMs: 1500, ...appOpts });
  await app.listen(0);
  t.after(async () => {
    await app.close();
    try { fs.rmSync(base, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); } catch { /* limpeza best-effort */ }
  });
  const ok = (r, msg) => { if (r.status !== 200) throw new Error(`${msg}: ${r.status} ${r.text}`); return r.json; };
  ok(await request(app, 'POST', '/api/raiz', { body: { acao: 'criar', caminho: raiz } }), 'raiz');
  if (modoPadrao) ok(await request(app, 'PUT', '/api/config', { body: { modoPadrao } }), 'modoPadrao');
  const fulano = ok(await request(app, 'POST', '/api/clientes', { body: { tipo: 'PF', nome: 'Fulano de Tal', documento: '123.456.789-09', areas: ['trabalhista'] } }), 'cliente');
  const beltrano = ok(await request(app, 'POST', '/api/clientes', { body: { tipo: 'PF', nome: 'Beltrano da Silva', areas: ['trabalhista'] } }), 'cliente 2');
  const casoA = ok(await request(app, 'POST', '/api/casos', { body: { clienteId: fulano.id, area: 'trabalhista', assunto: 'Horas extras', titulo: 'Horas extras Fulano x Acme', numeroCnj: cnjValido() } }), 'caso A');
  const casoB = ok(await request(app, 'POST', '/api/casos', { body: { clienteId: beltrano.id, area: 'trabalhista', assunto: 'Rescisão', titulo: 'Rescisão Beltrano x Beta Comércio', numeroCnj: cnjValido('0007654', '5', '12', '0002'), privacidade: { segredoDeJustica: true } } }), 'caso B');
  fs.mkdirSync(path.join(casoB.caminho, 'documentos'), { recursive: true });
  fs.writeFileSync(path.join(casoB.caminho, 'documentos', 'segredo.txt'), 'conteúdo fictício');
  fs.writeFileSync(path.join(casoB.caminho, 'honorarios', 'contrato.txt'), 'honorários fictícios');
  fs.writeFileSync(path.join(casoA.caminho, 'honorarios', 'contrato.txt'), 'honorários fictícios');
  const conversa = ok(await request(app, 'POST', `/api/casos/${casoA.id}/conversas`, { body: {} }), 'conversa');
  const stream = openStream(app, conversa.id);
  t.after(() => stream.close());
  const respondidos = new Set();

  /** Envia uma mensagem e espera o fim do turno. Responde cartões conforme `cartoes` (função ou objeto tipo→escolha). */
  async function turno(texto, { incluir, cartoes = {}, timeout = 20000 } = {}) {
    const antes = stream.messages.filter((m) => m.kind === 'run_end').length;
    const r = ok(await request(app, 'POST', `/api/conversas/${conversa.id}/mensagens`, { body: { texto, incluir } }), 'mensagem');
    const cartoesVistos = [];
    const inicio = Date.now();
    for (;;) {
      const pendentes = stream.messages.filter((m) => m.kind === 'permission' && m.status === 'pending' && !respondidos.has(m.permId));
      for (const p of pendentes) {
        respondidos.add(p.permId);
        cartoesVistos.push(p);
        const dec = typeof cartoes === 'function' ? cartoes(p) : (cartoes[p.cartao.tipo] || cartoes[p.toolName] || 'nao');
        const corpo = typeof dec === 'string' ? { escolha: dec } : dec;
        const rr = await request(app, 'POST', `/api/cartoes/${p.permId}`, { body: corpo });
        if (rr.status !== 200) throw new Error(`cartão ${p.cartao.tipo}: ${rr.status} ${rr.text}`);
      }
      if (stream.messages.filter((m) => m.kind === 'run_end').length > antes) break;
      if (Date.now() - inicio > timeout) throw new Error(`turno não terminou; recebido: ${stream.messages.map((m) => m.kind).join(',')}`);
      await new Promise((res) => setTimeout(res, 25));
    }
    return { start: r, cartoes: cartoesVistos, entries: app.store.getEntries(conversa.id) };
  }

  return { app, base, dataDir, raiz, logFile, estado, fulano, beltrano, casoA, casoB, conversa, stream, turno, ok, req: (m, u, o) => request(app, m, u, o) };
}

module.exports = { FAKE_BIN, request, openStream, readLog, isAlive, setup };
