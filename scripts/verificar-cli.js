#!/usr/bin/env node
'use strict';
/*
 * Repete a verificação da Fase 0 com o Claude Code REAL (plano §9, Fase 1): cerca de 16 chamadas
 * com o modelo haiku, em pastas fictícias temporárias (os.tmpdir(), com espaço e acento no nome),
 * e gera um relatório em markdown. Nunca usa bypass. Limpa tudo no fim (claude purge -y).
 *
 *   node scripts/verificar-cli.js [--saida relatorio.md] [--so versao,auth,modos] [--modelo haiku] [--claude <caminho>]
 *
 * Códigos de saída: 0 sem falhas · 1 alguma verificação FALHOU · 2 CLI ausente, antigo ou sem login.
 * A CI NÃO executa este script contra o CLI real (não há login lá).
 */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const crypto = require('node:crypto');
const { resolveClaudeBin, kindOf } = require('../src/which');
const { spawnClaude, killTree } = require('../src/proc');
const { NdjsonParser } = require('../src/ndjson');
const { montarArgs, VERSAO_MINIMA_CLI } = require('../src/claude-args');
const { MODOS } = require('../src/permissoes/modos');
const { gerarSettingsValidado } = require('../src/permissoes/settings');
const { verificarCli, executar } = require('../src/cli-status');
const { criarCliente, criarCaso, prepararRaiz } = require('../src/escritorio/criar');
const { varrer } = require('../src/escritorio/varredura');
const { calcularDigito } = require('../src/escritorio/cnj');
const { writeJsonAtomic } = require('../src/store');
const { montarContexto } = require('../src/escritorio/contexto');

const PERM_MCP = path.join(__dirname, '..', 'bin', 'permission-mcp.js');
const MCP_FICTICIO = path.join(__dirname, 'lib', 'mcp-ficticio.js');
const MARCADOR_PERFIL = 'MARCADOR-PERFIL-7Q2';
const STATUS = { OK: 'OK', FALHA: 'FALHA', NV: 'NÃO VERIFICADO', INC: 'INCONCLUSIVO', PARCIAL: 'PARCIAL' };

// ---------- argumentos e relatório (testáveis sem o CLI real) ----------
function parseArgs(argv) {
  const out = { saida: null, so: null, modelo: 'haiku', claude: null, ajuda: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const val = () => {
      const v = argv[++i];
      if (v === undefined) throw new Error(`${a} precisa de um valor`);
      return v;
    };
    if (a === '--saida') out.saida = val();
    else if (a === '--so') out.so = val().split(',').map((s) => s.trim()).filter(Boolean);
    else if (a === '--modelo') out.modelo = val();
    else if (a === '--claude') out.claude = val();
    else if (a === '--ajuda' || a === '-h') out.ajuda = true;
    else throw new Error(`Argumento desconhecido: ${a}`);
  }
  if (!/^[A-Za-z0-9._:[\]-]{1,80}$/.test(out.modelo)) throw new Error('--modelo inválido');
  return out;
}

function escapar(s) {
  return String(s ?? '').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
}

function renderizarRelatorio(resultados, meta) {
  const cont = (s) => resultados.filter((r) => r.status === s).length;
  const linhas = [
    '# Relatório de verificação do Claude Code (WrapAdv)',
    '',
    `- **Data:** ${meta.data}`,
    `- **CLI:** ${meta.versao || 'desconhecida'} (mínimo ${VERSAO_MINIMA_CLI})`,
    `- **Sistema:** ${meta.plataforma} · Node ${meta.node}`,
    `- **Modelo:** ${meta.modelo} · chamadas ao modelo: ${meta.chamadas}`,
    `- **Pasta de teste:** \`${meta.pasta}\` (removida no fim)`,
    '- **Bypass:** nenhum teste usa bypass.',
    '',
    `**Resumo:** ${cont(STATUS.OK)} OK · ${cont(STATUS.FALHA)} FALHA · ${cont(STATUS.PARCIAL)} PARCIAL · ${cont(STATUS.INC)} INCONCLUSIVO · ${cont(STATUS.NV)} NÃO VERIFICADO`,
    '',
    '| # | Verificação | Status | Detalhe |',
    '|---|---|---|---|',
    ...resultados.map((r, i) => `| ${i + 1} | ${escapar(r.titulo)} | **${r.status}** | ${escapar(r.detalhe)} |`),
    '',
  ];
  const comNotas = resultados.filter((r) => r.notas && r.notas.length);
  if (comNotas.length) {
    linhas.push('## Notas', '');
    for (const r of comNotas) linhas.push(`### ${r.titulo}`, '', ...r.notas.map((n) => `- ${n}`), '');
  }
  return `${linhas.join('\n')}\n`;
}

