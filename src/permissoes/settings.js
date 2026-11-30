'use strict';
// Gera e VALIDA o settings.json da sessão (plano §5.2, §5.4). O CLI ignora em
// silêncio um settings inválido (achado da Fase 0), então nada é gravado ou usado
// sem passar por validarSettings(). Todos os caminhos de regra vêm de politica.js.
const path = require('node:path');
const { MODOS, definicaoDoModo } = require('./modos');
const { DIRS_IMUTAVEIS, ESCRITA_PERMITIDA_DIRS, ESCRITA_PERMITIDA_ARQUIVOS, FERRAMENTAS_ESCRITA, normalizar } = require('./politica');

const BIN_DIR = path.join(__dirname, '..', '..', 'bin');
const HOOK_GUARDA_CASO = path.join(BIN_DIR, 'hooks', 'guarda-caso.js');
const HOOK_GUARDA_MCP = path.join(BIN_DIR, 'hooks', 'guarda-mcp.js');
const HOOK_SINAL = path.join(BIN_DIR, 'hooks', 'sinal-carga.js');
const MATCHER_CAMINHOS = 'Read|Glob|Grep|Edit|Write|MultiEdit|NotebookEdit|LS';
const MATCHER_MCP = 'mcp__.*';
const MATCHER_DEMO = 'Bash|PowerShell|WebFetch|WebSearch';
const CHAVES_TOPO = ['cleanupPeriodDays', 'permissions', 'hooks', 'env'];
const RE_REGRA = /^[A-Za-z_*][A-Za-z0-9_*:.-]*(\([^\n]+\))?$/;
const FERRAMENTAS_EDICAO = ['Edit', 'Write'];
// Sem caminho na regra: vale em qualquer sistema, sem depender da forma //c/... do Windows.
const NEGADAS_NO_DEMO = ['Edit', 'Write', 'MultiEdit', 'NotebookEdit', 'Bash', 'PowerShell', 'WebFetch', 'WebSearch'];
const MATCHER_COMANDOS = 'Bash|PowerShell';

/** Deny de uma ferramenta de escrita no acervo inteiro: a própria pasta e tudo abaixo dela. */
function regrasDeEscritaNoAcervo(ferr, A, plataforma) {
  const c = caminhoDeRegra(A, plataforma);
  return [`${ferr}(${c})`, `${ferr}(${c}/**)`];
}

/**
 * Regra de caminho absoluto para o CLI: "//" + caminho (verificado no Linux: `///tmp/x/**`).
 * POSIX: "//" + "/tmp/x" → "///tmp/x".
 * Windows: gera "//c/Users/..." (letra minúscula, barras normais). INCERTEZA: esta forma
 * não foi verificada no Windows (plano §17); por isso a segunda barreira (hook +
 * servidor dos cartões) compara com path.win32 e o sinal de carga pega regras que não casem.
 */
function caminhoDeRegra(abs, plataforma) {
  if (plataforma === 'win32') {
    const p = path.win32.normalize(String(abs)).replace(/^\\\\\?\\/, '');
    const m = /^([a-zA-Z]):[\\/]*(.*)$/.exec(p);
    if (m) return `//${m[1].toLowerCase()}/${m[2].replace(/\\/g, '/')}`.replace(/\/$/, '');
    return `//${p.replace(/\\/g, '/').replace(/^\/+/, '')}`;
  }
  return `//${path.posix.normalize(abs)}`.replace(/\/$/, '');
}

function aspas(s) {
  return `"${String(s).replace(/"/g, '\\"')}"`;
}

/**
 * Comando de hook: node entre aspas, barras normais no Windows (cmd e Git Bash entendem).
 * INCERTEZA (plano §17): não foi verificado no Windows qual shell o CLI usa para os hooks nem se
 * PowerShell aceitaria a linha iniciada por aspas; o sinal de carga (SessionStart) pega o caso de o hook não rodar.
 */
function comandoDeHook(script, { plataforma = process.platform, node = process.execPath } = {}) {
  const f = (p) => (plataforma === 'win32' ? String(p).replace(/\\/g, '/') : String(p));
  return `${aspas(f(node))} ${aspas(f(script))}`;
}

