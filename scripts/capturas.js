#!/usr/bin/env node
'use strict';
// Gera as capturas de tela de docs/screenshots com dados 100% FICTÍCIOS (aceite 12 do plano).
// Sobe o app numa pasta de dados e numa raiz temporárias, com o Claude falso, e fotografa com o
// Chrome do sistema via playwright-core (que não baixa navegador). NÃO roda na CI.
//
//   npm run capturas
//   npm run capturas -- --extras /tmp/pasta   # também grava capturas extras de conferência
//
// Chrome: WRAPADV_CHROME, /usr/bin/google-chrome (e variantes) ou o chromium do cache do Playwright.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { calcularDigito } = require('../src/escritorio/cnj');

const RAIZ_REPO = path.join(__dirname, '..');
const SAIDA = path.join(RAIZ_REPO, 'docs', 'screenshots');
const FAKE = path.join(RAIZ_REPO, 'test', 'fixtures', process.platform === 'win32' ? 'fake-claude.cmd' : 'fake-claude');
const VIEWPORT = { width: 1280, height: 800 };

const cnj = (seq, j, tr, origem, ano = '2025') => `${seq}-${calcularDigito({ sequencial: seq, ano, j, tr, origem })}.${ano}.${j}.${tr}.${origem}`;

function acharChrome() {
  const candidatos = [
    process.env.WRAPADV_CHROME, '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  ].filter(Boolean);
  for (const c of candidatos) if (fs.existsSync(c)) return c;
  const cache = path.join(os.homedir(), '.cache', 'ms-playwright');
  try {
    for (const d of fs.readdirSync(cache).filter((n) => /^chromium-\d+$/.test(n)).sort().reverse()) {
      const exe = path.join(cache, d, 'chrome-linux', 'chrome');
      if (fs.existsSync(exe)) return exe;
    }
  } catch { /* sem cache */ }
  return null;
}

function escrever(arq, texto) {
  fs.mkdirSync(path.dirname(arq), { recursive: true });
  fs.writeFileSync(arq, texto);
}

const DOSSIE = (titulo) => `# DOSSIÊ — ${titulo}

> Memória viva do caso (dados fictícios para demonstração).

## Identificação
- Cliente: Fulano de Tal (pessoa física)
- Reclamada: Metalúrgica Horizonte S.A.
- Juízo: 2ª Vara do Trabalho de Joinville
- Fase: instrução, audiência una designada

## Resumo dos fatos
Fulano trabalhou como operador de prensa de março de 2019 a janeiro de 2025. Alega jornada das 7h às 17h30 com 30 minutos de intervalo, sem pagamento das horas excedentes, e diz que os cartões de ponto eram assinados em branco.

## Teses e estratégia
1. **Horas extras** — jornada real acima da contratual; pedir exibição dos controles de ponto.
2. **Intervalo intrajornada** — pausa de 30 minutos, quando a norma coletiva exigia uma hora.
3. **Reflexos** — DSR, férias com 1/3, 13º e FGTS com 40%.

## Pendências e próximos passos
- [ ] Conferir os holerites de 2023 a 2025
- [ ] Preparar o roteiro de audiência
- [ ] Confirmar a testemunha (colega de turno)

## Uso de IA neste caso
- Cliente informado sobre o uso de IA e consentimento registrado? **sim — 02/09/2026**
`;

async function main() {
  const extrasIdx = process.argv.indexOf('--extras');
  const extras = extrasIdx !== -1 ? path.resolve(process.argv[extrasIdx + 1] || path.join(os.tmpdir(), 'wrapadv-extras')) : null;
  const exe = acharChrome();
  if (!exe) {
    console.error('Não achei o Chrome. Instale o Google Chrome ou aponte WRAPADV_CHROME para o executável.');
    process.exit(2);
  }
  let playwright;
  try { playwright = require('playwright-core'); } catch {
    console.error('Falta o playwright-core. Rode "npm install" (ele é devDependency e não baixa navegador).');
    process.exit(2);
  }

  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'wrapadv-capturas-'));
  const casa = path.join(base, 'casa');
  const dados = path.join(base, 'dados');
  const raiz = path.join(base, 'Escritorio Ficticio');
  const escritorioMod = path.join(base, 'ESCRITORIO');
  fs.mkdirSync(path.join(escritorioMod, 'PECAS'), { recursive: true });
  // "Casa" falsa: o assistente jurídico (mod) aparece como instalado, sem tocar na casa real.
  escrever(path.join(casa, '.claude', 'advogado', 'config.json'), JSON.stringify({ escritorio: escritorioMod }));
  process.env.HOME = casa;
  process.env.USERPROFILE = casa;

  // Mesmo cenário em toda execução do Claude falso: pedir para abrir outro caso (vira cartão pendente).
  const env = { ...process.env, CLAUDE_BIN: FAKE, FAKE_CLAUDE_STATE: path.join(base, 'fake-estado'), FAKE_CLAUDE_PROJECTS: path.join(base, 'projects'), FAKE_CLAUDE_CENARIO: 'read-outro-caso' };
  const { createApp } = require('../src/server');
  const app = createApp({ dataDir: dados, env, storeDebounceMs: 0 });
  await app.listen(0);

  const api = async (method, url, body) => {
    const r = await fetch(`${app.url}${url}`, { method, headers: { 'x-wrapadv-token': app.token, ...(method === 'GET' ? {} : { 'content-type': 'application/json' }) }, body: method === 'GET' ? undefined : JSON.stringify(body || {}) });
    const j = await r.json().catch(() => null);
    if (!r.ok) throw new Error(`${method} ${url}: ${r.status} ${j && j.error}`);
    return j;
  };

  let browser;
  const erros = [];
  const fechar = async () => {
    if (browser) await browser.close().catch(() => {});
    await app.close().catch(() => {});
    fs.rmSync(base, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  };

  try {
    browser = await playwright.chromium.launch({ executablePath: exe, headless: true, args: ['--no-sandbox'] });
    const ctx = await browser.newContext({ viewport: VIEWPORT, deviceScaleFactor: 2, colorScheme: 'light', reducedMotion: 'reduce', locale: 'pt-BR', timezoneId: 'America/Sao_Paulo' });
    const page = await ctx.newPage();
    page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) erros.push(`console.${m.type()}: ${m.text()}`); });
    page.on('pageerror', (e) => erros.push(`pageerror: ${e.message}`));
    page.on('requestfailed', (r) => /\/stream|\/api\/eventos/.test(r.url()) || erros.push(`requisição falhou: ${r.url()} ${r.failure() && r.failure().errorText}`));
    page.on('response', (r) => { if (r.status() >= 400 && !r.url().includes('/api/conversas/') ) erros.push(`HTTP ${r.status()}: ${r.url()}`); });

    const ir = async (hash, esperar) => {
      await page.goto(`${app.url}/${hash}`);
      await page.waitForLoadState('networkidle').catch(() => {});
      if (esperar) await page.waitForSelector(esperar, { timeout: 8000 });
      await page.evaluate(() => document.fonts.ready);
      await page.waitForTimeout(250);
    };
    const foto = async (nome, opts = {}) => {
      fs.mkdirSync(SAIDA, { recursive: true });
      await page.screenshot({ path: path.join(SAIDA, nome), ...opts });
      console.log(`✓ docs/screenshots/${nome}`);
    };
    const extra = async (nome, opts = {}) => {
      if (!extras) return;
      fs.mkdirSync(extras, { recursive: true });
      await page.screenshot({ path: path.join(extras, nome), ...opts });
    };

    // ---------- 05 · boas-vindas (ainda sem raiz) ----------
    await ir('#/', '.bv');
    await page.waitForSelector('.verificacao.ok');
    await page.fill('#bv-caminho', path.join(casa, 'WrapAdv'));
    await page.waitForTimeout(300);
    await foto('05-boas-vindas.png', { fullPage: true });

    // ---------- dados fictícios ----------
    await api('POST', '/api/raiz', { acao: 'criar', caminho: raiz });
    const cli = async (tipo, nome, documento, areas) => api('POST', '/api/clientes', { tipo, nome, documento, areas });
    const fulano = await cli('PF', 'Fulano de Tal', '123.456.789-09', ['trabalhista', 'familia-e-sucessoes']);
    const acme = await cli('PJ', 'Acme Comércio Ltda', '12.345.678/0001-95', ['civel']);
    const beltrana = await cli('PF', 'Beltrana Souza', '987.654.321-00', ['familia-e-sucessoes']);
    const ciclano = await cli('PF', 'Ciclano Pereira', '111.222.333-96', ['trabalhista']);
    const horizonte = await cli('PJ', 'Transportes Aurora Ltda', '55.444.333/0001-81', ['trabalhista']);
    const caso = (c, dadosCaso) => api('POST', '/api/casos', { clienteId: c.id, ...dadosCaso });
    const trab = await caso(fulano, { area: 'trabalhista', titulo: 'Horas extras — Fulano x Metalúrgica Horizonte', assunto: 'horas extras', numeroCnj: cnj('0001234', '5', '12', '0003'), orgao: '2ª Vara do Trabalho de Joinville', parteContraria: ['Metalúrgica Horizonte S.A.'], polo: 'ativo' });
    const divorcio = await caso(fulano, { area: 'familia-e-sucessoes', titulo: 'Divórcio consensual — Fulano e Sicrana', assunto: 'divórcio consensual', numeroCnj: cnj('0005678', '8', '24', '0038'), orgao: 'Vara de Família de Joinville', fase: 'ativo' });
    const cobranca = await caso(acme, { area: 'civel', titulo: 'Cobrança — Acme x Distribuidora Ypsilon', assunto: 'cobrança', numeroCnj: cnj('0009012', '8', '24', '0008'), orgao: '1ª Vara Cível de Blumenau', parteContraria: ['Distribuidora Ypsilon Ltda'] });
    await caso(acme, { area: 'civel', titulo: 'Revisional de contrato de locação', assunto: 'revisional locação', fase: 'consulta' });
    await caso(beltrana, { area: 'familia-e-sucessoes', titulo: 'Guarda compartilhada — Beltrana x Beltrano', assunto: 'guarda compartilhada', numeroCnj: cnj('0003456', '8', '24', '0038'), orgao: 'Vara de Família de Blumenau', fase: 'suspenso', privacidade: { segredoDeJustica: true } });
    await caso(ciclano, { area: 'trabalhista', titulo: 'Rescisão indireta — Ciclano x Comercial Sul', assunto: 'rescisão indireta', numeroCnj: cnj('0007890', '5', '12', '0002'), orgao: '1ª Vara do Trabalho de Blumenau', fase: 'ativo' });
    await caso(horizonte, { area: 'trabalhista', titulo: 'Defesa — Aurora x ex-motorista', assunto: 'defesa trabalhista', numeroCnj: cnj('0002468', '5', '12', '0005'), orgao: '3ª Vara do Trabalho de Joinville', polo: 'passivo' });

    // Arquivos, DOSSIÊ e prazos do caso principal
    const pasta = (sub, nome, texto) => escrever(path.join(trab.caminho, sub, nome), texto);
    pasta('pecas', 'minuta-contestacao-v1.md', '# Minuta de contestação\n\n(fictícia)\n');
    pasta('pecas', 'calculo-horas-extras.md', '# Cálculo de horas extras\n\n(fictício)\n');
    pasta('documentos', 'contrato-de-trabalho.txt', 'Contrato fictício de trabalho.\n');
    pasta('documentos', 'holerites-2024.txt', 'Holerites fictícios.\n'.repeat(40));
    pasta('autos-md', 'peticao-inicial.md', '# Petição inicial (fictícia)\n');
    pasta('provas', 'cartoes-de-ponto.txt', 'Cartões de ponto fictícios.\n'.repeat(30));
    pasta('decisoes', 'despacho-inicial.md', 'Despacho fictício.\n');
    pasta('audiencias', 'roteiro-de-audiencia.md', '# Roteiro (fictício)\n');
    pasta('comunicacoes', 'email-ao-cliente-12-10.md', 'E-mail fictício.\n');
    pasta('honorarios', 'contrato-de-honorarios.txt', 'Honorários fictícios.\n');
    fs.writeFileSync(path.join(trab.caminho, 'DOSSIE.md'), DOSSIE(trab.titulo));
    fs.appendFileSync(path.join(trab.caminho, 'PRAZOS.md'), '| 12/11/2026 | Contestação | Intimação de 28/10/2026 | aberto |\n| 25/11/2026 | Rol de testemunhas | Despacho de 05/11/2026 | aberto |\n| 03/12/2026 | Audiência una (9h) | Pauta da vara | marcado |\n');
    // O cliente deste caso já foi informado sobre o uso de IA.
    const arqCaso = path.join(trab.caminho, 'caso.json');
    const cj = JSON.parse(fs.readFileSync(arqCaso, 'utf8'));
    cj.consentimentoIa = { informado: true, data: '2026-09-02', arquivo: null };
    fs.writeFileSync(arqCaso, JSON.stringify(cj, null, 2));
    // Uma pasta antiga ainda não catalogada
    fs.mkdirSync(path.join(raiz, 'civel', 'acme-comercio-ltda-pj', 'contrato-antigo-fornecedor'), { recursive: true });
    await api('POST', '/api/indice/atualizar');

    // ---------- conversa fictícia ----------
    const tarefa = app.store.createTarefa(trab.id, 'Resumo dos fatos e cálculo');
    const add = (e) => app.store.appendEntry(tarefa.id, e);
    const asst = (content) => add({ kind: 'event', ev: { type: 'assistant', message: { role: 'assistant', content } } });
    const res = (id, texto, erro = false) => add({ kind: 'event', ev: { type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content: texto, is_error: erro }] } } });
    add({ kind: 'user', text: 'Resuma os fatos do caso e salve um resumo em pecas/.' });
    add({ kind: 'run_start', runId: 'seed1', mode: 'perguntar', modeLabel: 'Perguntar antes de alterar' });
    asst([{ type: 'text', text: 'Vou ler o DOSSIÊ e os cartões de ponto para montar o resumo.' }, { type: 'tool_use', id: 't1', name: 'Read', input: { file_path: path.join(trab.caminho, 'DOSSIE.md') } }]);
    res('t1', '# DOSSIÊ — Horas extras…');
    asst([{ type: 'tool_use', id: 't2', name: 'Read', input: { file_path: path.join(trab.caminho, 'provas', 'cartoes-de-ponto.txt') } }]);
    res('t2', 'Cartões de ponto fictícios…');
    const permId = 'seed-perm-1';
    asst([{ type: 'tool_use', id: 't3', name: 'Write', input: { file_path: path.join(trab.caminho, 'pecas', 'resumo-dos-fatos.md'), content: '# Resumo dos fatos\n\nFulano foi operador de prensa de 03/2019 a 01/2025.\n\n- Jornada alegada: 7h às 17h30, com 30 min de intervalo.\n- Horas extras não pagas, segundo a inicial.\n- Cartões de ponto assinados em branco (a provar).\n' } }]);
    add({
      kind: 'permission', runId: 'seed1', permId, toolName: 'Write', toolUseId: 't3', status: 'allowed', response: {},
      input: { file_path: path.join(trab.caminho, 'pecas', 'resumo-dos-fatos.md'), content: '# Resumo dos fatos\n\nFulano foi operador de prensa de 03/2019 a 01/2025.\n\n- Jornada alegada: 7h às 17h30, com 30 min de intervalo.\n- Horas extras não pagas, segundo a inicial.\n- Cartões de ponto assinados em branco (a provar).\n' },
      cartao: { tipo: 'editar-peca', titulo: 'Editar peça', texto: 'O Claude quer criar ou substituir pecas/resumo-dos-fatos.md.', avisos: [], faixaVermelha: false, parametros: [], botoes: [{ id: 'uma-vez', rotulo: 'Permitir só desta vez' }, { id: 'nao', rotulo: 'Não' }], caso: null, caminho: null, motivo: null },
    });
    res('t3', 'ok');
    asst([{ type: 'text', text: 'Pronto: salvei o resumo em pecas/resumo-dos-fatos.md, com o período, a jornada alegada e o que ainda falta provar. Se quiser, posso comparar com o contrato de outro caso.' }]);
    add({ kind: 'event', ev: { type: 'result', subtype: 'success', is_error: false, duration_ms: 18400 } });
    add({ kind: 'run_end', runId: 'seed1', code: 0, stopped: false });
    app.store.updateTarefa(tarefa.id, { sessaoIniciada: false });

    // Um caso incluído (chip) e um pedido real do Claude para abrir outro caso (cartão pendente)
    await api('POST', `/api/conversas/${tarefa.id}/incluidos`, { casoId: divorcio.id });
    env.FAKE_CLAUDE_ALVO = path.join(cobranca.caminho, 'documentos', 'minuta-contrato.txt');
    escrever(env.FAKE_CLAUDE_ALVO, 'Minuta fictícia.\n');
    await api('POST', `/api/conversas/${tarefa.id}/mensagens`, { texto: 'Compare com o contrato do caso da Acme.' });
    const limite = Date.now() + 15000;
    while (!app.store.getEntries(tarefa.id).some((e) => e.kind === 'permission' && e.status === 'pending')) {
      if (Date.now() > limite) throw new Error('O cartão pendente não apareceu.');
      await new Promise((r) => setTimeout(r, 100));
    }

    // ---------- 01 · raiz ----------
    await ir('#/', '.card-area');
    await foto('01-raiz.png');
    await extra('x-raiz-cheia.png', { fullPage: true });
    await page.hover('.card-area >> nth=0');
    await page.waitForTimeout(400);
    await extra('x-raiz-hover.png');

    // ---------- 02 · área ----------
    await ir('#/a/trabalhista', '.card-cliente');
    await foto('02-area.png');

    // ---------- 03 · caso ----------
    await ir(`#/k/${trab.id}`, '.dossie .md');
    await foto('03-caso.png');
    await extra('x-caso-cheio.png', { fullPage: true });
    for (const aba of ['arquivos', 'prazos', 'conversas']) {
      await ir(`#/k/${trab.id}/${aba}`, '.painel > *');
      await extra(`x-caso-${aba}.png`);
    }

    // ---------- 04 · conversa ----------
    await ir(`#/k/${trab.id}/t/${tarefa.id}`, '.cartao.status-pending');
    await page.waitForTimeout(400);
    await foto('04-conversa.png');
    await extra('x-conversa-topo.png');
    await page.evaluate(() => { const c = document.querySelector('.conv-corpo'); c.scrollTop = 0; });
    await page.waitForTimeout(200);
    await extra('x-conversa-inicio.png');
    // autocompletar do @caso
    await page.fill('.caixa textarea', 'Compare com @acme');
    await page.waitForSelector('.mencoes .dlg-item', { timeout: 5000 });
    await extra('x-conversa-mencao.png');
    await page.fill('.caixa textarea', '');
    // sugestão em texto livre
    await page.fill('.caixa textarea', 'olha o caso Cobrança — Acme x Distribuidora Ypsilon');
    await page.waitForSelector('.sugestao-inclusao', { timeout: 5000 });
    await extra('x-conversa-sugestao.png');

    // ---------- 06 · configurações ----------
    await ir('#/config', '#cfg-claude');
    await page.evaluate(() => document.getElementById('cfg-claude').scrollIntoView({ block: 'start' }));
    await page.waitForTimeout(500);
    await foto('06-configuracoes.png');
    await extra('x-config-cheia.png', { fullPage: true });

    // ---------- 07 · ícone e atalho (Configurações → Atalho + prévia do ícone) ----------
    await page.waitForSelector('#cfg-atalho');
    await page.evaluate(() => document.getElementById('cfg-atalho').scrollIntoView({ block: 'start' }));
    await page.waitForTimeout(400);
    await foto('08-config-atalho.png');
    const b64 = (f) => 'data:image/png;base64,' + fs.readFileSync(path.join(__dirname, '..', f)).toString('base64');
    const ic = b64('assets/icone/png/wrapadv-256.png');
    const fav = b64('public/favicon.png');
    await page.goto('about:blank'); // fora da origem do app: a CSP do app não se aplica a esta prévia
    await page.setContent(`<!doctype html><html><head><meta charset="utf-8"><style>
      body{margin:0;font-family:'Segoe UI',system-ui,sans-serif;background:#f6f4f0;color:#2b2a28}
      .w{padding:36px 48px} h1{font:600 22px/1.2 Georgia,serif;margin:0 0 4px} p.s{margin:0 0 22px;color:#77736b;font-size:13px}
      .row{display:flex;gap:28px;align-items:stretch}
      .card{background:#fff;border-radius:14px;box-shadow:0 1px 3px #0001,0 8px 24px #0000000d;padding:20px;flex:1}
      .card h2{font-size:12px;letter-spacing:.08em;text-transform:uppercase;color:#8a857c;margin:0 0 14px}
      .tam{display:flex;gap:22px;align-items:flex-end}.tam div{text-align:center;font-size:11px;color:#8a857c}
      .dk{background:#26262a;border-radius:10px;padding:16px;display:flex;gap:22px;align-items:flex-end;margin-top:14px}
      .desk{height:250px;border-radius:12px;background:linear-gradient(135deg,#2c5d8f,#7fb0d6);position:relative;overflow:hidden}
      .desk.mac{background:linear-gradient(135deg,#e9d8c4,#b9c7d9)}
      .ico{position:absolute;left:22px;top:20px;width:92px;text-align:center;color:#fff;font-size:12px;text-shadow:0 1px 2px #000a}
      .mac .ico{color:#222;text-shadow:none}
      .ico img{width:64px;height:64px;display:block;margin:0 auto 6px}
      .tab{display:flex;align-items:center;gap:8px;background:#fff;border-radius:10px 10px 0 0;padding:9px 14px;width:220px;font-size:13px;box-shadow:0 -1px 0 #ddd inset}
      .bar{background:#dedad3;border-radius:12px;padding:10px 12px 0}
      .url{background:#fff;padding:8px 14px;border-radius:0 0 10px 10px;font:12px monospace;color:#555}
    </style></head><body><div class="w">
      <h1>Ícone do WrapAdv</h1><p class="s">Balança da justiça com o símbolo do Claude, fundo transparente. Os atalhos abaixo são uma simulação ilustrativa; o atalho real é criado por <code>node bin/atalho.js</code>.</p>
      <div class="row">
        <div class="card"><h2>Tamanhos (fundo claro e escuro)</h2>
          <div class="tam">${[16, 32, 48, 64, 128].map((n) => `<div><img src="${ic}" width="${n}" height="${n}"><br>${n}</div>`).join('')}</div>
          <div class="dk">${[16, 32, 48, 64, 128].map((n) => `<img src="${ic}" width="${n}" height="${n}">`).join('')}</div>
        </div>
        <div class="card" style="flex:.8"><h2>Aba do navegador padrão (favicon)</h2>
          <div class="bar"><div class="tab"><img src="${fav}" width="16" height="16">WrapAdv</div></div>
          <div class="url">http://127.0.0.1:3790/</div>
        </div>
      </div>
      <div class="row" style="margin-top:24px">
        <div class="card"><h2>Área de Trabalho — Windows 11 (WrapAdv.lnk)</h2><div class="desk"><div class="ico"><img src="${ic}">WrapAdv</div></div></div>
        <div class="card"><h2>Área de Trabalho — macOS (WrapAdv.app)</h2><div class="desk mac"><div class="ico"><img src="${ic}">WrapAdv</div></div></div>
      </div>
    </div></body></html>`);
    await page.waitForTimeout(300);
    await foto('07-icone.png');

    // ---------- extras de conferência ----------
    if (extras) {
      await ir('#/', '.card-area');
      await page.keyboard.press('Control+k');
      await page.waitForSelector('dialog[open] input');
      await page.fill('dialog[open] input', 'acme');
      await page.waitForTimeout(200);
      await extra('x-busca.png');
      await page.keyboard.press('Escape');
      await ir(`#/c/${fulano.id}`, '.linha-caso');
      await extra('x-cliente.png');
      await ir('#/novo', '.cartao-form');
      await extra('x-novo-1.png');
      await ir('#/catalogar', '.candidato');
      await page.click('.candidato .btn-primario');
      await extra('x-catalogar.png');
      await ir('#/a/consumidor', '.vazio');
      await extra('x-area-vazia.png');
      await page.setViewportSize({ width: 390, height: 844 });
      await ir('#/', '.card-area');
      await extra('x-raiz-mobile.png');
      await ir(`#/k/${trab.id}/t/${tarefa.id}`, '.cartao');
      await extra('x-conversa-mobile.png');
      await page.setViewportSize(VIEWPORT);
      // Tecla Tab percorre a árvore lateral
      await ir('#/', '.card-area');
      await page.focus('.arvore [role=treeitem]');
      await page.keyboard.press('ArrowDown');
      await page.keyboard.press('ArrowRight');
      await extra('x-arvore-teclado.png');
    }

    const relevantes = erros.filter((e) => !/favicon/.test(e));
    if (relevantes.length) {
      console.error('Erros no navegador:\n' + relevantes.map((e) => ` - ${e}`).join('\n'));
      process.exitCode = 1;
    } else console.log('Sem erros no console.');
  } finally {
    await fechar();
  }
}

main().catch((err) => {
  console.error(err.stack || err.message);
  process.exit(1);
});