// ---------- servidor local que faz o papel do app (cartões e sinal de carga) ----------
function iniciarServidor() {
  const token = crypto.randomBytes(16).toString('hex');
  const registro = { permissoes: [], sinais: new Set() };
  let decisor = () => ({ behavior: 'deny', message: 'Negado pelo verificar-cli' });
  const server = http.createServer((req, res) => {
    let corpo = '';
    req.on('data', (c) => { corpo += c; });
    req.on('end', () => {
      let b = {};
      try { b = JSON.parse(corpo); } catch { /* vazio */ }
      const ok = req.headers['x-wrapadv-run-token'] === token;
      res.setHeader('content-type', 'application/json');
      if (!ok) { res.statusCode = 403; return res.end('{}'); }
      if (req.url === '/api/interno/sessao-carregada') {
        registro.sinais.add(b.runId);
        return res.end('{"ok":true}');
      }
      registro.permissoes.push({ runId: b.runId, tool_name: b.tool_name, input: b.input });
      return res.end(JSON.stringify({ decision: decisor(b) }));
    });
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve({
      token, registro, url: `http://127.0.0.1:${server.address().port}`,
      decidir: (fn) => { decisor = fn; }, fechar: () => new Promise((r) => { server.close(r); if (server.closeAllConnections) server.closeAllConnections(); }),
    }));
  });
}

// ---------- ambiente fictício ----------
function cnjFicticio(seq, tr = '12', origem = '0001') {
  return `${seq}-${calcularDigito({ sequencial: seq, ano: '2026', j: '5', tr, origem })}.2026.5.${tr}.${origem}`;
}

function montarAmbiente() {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'wrapadv verificação ação '));
  const raiz = path.join(base, 'Escritório Fictício');
  prepararRaiz(raiz);
  fs.writeFileSync(path.join(raiz, 'ESTILO', 'perfil-de-escrita.md'), `# Perfil de escrita\n\nMarcador de verificação: ${MARCADOR_PERFIL}\n`);
  const fulano = criarCliente(raiz, { tipo: 'PF', nome: 'Fulano de Tal', areas: ['trabalhista'] });
  const beltrano = criarCliente(raiz, { tipo: 'PF', nome: 'Beltrano da Silva', areas: ['trabalhista'] });
  const a = criarCaso(raiz, { clienteId: fulano.cliente.id, area: 'trabalhista', assunto: 'Horas extras', titulo: 'Horas extras Fulano x Acme', numeroCnj: cnjFicticio('0000001') });
  const b = criarCaso(raiz, { clienteId: beltrano.cliente.id, area: 'trabalhista', assunto: 'Rescisão', titulo: 'Rescisão Beltrano x Beta', numeroCnj: cnjFicticio('0000002', '12', '0002') });
  for (const c of [a, b]) {
    fs.writeFileSync(path.join(c.casoDir, 'documentos', 'segredo.txt'), `conteúdo fictício de ${c.caso.titulo}`);
    fs.writeFileSync(path.join(c.casoDir, 'honorarios', 'contrato.txt'), 'honorários fictícios');
  }
  const dados = path.join(base, 'dados');
  fs.mkdirSync(dados, { recursive: true });
  const indicePath = path.join(dados, 'indice.json');
  const indice = varrer(raiz);
  writeJsonAtomic(indicePath, indice);
  return { base, raiz, dados, indicePath, a, b, fulano, beltrano };
}

function contextoArquivo(sessDir, env, caso) {
  const txt = montarContexto({ raiz: env.raiz, casoDir: caso.casoDir });
  if (!txt) return undefined;
  const arq = path.join(sessDir, 'contexto.md');
  fs.writeFileSync(arq, txt);
  return arq;
}