function gerarSettings({
  modo, raiz, casoDir, fichaDir, estiloDir, casosAdotadosFora = [], indicePath, incluidosPath, dataDir,
  url, token, runId, plataforma = process.platform, node = process.execPath, comSinal = true,
  scripts = {}, realpath, demo = false, mod = false, acervoDir = null,
}) {
  const def = definicaoDoModo(modo);
  const rule = (ferr, abs, sufixo = '/**') => `${ferr}(${caminhoDeRegra(abs, plataforma)}${sufixo})`;
  const regra = (ferr, abs) => `${ferr}(${caminhoDeRegra(abs, plataforma)})`;
  const N = { plataforma, realpath };
  const R = normalizar(N, raiz, '/');
  const C = normalizar(N, casoDir, '/');
  const F = fichaDir ? normalizar(N, fichaDir, '/') : null;
  const E = estiloDir ? normalizar(N, estiloDir, '/') : null;
  const A = acervoDir ? normalizar(N, acervoDir, '/') : null;

  const allow = [rule('Read', C), 'Glob', 'Grep'];
  if (F) allow.push(rule('Read', F));
  if (E) allow.push(rule('Read', E));
  // Assistente jurídico: lê a própria memória e a biblioteca (WIKI) sem cartão.
  if (mod && !demo) allow.push(rule('Read', `${R}/MEMORIA`), rule('Read', `${R}/WIKI`));
  // Acervo: consulta sem cartão (fora do demo); escrita negada mais abaixo em qualquer caso.
  if (A && !demo) allow.push(rule('Read', A));

  const ask = ['mcp__*'];
  // Honorários de qualquer caso (inclusive o próprio e os incluídos): sempre cartão.
  ask.push(`Read(${caminhoDeRegra(R, plataforma)}/*/*/*/honorarios/**)`);
  ask.push(rule('Read', C, '/honorarios/**'));
  if (def.askEmPecas) {
    for (const d of ESCRITA_PERMITIDA_DIRS) for (const f of FERRAMENTAS_EDICAO) ask.push(rule(f, C, `/${d}/**`));
    for (const a of ESCRITA_PERMITIDA_ARQUIVOS) for (const f of FERRAMENTAS_EDICAO) ask.push(regra(f, `${C}/${a}`));
  }

  const deny = [];
  const negarEdicao = (padrao) => { for (const f of FERRAMENTAS_EDICAO) deny.push(`${f}(${padrao})`); };
  const rootP = caminhoDeRegra(R, plataforma);
  for (const d of DIRS_IMUTAVEIS) negarEdicao(`${rootP}/*/*/*/${d}/**`);
  negarEdicao(`${rootP}/*/*/*/caso.json`);
  negarEdicao(`${rootP}/*/*/cliente.json`);
  negarEdicao(`${rootP}/_cadastro/**`);
  negarEdicao(`${rootP}/ESTILO/amostras/**`);
  negarEdicao(`${rootP}/**/CLAUDE.md`);
  negarEdicao(`${rootP}/**/.claude/**`);
  // Casos adotados fora da raiz e o caso aberto (caminhos absolutos).
  const extras = new Set([C, ...casosAdotadosFora.map((c) => normalizar(N, c, '/'))]);
  for (const c of extras) {
    for (const d of DIRS_IMUTAVEIS) negarEdicao(`${caminhoDeRegra(c, plataforma)}/${d}/**`);
    negarEdicao(`${caminhoDeRegra(c, plataforma)}/caso.json`);
    negarEdicao(`${caminhoDeRegra(c, plataforma)}/CLAUDE.md`);
    negarEdicao(`${caminhoDeRegra(c, plataforma)}/.claude/**`);
  }
  if (F) {
    negarEdicao(`${caminhoDeRegra(F, plataforma)}/**`);
  }
  if (E) negarEdicao(`${caminhoDeRegra(E, plataforma)}/amostras/**`);
  if (A) for (const f of FERRAMENTAS_ESCRITA) deny.push(...regrasDeEscritaNoAcervo(f, A, plataforma));
  // Segredos e a pasta de dados do app: nem leitura nem escrita.
  for (const f of ['Read', ...FERRAMENTAS_EDICAO]) {
    deny.push(`${f}(**/*.pfx)`, `${f}(**/*.p12)`, `${f}(**/.env)`, `${f}(**/.env.*)`);
  }
  if (dataDir) {
    const D = normalizar(N, dataDir, '/');
    for (const f of ['Read', ...FERRAMENTAS_EDICAO]) deny.push(rule(f, D));
  }
  deny.push('Read(~/.ssh/**)', 'Edit(~/.ssh/**)', 'Write(~/.ssh/**)');
  if (demo) deny.push(...NEGADAS_NO_DEMO);

  const cmd = (script) => comandoDeHook(script, { plataforma, node });
  const hooks = {
    PreToolUse: [
      { matcher: MATCHER_CAMINHOS, hooks: [{ type: 'command', command: cmd(scripts.guardaCaso || HOOK_GUARDA_CASO) }] },
      { matcher: MATCHER_MCP, hooks: [{ type: 'command', command: cmd(scripts.guardaMcp || HOOK_GUARDA_MCP) }] },
    ],
  };
  // No demo o mesmo guarda (que nega) também cobre comandos e rede, além do deny das regras.
  if (demo) hooks.PreToolUse.push({ matcher: MATCHER_DEMO, hooks: [{ type: 'command', command: cmd(scripts.guardaCaso || HOOK_GUARDA_CASO) }] });
  // Com acervo, comandos passam pelo guarda: os que citam o acervo são negados (inclusive no modo automático).
  else if (A) hooks.PreToolUse.push({ matcher: MATCHER_COMANDOS, hooks: [{ type: 'command', command: cmd(scripts.guardaCaso || HOOK_GUARDA_CASO) }] });
  if (comSinal) hooks.SessionStart =[{ hooks: [{ type: 'command', command: cmd(scripts.sinal || HOOK_SINAL) }] }];

  const env = {
    WRAPADV_RAIZ: R,
    WRAPADV_CASO: C,
    WRAPADV_INDICE: indicePath,
    WRAPADV_INCLUIDOS: incluidosPath,
    WRAPADV_HOME: dataDir ? normalizar(N, dataDir, '/') : '',
    WRAPADV_URL: url || '',
    WRAPADV_TOKEN: token || '',
    WRAPADV_RUN_ID: runId || '',
  };
  if (F) env.WRAPADV_FICHA = F;
  if (E) env.WRAPADV_ESTILO = E;
  if (demo) env.WRAPADV_DEMO = '1';
  else if (A) env.WRAPADV_ACERVO = A;
  // Assistente jurídico (mod): o escritório e o layout vêm só por esta sessão; o config.json dele não muda.
  if (mod && !demo) Object.assign(env, { WRAPADV_MOD: '1', ADVOGADO_ESCRITORIO: R, ADVOGADO_LAYOUT: 'wrapadv' });

  return { cleanupPeriodDays: 30, permissions: { allow, ask, deny }, hooks, env };
}

