// WrapAdv — ponte do app artefato (Claude Desktop "Install as app").
//
// Fonte única: este arquivo roda no Node (testes) e é copiado, sem mudanças,
// para dentro de artifact/wrapadv-app.html por `node scripts/build-artifact.js`.
// O teste test/artifact-desktop.test.js falha se o HTML ficar defasado.
//
// IMPORTANTE: a Anthropic NÃO publicou uma API JavaScript para artefatos
// instalados lerem arquivos ou rodarem programas. Os nomes abaixo
// (window.claudeArtifacts, window.__claudeDesktop, window.claude.use('desktop'),
// fs.readFile, fs.writeFile, childProcess.exec/spawn) vêm de teardown de
// terceiros e da imprensa. São usados só por feature-detect, nunca como
// contrato. Se nada for detectado, o app só mostra os comandos para copiar.
//
// Caminho SEM travas: aqui não há --settings, --permission-prompt-tool,
// hooks, deny do acervo nem sigilo. Também nunca há bypass de permissões.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.WrapAdvPonte = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const URL_WRAPADV = 'http://127.0.0.1:3790';
  const ARGS_CLAUDE = ['--permission-mode', 'auto'];
  const PROIBIDOS = ['--dangerously-skip-permissions', 'bypassPermissions', '--settings', '--permission-prompt-tool', '--allow-dangerously-skip-permissions'];

  const ehFn = (f) => typeof f === 'function';
  const ehObj = (o) => o !== null && (typeof o === 'object' || typeof o === 'function');

  // Uma ponte só conta se tiver ao menos uma função de verdade.
  function capacidades(ponte) {
    if (!ehObj(ponte)) return null;
    const fs = ehObj(ponte.fs) ? ponte.fs : null;
    const cp = ehObj(ponte.childProcess) ? ponte.childProcess : null;
    const cap = {
      readFile: !!(fs && ehFn(fs.readFile)),
      writeFile: !!(fs && ehFn(fs.writeFile)),
      exec: !!(cp && ehFn(cp.exec)),
      spawn: !!(cp && ehFn(cp.spawn)),
    };
    return Object.values(cap).some(Boolean) ? cap : null;
  }

  // Procura a ponte. Ordem: claudeArtifacts, __claudeDesktop,
  // claude.use('desktop') (pode devolver Promise), e por fim o próprio
  // objeto raiz se já tiver fs/childProcess. Devolve { ponte, origem, cap } ou null.
  async function detectarPonte(raiz) {
    if (!ehObj(raiz)) return null;
    const candidatas = [
      ['window.claudeArtifacts', () => raiz.claudeArtifacts],
      ['window.__claudeDesktop', () => raiz.__claudeDesktop],
      ["window.claude.use('desktop')", () => (ehObj(raiz.claude) && ehFn(raiz.claude.use) ? raiz.claude.use('desktop') : null)],
      ['objeto global com fs/childProcess', () => raiz],
    ];
    for (const [origem, pegar] of candidatas) {
      let ponte = null;
      try { ponte = await pegar(); } catch { ponte = null; }
      const cap = capacidades(ponte);
      if (cap) return { ponte, origem, cap };
    }
    return null;
  }

  // SO: a ponte pode expor process.platform; senão, o navegador.
  function detectarSO(ponte, nav) {
    const p = ponte && ponte.process && ponte.process.platform;
    if (p === 'win32' || p === 'darwin' || p === 'linux') return p;
    const s = String((nav && ((nav.userAgentData && nav.userAgentData.platform) || nav.platform || nav.userAgent)) || '').toLowerCase();
    if (s.includes('win')) return 'win32';
    if (s.includes('mac')) return 'darwin';
    return 'linux';
  }

  // ---------- caminhos e aspas ----------
  const sep = (so) => (so === 'win32' ? '\\' : '/');
  function juntar(so, ...partes) {
    const s = sep(so);
    return partes.filter((p) => p !== '' && p != null).map((p, i) => {
      let x = String(p).replace(/[\\/]+/g, s);
      if (i > 0) x = x.replace(/^[\\/]+/, '');
      return x.replace(/[\\/]+$/, '') || x;
    }).join(s);
  }
  function aspasWin(a) {
    a = String(a);
    if (a !== '' && !/[\s"&|<>^()%!,;=]/.test(a)) return a;
    return '"' + a.replace(/"/g, '""') + '"';
  }
  function aspasPosix(a) {
    a = String(a);
    if (a !== '' && /^[\w@%+=:,./-]+$/.test(a)) return a;
    return "'" + a.replace(/'/g, "'\\''") + "'";
  }
  const aspas = (so, a) => (so === 'win32' ? aspasWin(a) : aspasPosix(a));
  const linha = (so, arr) => arr.map((a) => aspas(so, a)).join(' ');

  function binClaude(cfg) { return (cfg && String(cfg.claudeBin || '').trim()) || 'claude'; }

  function semBypass(args) {
    for (const a of args) {
      for (const p of PROIBIDOS) if (String(a).includes(p)) throw new Error('Argumento proibido no app artefato: ' + p);
    }
    return args;
  }

  // ---------- comandos ----------
  // Cada comando tem: texto (para exec/copiar) e, quando faz sentido,
  // { arquivo, args, cwd } para spawn.
  const cmd = {
    verificarServidor(so) {
      const texto = so === 'win32'
        ? 'powershell -NoProfile -Command "try { (Invoke-WebRequest -UseBasicParsing -TimeoutSec 2 ' + URL_WRAPADV + '/).StatusCode } catch { exit 1 }"'
        : 'curl -s -o /dev/null -w "%{http_code}" --max-time 2 ' + URL_WRAPADV + '/';
      return { texto };
    },
    iniciarWrapAdv(so, cfg) {
      const pasta = String((cfg && cfg.pastaWrapAdv) || '').trim();
      if (!pasta) throw new Error('Configure a pasta de instalação do WrapAdv.');
      const script = juntar(so, 'bin', 'wrapadv.js');
      const args = [script, '--no-open'];
      const copiar = so === 'win32'
        ? 'cd /d ' + aspasWin(pasta) + ' && node ' + linha(so, args)
        : 'cd ' + aspasPosix(pasta) + ' && node ' + linha(so, args);
      const texto = so === 'win32'
        ? 'start "WrapAdv" /D ' + aspasWin(pasta) + ' /MIN node ' + linha(so, args)
        : 'cd ' + aspasPosix(pasta) + ' && nohup node ' + linha(so, args) + ' >/dev/null 2>&1 &';
      return { texto, copiar, arquivo: 'node', args, cwd: pasta };
    },
    abrirNavegador(so, url) {
      url = url || URL_WRAPADV;
      if (so === 'win32') return { texto: 'start "" ' + aspasWin(url) };
      if (so === 'darwin') return { texto: 'open ' + aspasPosix(url) };
      return { texto: 'xdg-open ' + aspasPosix(url) };
    },
    // Claude Code direto na pasta do caso, sem nada do WrapAdv.
    abrirClaude(so, cfg, pastaCaso) {
      if (!pastaCaso) throw new Error('Escolha a pasta do caso.');
      const bin = binClaude(cfg);
      const args = semBypass(ARGS_CLAUDE.slice());
      const copiar = so === 'win32'
        ? 'cd /d ' + aspasWin(pastaCaso) + ' && ' + linha(so, [bin, ...args])
        : 'cd ' + aspasPosix(pastaCaso) + ' && ' + linha(so, [bin, ...args]);
      let texto;
      if (so === 'win32') {
        texto = 'start "Claude Code" /D ' + aspasWin(pastaCaso) + ' cmd /k ' + linha(so, [bin, ...args]);
      } else if (so === 'darwin') {
        const dentro = copiar.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
        texto = 'osascript -e ' + aspasPosix('tell application "Terminal" to do script "' + dentro + '"') + ' -e ' + aspasPosix('tell application "Terminal" to activate');
      } else {
        texto = 'x-terminal-emulator -e sh -c ' + aspasPosix(copiar + '; exec $SHELL');
      }
      return { texto, copiar, arquivo: bin, args, cwd: pastaCaso };
    },
    listarPasta(so, pasta) {
      if (!pasta) throw new Error('Pasta vazia.');
      return { texto: so === 'win32' ? 'cmd /c dir /b /a ' + aspasWin(pasta) : 'ls -1Ap ' + aspasPosix(pasta) };
    },
  };

  // ---------- chamadas tolerantes (Promise ou callback) ----------
  function chamar(fn, ctx, args) {
    return new Promise((resolve, reject) => {
      let feito = false;
      const cb = (err, a, b) => {
        if (feito) return; feito = true;
        if (err) reject(err); else resolve(b === undefined ? a : { stdout: a, stderr: b });
      };
      let r;
      try { r = fn.apply(ctx, [...args, cb]); } catch (e) { feito = true; reject(e); return; }
      if (r && ehFn(r.then)) r.then((v) => { if (!feito) { feito = true; resolve(v); } }, (e) => { if (!feito) { feito = true; reject(e); } });
      else if (r !== undefined && fn.length <= args.length) { feito = true; resolve(r); }
      // senão, espera o callback (estilo Node: exec devolve ChildProcess e o resultado vem no callback)
    });
  }
  const texto = (v) => (v == null ? '' : typeof v === 'string' ? v : v.stdout != null ? String(v.stdout) : (v instanceof Uint8Array ? new TextDecoder().decode(v) : String(v)));

  async function executar(det, comando, cwd) {
    const cp = det.ponte.childProcess;
    const r = await chamar(cp.exec, cp, [comando.texto, cwd ? { cwd } : {}]);
    return { stdout: texto(r), stderr: r && r.stderr ? String(r.stderr) : '' };
  }

  // ---------- ações (o que a UI chama) ----------
  // Sem ponte: { executado:false, comandos:[...] } e nada roda.
  function semPonte(comandos, motivo) {
    return { executado: false, motivo: motivo || 'Ponte indisponível: instale como app e conceda acesso total.', comandos };
  }
  const podeExec = (det) => !!(det && det.cap && det.cap.exec);

  async function verificarServidor(det, so) {
    const c = cmd.verificarServidor(so);
    if (!podeExec(det)) return semPonte([c.texto]);
    try {
      const r = await executar(det, c);
      return { executado: true, rodando: /\b200\b/.test(r.stdout) };
    } catch (e) { return { executado: true, rodando: false, erro: String(e && e.message || e) }; }
  }

  async function iniciarWrapAdv(det, so, cfg) {
    const c = cmd.iniciarWrapAdv(so, cfg);
    if (!det || !(det.cap.spawn || det.cap.exec)) return semPonte([c.copiar]);
    const ja = await verificarServidor(det, so);
    if (ja.rodando) return { executado: false, jaRodando: true, comandos: [c.copiar] };
    if (det.cap.spawn) {
      const cp = det.ponte.childProcess;
      cp.spawn(c.arquivo, c.args, { cwd: c.cwd, detached: true, stdio: 'ignore', shell: so === 'win32' });
    } else {
      await executar(det, c);
    }
    return { executado: true, comandos: [c.copiar] };
  }

  async function abrirNavegador(det, so, url) {
    const c = cmd.abrirNavegador(so, url);
    if (!podeExec(det)) return semPonte([c.texto]);
    await executar(det, c);
    return { executado: true };
  }

  async function abrirClaude(det, so, cfg, pastaCaso) {
    const c = cmd.abrirClaude(so, cfg, pastaCaso);
    if (!podeExec(det)) return semPonte([c.copiar]);
    await executar(det, c, pastaCaso);
    return { executado: true, comandos: [c.copiar] };
  }

  async function listarPasta(det, so, pasta) {
    const c = cmd.listarPasta(so, pasta);
    if (!podeExec(det)) return semPonte([c.texto]);
    const r = await executar(det, c);
    const itens = r.stdout.split(/\r?\n/).map((s) => s.trim()).filter((s) => s && s !== './' && s !== '../');
    return {
      executado: true,
      itens: itens.map((n) => ({ nome: n.replace(/\/$/, ''), pasta: n.endsWith('/') })),
    };
  }

  async function lerArquivo(det, caminho) {
    if (!det || !det.cap.readFile) return semPonte([], 'A ponte não oferece fs.readFile.');
    const fs = det.ponte.fs;
    const r = await chamar(fs.readFile, fs, [caminho, { encoding: 'utf8' }]);
    return { executado: true, conteudo: texto(r) };
  }

  // Sem trava: grava em qualquer pasta, inclusive no acervo.
  async function gravarArquivo(det, caminho, conteudo) {
    if (!det || !det.cap.writeFile) return semPonte([], 'A ponte não oferece fs.writeFile.');
    const fs = det.ponte.fs;
    await chamar(fs.writeFile, fs, [caminho, String(conteudo), { encoding: 'utf8' }]);
    return { executado: true };
  }

  // Botão "Instalar como app": a API não é documentada. Só tenta se houver
  // uma função detectável; senão, devolve o passo a passo do menu.
  const PASSOS_INSTALAR = [
    'No Claude Desktop (Windows ou Mac, versão 6.28899.0 ou posterior), abra este artefato.',
    'Clique no título do artefato (ou botão direito, ou Share) e escolha "Install as app".',
    'Confirme em "Install".',
    'Ao abrir o app, quando pedir "Full access to this computer", escolha "Allow" se confiar neste código.',
  ];
  async function instalarComoApp(raiz) {
    const alvos = [raiz && raiz.claudeArtifacts, raiz && raiz.__claudeDesktop];
    for (const a of alvos) {
      if (ehObj(a) && ehFn(a.installAsApp)) {
        try { await a.installAsApp(); return { executado: true }; } catch (e) { return { executado: false, erro: String(e && e.message || e), passos: PASSOS_INSTALAR }; }
      }
    }
    return { executado: false, passos: PASSOS_INSTALAR };
  }

  function comandosParaCopiar(so, cfg, pastaCaso) {
    const out = [];
    try { out.push({ rotulo: 'Iniciar o WrapAdv (com as travas de sempre)', texto: cmd.iniciarWrapAdv(so, cfg).copiar }); } catch {}
    out.push({ rotulo: 'Abrir o WrapAdv no navegador', texto: cmd.abrirNavegador(so).texto });
    if (pastaCaso) out.push({ rotulo: 'Claude Code direto no caso (sem travas do WrapAdv)', texto: cmd.abrirClaude(so, cfg, pastaCaso).copiar });
    return out;
  }

  return {
    URL_WRAPADV, ARGS_CLAUDE, PASSOS_INSTALAR,
    capacidades, detectarPonte, detectarSO, juntar, aspasWin, aspasPosix, semBypass,
    cmd, chamar, verificarServidor, iniciarWrapAdv, abrirNavegador, abrirClaude,
    listarPasta, lerArquivo, gravarArquivo, instalarComoApp, comandosParaCopiar,
  };
});