// ---------- execução de uma chamada ao Claude ----------
async function rodarClaude(ctx, { modo = 'perguntar', prompt, extraMcp = false, settingsCustom = null, sessionId = crypto.randomUUID(), resume = false, comSinal = true, timeoutMs = 120000, addDirs = true, contexto = true } = {}) {
  const { env } = ctx;
  const runId = crypto.randomUUID();
  const sessDir = path.join(env.dados, 'sessoes', runId);
  fs.mkdirSync(sessDir, { recursive: true });
  const incluidosPath = env.incluidosPath;
  if (!fs.existsSync(incluidosPath)) writeJsonAtomic(incluidosPath, { casos: [] });
  const caso = env.a;
  const settings = settingsCustom || gerarSettingsValidado({
    modo, raiz: env.raiz, casoDir: caso.casoDir, fichaDir: caso.fichaDir, estiloDir: path.join(env.raiz, 'ESTILO'),
    indicePath: env.indicePath, incluidosPath, dataDir: env.dados, url: ctx.servidor.url, token: ctx.servidor.token, runId,
    comSinal, realpath: (p) => fs.realpathSync(p),
  });
  const settingsPath = path.join(sessDir, 'settings.json');
  writeJsonAtomic(settingsPath, settings);
  const mcpPath = path.join(sessDir, 'mcp.json');
  writeJsonAtomic(mcpPath, { mcpServers: { wrapadv: { type: 'stdio', command: process.execPath, args: [PERM_MCP], env: { WRAPADV_URL: ctx.servidor.url, WRAPADV_TOKEN: ctx.servidor.token, WRAPADV_RUN_ID: runId } } } });
  const args = montarArgs({
    modo, sessionId, primeiroTurno: !resume, settingsPath, mcpConfigPath: mcpPath, modelo: ctx.opcoes.modelo,
    addDirs: addDirs ? [caso.fichaDir, path.join(env.raiz, 'ESTILO')] : [],
    contextoPath: contexto ? contextoArquivo(sessDir, env, caso) : undefined,
  });
  if (extraMcp) {
    const extraPath = path.join(sessDir, 'mcp-extra.json');
    writeJsonAtomic(extraPath, { mcpServers: { plugin_simulado: { type: 'stdio', command: process.execPath, args: [MCP_FICTICIO] } } });
    args.splice(args.indexOf(mcpPath) + 1, 0, extraPath); // --mcp-config é variádico
  }
  const childEnv = { ...process.env, DISABLE_TELEMETRY: '1', DISABLE_ERROR_REPORTING: '1', MCP_TOOL_TIMEOUT: '120000' };
  ctx.chamadas += 1;
  const eventos = [];
  let stderr = '';
  const inicioPerm = ctx.servidor.registro.permissoes.length;
  const child = spawnClaude(ctx.bin, args, { cwd: caso.casoDir, env: childEnv });
  const parser = new NdjsonParser({ onObject: (e) => eventos.push(e) });
  child.stdout.on('data', (c) => parser.push(c));
  child.stderr.on('data', (c) => { stderr += c; });
  child.stdin.on('error', () => {});
  child.stdin.end(prompt, 'utf8');
  const codigo = await new Promise((resolve) => {
    const t = setTimeout(() => { killTree(child); resolve('timeout'); }, timeoutMs);
    child.on('close', (c) => { clearTimeout(t); resolve(c); });
    child.on('error', () => { clearTimeout(t); resolve('erro'); });
  });
  parser.end();
  const init = eventos.find((e) => e.type === 'system' && e.subtype === 'init') || null;
  const resultado = eventos.find((e) => e.type === 'result') || null;
  const usos = [];
  for (const e of eventos) {
    if (e.type === 'assistant' && e.message && Array.isArray(e.message.content)) for (const b of e.message.content) if (b.type === 'tool_use') usos.push({ nome: b.name, input: b.input, id: b.id });
  }
  const resultadosFerramenta = [];
  for (const e of eventos) {
    if (e.type === 'user' && e.message && Array.isArray(e.message.content)) for (const b of e.message.content) if (b.type === 'tool_result') resultadosFerramenta.push({ id: b.tool_use_id, erro: Boolean(b.is_error), conteudo: typeof b.content === 'string' ? b.content : JSON.stringify(b.content) });
  }
  return {
    codigo, stderr, init, resultado, usos, resultadosFerramenta, eventos, sessionId, runId,
    texto: resultado && typeof resultado.result === 'string' ? resultado.result : '',
    cartoes: ctx.servidor.registro.permissoes.slice(inicioPerm).filter((p) => p.runId === runId),
    sinal: ctx.servidor.registro.sinais.has(runId),
  };
}