// ---------- validação ----------
function ehTexto(x) {
  return typeof x === 'string' && x.length > 0;
}

function validarLista(nome, lista, erros) {
  if (!Array.isArray(lista)) {
    erros.push(`permissions.${nome} deve ser uma lista`);
    return;
  }
  lista.forEach((r, i) => {
    if (!ehTexto(r) || !RE_REGRA.test(r)) erros.push(`permissions.${nome}[${i}] não é uma regra válida: ${JSON.stringify(r)}`);
  });
}

function validarHooks(hooks, erros) {
  if (!hooks || typeof hooks !== 'object' || Array.isArray(hooks)) {
    erros.push('hooks deve ser um objeto');
    return;
  }
  for (const [evento, grupos] of Object.entries(hooks)) {
    if (!['PreToolUse', 'SessionStart'].includes(evento)) erros.push(`hooks.${evento}: evento não suportado`);
    if (!Array.isArray(grupos)) {
      erros.push(`hooks.${evento} deve ser uma lista`);
      continue;
    }
    grupos.forEach((g, i) => {
      if (!g || typeof g !== 'object') return erros.push(`hooks.${evento}[${i}] inválido`);
      if (g.matcher !== undefined && !ehTexto(g.matcher)) erros.push(`hooks.${evento}[${i}].matcher inválido`);
      if (!Array.isArray(g.hooks) || !g.hooks.length) return erros.push(`hooks.${evento}[${i}].hooks deve ser uma lista não vazia`);
      g.hooks.forEach((h, j) => {
        if (!h || h.type !== 'command' || !ehTexto(h.command)) erros.push(`hooks.${evento}[${i}].hooks[${j}] deve ser {type:"command", command}`);
      });
      return undefined;
    });
  }
}

/** Com WRAPADV_ACERVO no env: leitura liberada, escrita negada no acervo inteiro e guarda de comandos. */
function validarAcervo(s, erros) {
  const A = s.env.WRAPADV_ACERVO;
  const plataforma = /^[a-zA-Z]:[\\/]|^\\\\/.test(A) ? 'win32' : 'posix';
  const p = s.permissions && typeof s.permissions === 'object' ? s.permissions : {};
  const allow = Array.isArray(p.allow) ? p.allow : [];
  const deny = Array.isArray(p.deny) ? p.deny : [];
  if (!allow.includes(`Read(${caminhoDeRegra(A, plataforma)}/**)`)) erros.push('permissions.allow sem a leitura do acervo');
  for (const f of FERRAMENTAS_ESCRITA) {
    for (const r of regrasDeEscritaNoAcervo(f, A, plataforma)) if (!deny.includes(r)) erros.push(`permissions.deny sem ${r} (acervo somente leitura)`);
  }
  const pre = s.hooks && Array.isArray(s.hooks.PreToolUse) ? s.hooks.PreToolUse : [];
  if (!pre.some((g) => g && g.matcher === MATCHER_COMANDOS)) erros.push('hooks.PreToolUse sem o guarda de comandos do acervo');
}