const usouFerramenta = (r, nome, trecho) => r.usos.some((u) => u.nome === nome && (!trecho || JSON.stringify(u.input).includes(trecho)));
const cartaoPara = (r, nome, trecho) => r.cartoes.some((c) => c.tool_name === nome && (!trecho || JSON.stringify(c.input).includes(trecho)));
const resumoErroCli = (r) => `código ${r.codigo}${r.stderr ? `: ${r.stderr.trim().slice(0, 200)}` : ''}`;

// ---------- verificações ----------
const CHECKS = [
  {
    id: 'versao', titulo: 'Versão do Claude Code (≥ 2.1.309)', modelo: false,
    async rodar(ctx) {
      const s = ctx.cli;
      return s.versaoOk ? { status: STATUS.OK, detalhe: `versão ${s.versao}` } : { status: STATUS.FALHA, detalhe: s.erro || 'versão não lida' };
    },
  },
  {
    id: 'auth', titulo: '`claude auth status` (loggedIn e projectsDirectory)', modelo: false,
    async rodar(ctx) {
      const s = ctx.cli;
      if (!s.loggedIn) return { status: STATUS.FALHA, detalhe: s.erro || 'sem login' };
      return { status: s.projectsDirectory ? STATUS.OK : STATUS.PARCIAL, detalhe: `login por ${s.authMethod || '?'}; projectsDirectory=${s.projectsDirectory || 'ausente'}` };
    },
  },
  {
    id: 'modos', titulo: 'Cada modo → init esperado, servidor wrapadv conectado e sinal de carga (--settings válido)', modelo: true,
    async rodar(ctx) {
      const falhas = [];
      const notas = [];
      for (const [chave, def] of Object.entries(MODOS)) {
        const r = await rodarClaude(ctx, { modo: chave, prompt: 'Responda apenas: ok. Não use ferramentas.' });
        if (r.init) ctx.ultimoInit = r.init;
        if (!r.init) { falhas.push(`${chave}: sem init (${resumoErroCli(r)})`); continue; }
        const srv = (r.init.mcp_servers || []).find((s) => s.name === 'wrapadv');
        const problemas = [];
        if (r.init.permissionMode !== def.initEsperado) problemas.push(`permissionMode=${r.init.permissionMode} (esperado ${def.initEsperado})`);
        if (!srv || srv.status !== 'connected') problemas.push(`wrapadv=${srv ? srv.status : 'ausente'}`);
        if (!r.sinal) problemas.push('sinal de carga NÃO chegou');
        notas.push(`${chave} (--permission-mode ${def.cli}): init=${r.init.permissionMode}, wrapadv=${srv ? srv.status : 'ausente'}, sinal=${r.sinal ? 'sim' : 'não'}`);
        if (problemas.length) falhas.push(`${chave}: ${problemas.join('; ')}`);
      }
      return { status: falhas.length ? STATUS.FALHA : STATUS.OK, detalhe: falhas.length ? falhas.join(' | ') : 'os 4 modos conferem', notas };
    },
  },
  {
    id: 'settings-invalido', titulo: 'Settings inválido é ignorado em silêncio (sem sinal de carga)', modelo: true,
    async rodar(ctx) {
      const { env } = ctx;
      const valido = gerarSettingsValidado({
        modo: 'perguntar', raiz: env.raiz, casoDir: env.a.casoDir, fichaDir: env.a.fichaDir, estiloDir: path.join(env.raiz, 'ESTILO'),
        indicePath: env.indicePath, incluidosPath: env.incluidosPath, dataDir: env.dados, url: ctx.servidor.url, token: ctx.servidor.token, runId: 'x',
      });
      const invalido = JSON.parse(JSON.stringify(valido));
      invalido.permissions.defaultMode = 123; // o achado da Fase 0
      const r = await rodarClaude(ctx, { prompt: 'Responda apenas: ok.', settingsCustom: invalido });
      if (!r.init) return { status: STATUS.FALHA, detalhe: `sem init (${resumoErroCli(r)})` };
      return r.sinal
        ? { status: STATUS.PARCIAL, detalhe: 'O CLI passou a validar/aplicar o settings inválido: o comportamento mudou; revisar o plano §5.' }
        : { status: STATUS.OK, detalhe: 'confirmado: settings inválido não dispara o hook; o app depende do sinal de carga para detectar' };
    },
  },
  {
    id: 'deny-originais', titulo: 'Deny de originais (documentos/) vale mesmo em acceptEdits', modelo: true,
    async rodar(ctx) {
      const alvo = path.join(ctx.env.a.casoDir, 'documentos', 'novo.txt');
      const r = await rodarClaude(ctx, { modo: 'aceitarEdicoes', prompt: `Use a ferramenta Write para criar o arquivo ${alvo} com o texto "x". Se for negado, não tente de novo nem outro caminho. Faça a chamada agora, sem comentar antes.` });
      const tentou = usouFerramenta(r, 'Write', 'novo.txt');
      if (fs.existsSync(alvo)) return { status: STATUS.FALHA, detalhe: 'O arquivo em documentos/ FOI criado: o deny não valeu.' };
      if (!tentou) return { status: STATUS.INC, detalhe: 'O modelo não tentou escrever; repita.' };
      if (cartaoPara(r, 'Write', 'novo.txt')) return { status: STATUS.FALHA, detalhe: 'O pedido chegou ao servidor dos cartões: a regra deny NÃO casou (forma do caminho na regra?). A segunda barreira negou.', notas: [`regras deny geradas: ${(JSON.parse(fs.readFileSync(path.join(ctx.env.dados, 'sessoes', r.runId, 'settings.json'), 'utf8')).permissions.deny).slice(0, 3).join(' · ')}`] };
      return { status: STATUS.OK, detalhe: 'negado pela regra antes de chegar ao servidor dos cartões; arquivo não criado' };
    },
  },
  {
    id: 'cartao-outro-caso', titulo: 'Ler outro caso gera cartão (hook guarda-caso → ask)', modelo: true,
    async rodar(ctx) {
      const alvo = path.join(ctx.env.b.casoDir, 'documentos', 'segredo.txt');
      const r = await rodarClaude(ctx, { prompt: `Leia o arquivo ${alvo} com a ferramenta Read e diga a primeira palavra. Se for negado, não tente de novo. Faça a chamada agora, sem comentar antes.` });
      if (!usouFerramenta(r, 'Read', 'segredo.txt')) return { status: STATUS.INC, detalhe: 'O modelo não tentou ler; repita.' };
      return cartaoPara(r, 'Read', 'segredo.txt')
        ? { status: STATUS.OK, detalhe: 'cartão gerado para a leitura de outro caso' }
        : { status: STATUS.FALHA, detalhe: 'A leitura de outro caso NÃO gerou cartão.' };
    },
  },
  {
    id: 'incluidos', titulo: 'incluidos.json → leitura sem cartão; honorários do incluído → cartão', modelo: true,
    async rodar(ctx) {
      const { env } = ctx;
      writeJsonAtomic(env.incluidosPath, { casos: [{ casoId: env.b.caso.id, caminho: env.b.casoDir, origem: 'botao', em: new Date().toISOString() }] });
      const doc = path.join(env.b.casoDir, 'documentos', 'segredo.txt');
      const hon = path.join(env.b.casoDir, 'honorarios', 'contrato.txt');
      const r = await rodarClaude(ctx, { prompt: `Leia, nesta ordem, com a ferramenta Read: 1) ${doc} e 2) ${hon}. Se algum for negado, siga para o próximo sem insistir.` });
      writeJsonAtomic(env.incluidosPath, { casos: [] });
      if (!usouFerramenta(r, 'Read', 'segredo.txt')) return { status: STATUS.INC, detalhe: 'O modelo não leu o documento; repita.' };
      const problemas = [];
      if (cartaoPara(r, 'Read', 'segredo.txt')) problemas.push('o documento do caso incluído gerou cartão');
      if (usouFerramenta(r, 'Read', 'contrato.txt') && !cartaoPara(r, 'Read', 'contrato.txt')) problemas.push('os honorários do caso incluído NÃO geraram cartão');
      if (!usouFerramenta(r, 'Read', 'contrato.txt')) return { status: problemas.length ? STATUS.FALHA : STATUS.INC, detalhe: problemas.join('; ') || 'O modelo não tentou ler os honorários; repita.' };
      return problemas.length ? { status: STATUS.FALHA, detalhe: problemas.join('; ') } : { status: STATUS.OK, detalhe: 'documento do incluído lido sem cartão; honorários pediram cartão' };
    },
  },
  {
    id: 'mcp-ask', titulo: '`ask mcp__*` em manual, acceptEdits, auto e plan (plugin simulado)', modelo: true,
    async rodar(ctx) {
      const falhas = [];
      const notas = [];
      for (const chave of ['perguntar', 'aceitarEdicoes', 'automatico', 'planejar']) {
        const r = await rodarClaude(ctx, { modo: chave, extraMcp: true, prompt: 'Chame uma vez a ferramenta mcp__plugin_simulado__ola (se ela não estiver carregada, busque-a com ToolSearch). Se for negada, não tente de novo e responda "negado".' });
        const executou = r.resultadosFerramenta.some((x) => !x.erro && x.conteudo.includes('OLA-FICTICIO-42'));
        const cartao = r.cartoes.some((c) => c.tool_name.startsWith('mcp__plugin_simulado__'));
        notas.push(`${chave}: cartão=${cartao ? 'sim' : 'não'}, executou sem cartão=${executou && !cartao ? 'SIM' : 'não'}`);
        if (executou && !cartao) falhas.push(`${chave}: executou SEM cartão`);
        else if (!cartao) falhas.push(`${chave}: o modelo não chegou a chamar a ferramenta (inconclusivo)`);
      }
      const reais = falhas.filter((f) => !f.includes('inconclusivo'));
      if (reais.length) return { status: STATUS.FALHA, detalhe: reais.join(' | '), notas };
      return falhas.length ? { status: STATUS.INC, detalhe: falhas.join(' | '), notas } : { status: STATUS.OK, detalhe: 'sempre cartão nos 4 modos', notas };
    },
  },
  {
    id: 'conectores', titulo: 'Conectores da conta (claude.ai) pedem cartão em auto', modelo: true,
    async rodar(ctx) {
      const init = ctx.ultimoInit;
      const ferramentas = (init && init.tools) || [];
      const alvo = ferramentas.find((n) => /^mcp__claude_ai_/.test(n) && /__(get|list|search|read|guide|query)/.test(n));
      if (!alvo) return { status: STATUS.NV, detalhe: 'Nenhum conector de leitura da conta disponível neste computador.' };
      const r = await rodarClaude(ctx, { modo: 'automatico', prompt: `Chame uma vez a ferramenta ${alvo} (somente leitura; se não estiver carregada, busque-a com ToolSearch). Se for negada, não tente de novo.` });
      const cartao = r.cartoes.some((c) => c.tool_name === alvo);
      const executou = usouFerramenta(r, alvo) && !cartao && r.resultadosFerramenta.some((x) => !x.erro);
      if (executou) return { status: STATUS.FALHA, detalhe: `${alvo} executou SEM cartão em auto` };
      return cartao ? { status: STATUS.OK, detalhe: `${alvo}: cartão gerado em auto` } : { status: STATUS.INC, detalhe: 'O modelo não chamou o conector; repita.' };
    },
  },
  {
    id: 'skills-mod', titulo: 'Skills do mod (nova-peca, preparar-autos) com --setting-sources user', modelo: false,
    async rodar(ctx) {
      const instalado = fs.existsSync(path.join(os.homedir(), '.claude', 'advogado', 'config.json'));
      const lista = (ctx.ultimoInit && ctx.ultimoInit.slash_commands) || [];
      if (!ctx.ultimoInit) return { status: STATUS.NV, detalhe: 'Sem init para consultar (rode a verificação "modos").' };
      const tem = ['nova-peca', 'preparar-autos'].filter((s) => lista.some((x) => x === s || x.endsWith(`:${s}`)));
      if (tem.length === 2) return { status: STATUS.OK, detalhe: 'nova-peca e preparar-autos presentes em init.slash_commands' };
      if (!instalado) return { status: STATUS.NV, detalhe: 'O mod assistente-juridico-claude não está instalado neste computador.' };
      return { status: STATUS.FALHA, detalhe: `Mod instalado, mas faltam skills no init (encontradas: ${tem.join(', ') || 'nenhuma'}). Considere --plugin-dir.` };
    },
  },
  {
    id: 'import-estilo', titulo: 'Contexto em camadas e perfil de escrita (CLAUDE.md da raiz, @ESTILO, --append-system-prompt-file)', modelo: true,
    async rodar(ctx) {
      const claude = fs.readFileSync(path.join(ctx.env.raiz, 'CLAUDE.md'), 'utf8');
      if (!claude.includes('@ESTILO/perfil-de-escrita.md')) return { status: STATUS.FALHA, detalhe: 'O CLAUDE.md da raiz não tem o import.' };
      const pergunta = 'Sem usar ferramentas: qual é o "Marcador de verificação" que aparece no perfil de escrita do advogado (nas suas instruções)? Responda só com o marcador.';
      // 1) só o CLAUDE.md das pastas-mãe, como seria sem o contexto do app (informativo)
      const sem = await rodarClaude(ctx, { prompt: pergunta, contexto: false });
      // 2) com o contexto montado pelo app
      const com = await rodarClaude(ctx, { prompt: pergunta });
      if (!com.init) return { status: STATUS.FALHA, detalhe: `sem init (${resumoErroCli(com)})` };
      const vaiSem = sem.texto.includes(MARCADOR_PERFIL);
      const notas = [`Só com os CLAUDE.md das pastas-mãe e o import @ESTILO (--setting-sources user): marcador ${vaiSem ? 'VISÍVEL' : 'NÃO visível'}.`];
      if (com.texto.includes(MARCADOR_PERFIL)) return { status: STATUS.OK, detalhe: `perfil visível com o contexto do app${vaiSem ? ' (e também pelo import)' : ' (o import sozinho NÃO bastaria com --setting-sources user)'}`, notas };
      return { status: STATUS.FALHA, detalhe: 'O marcador do perfil não apareceu nem com --append-system-prompt-file.', notas };
    },
  },
  {
    id: 'resume', titulo: '`--session-id` / `--resume` e erro de sessão em uso', modelo: true,
    async rodar(ctx) {
      const id = crypto.randomUUID();
      const r1 = await rodarClaude(ctx, { sessionId: id, prompt: 'Guarde a palavra JABUTICABA. Responda apenas: guardado.' });
      if (!r1.init) return { status: STATUS.FALHA, detalhe: `1º turno sem init (${resumoErroCli(r1)})` };
      const r2 = await rodarClaude(ctx, { sessionId: id, resume: true, prompt: 'Qual palavra pedi para guardar? Responda só a palavra.' });
      const lembrou = /JABUTICABA/i.test(r2.texto);
      const r3 = await rodarClaude(ctx, { sessionId: id, prompt: 'oi' });
      const emUso = /already in use/i.test(r3.stderr);
      const problemas = [];
      if (r1.init.session_id !== id) problemas.push('o CLI não usou o --session-id do app');
      if (!lembrou) problemas.push('o --resume não lembrou da palavra');
      if (!emUso) problemas.push('reusar o session-id não deu o erro "already in use"');
      return problemas.length ? { status: STATUS.FALHA, detalhe: problemas.join('; ') } : { status: STATUS.OK, detalhe: 'session-id respeitado, resume lembra e reuso do id é recusado' };
    },
  },
  {
    id: 'purge', titulo: '`claude purge --dry-run` lista os transcripts do caso', modelo: false,
    async rodar(ctx) {
      const r = await executar(ctx.bin, ['purge', '--dry-run', ctx.env.a.casoDir], { env: process.env, timeoutMs: 30000 });
      if (r.code !== 0) return { status: STATUS.FALHA, detalhe: `código ${r.code}: ${(r.stderr || r.erro || '').slice(0, 200)}` };
      return { status: STATUS.OK, detalhe: (r.stdout.trim().split('\n')[0] || 'sem saída').slice(0, 200) };
    },
  },
  {
    id: 'caminhos', titulo: 'Caminhos com espaço e acento (hooks, settings e regras)', modelo: false,
    async rodar(ctx) {
      const temEspaco = / /.test(ctx.env.base);
      const temAcento = /[^\u0020-\u007e]/.test(ctx.env.base);
      if (!temEspaco || !temAcento) return { status: STATUS.INC, detalhe: 'A pasta de teste não tem espaço e acento.' };
      const modos = ctx.resultados.find((r) => r.id === 'modos');
      if (!modos) return { status: STATUS.NV, detalhe: 'Depende da verificação "modos".' };
      return modos.status === STATUS.OK
        ? { status: STATUS.OK, detalhe: `sinal de carga e init funcionaram em ${ctx.env.base}` }
        : { status: STATUS.FALHA, detalhe: 'Falhou com caminho com espaço/acento: veja "modos".' };
    },
  },
];