/**
 * Esquema próprio do app. Rejeita o que o CLI ignoraria em silêncio (tipos errados,
 * chaves desconhecidas) e exige as invariantes de segurança.
 * @param {object} s
 * @param {{ exigirSinal?: boolean }} [opts]
 * @returns {{ ok: boolean, erros: string[] }}
 */
function validarSettings(s, { exigirSinal = true } = {}) {
  const erros = [];
  if (!s || typeof s !== 'object' || Array.isArray(s)) return { ok: false, erros: ['settings deve ser um objeto'] };
  for (const k of Object.keys(s)) if (!CHAVES_TOPO.includes(k)) erros.push(`chave desconhecida: ${k}`);
  if (!Number.isInteger(s.cleanupPeriodDays) || s.cleanupPeriodDays < 1 || s.cleanupPeriodDays > 3650) erros.push('cleanupPeriodDays deve ser um inteiro entre 1 e 3650');

  const p = s.permissions;
  if (!p || typeof p !== 'object' || Array.isArray(p)) {
    erros.push('permissions deve ser um objeto');
  } else {
    for (const k of Object.keys(p)) if (!['allow', 'ask', 'deny'].includes(k)) erros.push(`permissions.${k}: chave não suportada (o modo vai pela flag do CLI)`);
    for (const nome of ['allow', 'ask', 'deny']) validarLista(nome, p[nome], erros);
    if (Array.isArray(p.ask) && !p.ask.includes('mcp__*')) erros.push('permissions.ask deve conter "mcp__*"');
    if (Array.isArray(p.deny)) {
      for (const d of DIRS_IMUTAVEIS) {
        if (!p.deny.some((r) => r.startsWith('Edit(') && r.includes(`/${d}/**`))) erros.push(`permissions.deny sem a proteção de ${d}/`);
      }
    } else {
      erros.push('permissions.deny obrigatório');
    }
  }

  validarHooks(s.hooks, erros);
  if (s.hooks && typeof s.hooks === 'object') {
    const pre = Array.isArray(s.hooks.PreToolUse) ? s.hooks.PreToolUse : [];
    if (!pre.some((g) => g && g.matcher === MATCHER_CAMINHOS)) erros.push('hooks.PreToolUse sem o guarda de caso');
    if (!pre.some((g) => g && g.matcher === MATCHER_MCP)) erros.push('hooks.PreToolUse sem o guarda de MCP (mcp__.*)');
    if (exigirSinal && !(Array.isArray(s.hooks.SessionStart) && s.hooks.SessionStart.length)) erros.push('hooks.SessionStart (sinal de carga) é obrigatório');
  }

  if (!s.env || typeof s.env !== 'object' || Array.isArray(s.env)) {
    erros.push('env deve ser um objeto');
  } else {
    for (const [k, v] of Object.entries(s.env)) if (typeof v !== 'string') erros.push(`env.${k} deve ser texto`);
    for (const k of ['WRAPADV_RAIZ', 'WRAPADV_CASO', 'WRAPADV_INDICE', 'WRAPADV_INCLUIDOS']) if (!ehTexto(s.env[k])) erros.push(`env.${k} é obrigatório`);
    if (s.env.WRAPADV_DEMO === '1') {
      const deny = p && Array.isArray(p.deny) ? p.deny : [];
      for (const f of NEGADAS_NO_DEMO) if (!deny.includes(f)) erros.push(`permissions.deny do demo sem ${f}`);
      const pre = s.hooks && Array.isArray(s.hooks.PreToolUse) ? s.hooks.PreToolUse : [];
      if (!pre.some((g) => g && g.matcher === MATCHER_DEMO)) erros.push('hooks.PreToolUse do demo sem o guarda de comandos e rede');
    }
    if (ehTexto(s.env.WRAPADV_ACERVO)) validarAcervo(s, erros);
  }

  if (/bypass/i.test(JSON.stringify(s))) erros.push('settings não pode mencionar bypass');
  return { ok: erros.length === 0, erros };
}

/** Gera e valida; lança se inválido (nunca devolve um settings que o CLI possa ignorar). */
function gerarSettingsValidado(opts) {
  const s = gerarSettings(opts);
  const v = validarSettings(s, { exigirSinal: opts.comSinal !== false });
  if (!v.ok) throw Object.assign(new Error(`settings inválido: ${v.erros.join('; ')}`), { erros: v.erros });
  return s;
}

module.exports = {
  MODOS, MATCHER_CAMINHOS, MATCHER_MCP, MATCHER_COMANDOS, HOOK_GUARDA_CASO, HOOK_GUARDA_MCP, HOOK_SINAL, NEGADAS_NO_DEMO,
  caminhoDeRegra, comandoDeHook, gerarSettings, validarSettings, gerarSettingsValidado,
};