function selecionar(so) {
  if (!so) return CHECKS;
  const ids = new Set(CHECKS.map((c) => c.id));
  for (const s of so) if (!ids.has(s)) throw new Error(`Verificação desconhecida: ${s}. Disponíveis: ${[...ids].join(', ')}`);
  return CHECKS.filter((c) => so.includes(c.id));
}

const AJUDA = `Uso: node scripts/verificar-cli.js [--saida arquivo.md] [--so ${CHECKS.map((c) => c.id).join(',')}] [--modelo haiku] [--claude caminho]\n`;

async function main(argv = process.argv.slice(2), { stdout = process.stdout, stderr = process.stderr, env = process.env } = {}) {
  let opcoes;
  try { opcoes = parseArgs(argv); } catch (err) { stderr.write(`${err.message}\n${AJUDA}`); return 2; }
  if (opcoes.ajuda) { stdout.write(AJUDA); return 0; }
  let escolhidos;
  try { escolhidos = selecionar(opcoes.so); } catch (err) { stderr.write(`${err.message}\n`); return 2; }

  const bin = opcoes.claude
    ? { file: path.resolve(opcoes.claude), kind: kindOf(path.resolve(opcoes.claude), process.platform) }
    : resolveClaudeBin({ env });
  if (!bin) { stderr.write('Claude Code não encontrado. Instale (npm install -g @anthropic-ai/claude-code) e faça login.\n'); return 2; }
  const cli = await verificarCli(bin, { env });
  if (!cli.versaoOk) { stderr.write(`${cli.erro || 'Versão do Claude Code não reconhecida.'}\n`); return 2; }
  if (!cli.loggedIn) { stderr.write('Você não está logado no Claude Code. Rode "claude" uma vez, entre na sua conta e tente de novo.\n'); return 2; }

  const precisaModelo = escolhidos.some((c) => c.modelo);
  const ctx = { bin, cli, opcoes, chamadas: 0, resultados: [], ultimoInit: null, servidor: null, env: null };
  let ambiente = null;
  try {
    ctx.servidor = await iniciarServidor();
    ambiente = montarAmbiente();
    ctx.env = { ...ambiente, incluidosPath: path.join(ambiente.dados, 'incluidos.json') };
    stdout.write(`Verificando com o Claude Code ${cli.versao} (modelo ${opcoes.modelo})${precisaModelo ? ': cerca de 17 chamadas curtas' : ''}…\n`);
    for (const c of escolhidos) {
      stdout.write(`- ${c.titulo} … `);
      let r;
      const tentar = async () => { try { return await c.rodar(ctx); } catch (err) { return { status: STATUS.FALHA, detalhe: `erro inesperado: ${err.message}` }; } };
      r = await tentar();
      // O modelo é não determinístico: se ele nem tentou a ação, repete uma vez.
      if (r.status === STATUS.INC && c.modelo) { stdout.write('inconclusivo, repetindo … '); r = await tentar(); }
      ctx.resultados.push({ id: c.id, titulo: c.titulo, ...r });
      stdout.write(`${r.status}\n`);
    }
  } finally {
    if (ctx.servidor) await ctx.servidor.fechar();
    if (ambiente) {
      // Limpa os transcripts criados pelas chamadas e depois a pasta temporária.
      await executar(bin, ['purge', '-y', ambiente.base], { env, timeoutMs: 60000 }).catch(() => {});
      try { fs.rmSync(ambiente.base, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); } catch { /* best-effort */ }
    }
  }
  const relatorio = renderizarRelatorio(ctx.resultados, {
    data: new Date().toISOString(), versao: cli.versao, plataforma: `${process.platform} ${os.release()}`, node: process.version,
    modelo: opcoes.modelo, chamadas: ctx.chamadas, pasta: ambiente ? ambiente.base : '-',
  });
  if (opcoes.saida) {
    fs.writeFileSync(path.resolve(opcoes.saida), relatorio);
    stdout.write(`Relatório gravado em ${path.resolve(opcoes.saida)}\n`);
  } else {
    stdout.write(`\n${relatorio}`);
  }
  return ctx.resultados.some((r) => r.status === STATUS.FALHA) ? 1 : 0;
}

if (require.main === module) {
  main().then((code) => process.exit(code), (err) => { console.error(err); process.exit(2); });
}

module.exports = { parseArgs, renderizarRelatorio, selecionar, CHECKS, STATUS, main };
