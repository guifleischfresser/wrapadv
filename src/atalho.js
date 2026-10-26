'use strict';
// Atalho do WrapAdv na Área de Trabalho: Windows (.lnk na Área de Trabalho e no Menu Iniciar),
// macOS (WrapAdv.app em ~/Applications + link na Área de Trabalho) e Linux (.desktop).
// Tudo que toca o sistema (fs, spawnSync, plataforma, pastas) é injetável para teste.
// O atalho executa bin/wrapadv-abrir.js, que abre o navegador padrão.
const fsReal = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync: spawnSyncReal } = require('node:child_process');
const { defaultDataDir, writeJsonAtomic, readJson } = require('./store');

const NOME = 'WrapAdv';
const DESCRICAO = 'WrapAdv — casos e Claude Code';
const BUNDLE_ID = 'br.adv.wrapadv';
const MARCA_DESKTOP = 'X-WrapAdv=1';
const ACOES = ['criar', 'recriar', 'remover', 'status'];
const ROTULOS = {
  desktop: 'Área de Trabalho', iniciar: 'Menu Iniciar', menu: 'Menu de aplicativos',
  app: 'Aplicativo (~/Applications)', 'atalho-desktop': 'Área de Trabalho',
};

function contexto(opts = {}) {
  const plataforma = opts.plataforma || process.platform;
  const env = opts.env || process.env;
  return {
    plataforma,
    P: plataforma === 'win32' ? path.win32 : path.posix,
    env,
    home: opts.home || os.homedir(),
    appDir: opts.appDir || path.resolve(__dirname, '..'),
    execPath: opts.execPath || process.execPath,
    fs: opts.fs || fsReal,
    spawnSync: opts.spawnSync || spawnSyncReal,
    dataDir: opts.dataDir || defaultDataDir(env),
    dryRun: Boolean(opts.dryRun),
    silencioso: Boolean(opts.silencioso),
    agora: opts.agora || (() => new Date()),
    avisos: [],
  };
}

function semControle(...valores) {
  for (const v of valores) if (/[\r\n\0]/.test(String(v))) throw new Error('Um caminho tem quebra de linha ou caractere inválido; não consigo criar o atalho.');
}

// ---------------------------------------------------------------- Windows

/** Literal entre aspas simples do PowerShell. Aspas curvas (’ ‘ ‚ ‛) também delimitam: dobramos todas. */
function psq(s) {
  return `'${String(s).replace(/['\u2018\u2019\u201A\u201B]/g, (c) => c + c)}'`;
}

/** Script PowerShell (texto) para criar, recriar, remover ou listar os .lnk. */
function scriptPowerShell(acao, { appDir, vbs, icone, node }) {
  semControle(appDir, vbs, icone, node);
  return [
    "$ErrorActionPreference = 'Stop'",
    '[Console]::OutputEncoding = [System.Text.Encoding]::UTF8',
    `$acao = ${psq(acao)}`,
    `$nome = ${psq(`${NOME}.lnk`)}`,
    `$descricao = ${psq(DESCRICAO)}`,
    `$raiz = ${psq(appDir)}`,
    `$vbs = ${psq(vbs)}`,
    `$node = ${psq(node)}`,
    `$icone = ${psq(`${icone},0`)}`,
    '$wscript = Join-Path $env:SystemRoot \'System32\\wscript.exe\'',
    // A Área de Trabalho vem do Windows (respeita OneDrive). %USERPROFILE%\Desktop só se vier vazia.
    "$desktop = [Environment]::GetFolderPath('Desktop')",
    "if (-not $desktop) { $desktop = Join-Path $env:USERPROFILE 'Desktop' }",
    "$programas = [Environment]::GetFolderPath('Programs')",
    '$pastas = @(@{ tipo = \'desktop\'; pasta = $desktop }, @{ tipo = \'iniciar\'; pasta = $programas })',
    '$ws = New-Object -ComObject WScript.Shell',
    'foreach ($p in $pastas) {',
    '  if (-not $p.pasta) { continue }',
    '  $lnk = Join-Path $p.pasta $nome',
    '  $existe = Test-Path -LiteralPath $lnk',
    '  $nosso = $false',
    '  if ($existe) { try { $nosso = ($ws.CreateShortcut($lnk).Description -eq $descricao) } catch { $nosso = $false } }',
    "  $estado = 'ausente'",
    "  if ($acao -eq 'status') {",
    "    if ($existe -and $nosso) { $estado = 'existe' } elseif ($existe) { $estado = 'nao-e-nosso' }",
    "  } elseif ($acao -eq 'remover') {",
    "    if ($existe -and $nosso) { Remove-Item -LiteralPath $lnk -Force; $estado = 'removido' } elseif ($existe) { $estado = 'nao-e-nosso' }",
    '  } else {',
    "    if ($existe -and -not $nosso) { $estado = 'nao-e-nosso' }",
    "    elseif ($existe -and $acao -eq 'criar') { $estado = 'ja-existe' }",
    '    else {',
    '      New-Item -ItemType Directory -Force -Path $p.pasta | Out-Null',
    '      $s = $ws.CreateShortcut($lnk)',
    '      $s.TargetPath = $wscript',
    '      $s.Arguments = \'"\' + $vbs + \'" "\' + $node + \'"\'',
    '      $s.WorkingDirectory = $raiz',
    '      $s.IconLocation = $icone',
    '      $s.Description = $descricao',
    '      $s.Save()',
    "      if ($existe) { $estado = 'recriado' } else { $estado = 'criado' }",
    '    }',
    '  }',
    '  Write-Output ($p.tipo + [char]9 + $lnk + [char]9 + $estado)',
    '}',
    '',
  ].join('\r\n');
}

const codificarPowerShell = (script) => Buffer.from(script, 'utf16le').toString('base64');

function executarWindows(acao, c) {
  const { P } = c;
  const vbs = P.join(c.appDir, 'assets', 'windows', 'iniciar-oculto.vbs');
  const icone = P.join(c.appDir, 'assets', 'icone', 'wrapadv.ico');
  if (!c.dryRun && acao !== 'remover' && acao !== 'status') {
    if (!c.fs.existsSync(vbs)) c.avisos.push(`Não achei ${vbs}.`);
    if (!c.fs.existsSync(icone)) c.avisos.push(`Não achei o ícone ${icone}; o atalho ficará sem ele.`);
  }
  if (c.dryRun && acao !== 'status') {
    return [{ tipo: 'desktop', caminho: null, estado: 'simulado', mensagem: `${acao === 'remover' ? 'Removeria' : 'Criaria'} ${NOME}.lnk na Área de Trabalho e no Menu Iniciar (pastas lidas do Windows).` }];
  }
  const script = scriptPowerShell(acao, { appDir: c.appDir, vbs, icone, node: c.execPath });
  const r = c.spawnSync('powershell.exe', [
    '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-EncodedCommand', codificarPowerShell(script),
  ], { encoding: 'utf8', windowsHide: true, timeout: 30000 });
  if (!r || r.error || r.status !== 0) {
    const detalhe = (r && (r.error ? r.error.message : String(r.stderr || '').trim().slice(0, 300))) || 'sem resposta';
    throw new Error(`O PowerShell não conseguiu mexer nos atalhos: ${detalhe}`);
  }
  return String(r.stdout).split(/\r?\n/).map((l) => l.split('\t')).filter((p) => p.length === 3)
    .map(([tipo, caminho, estado]) => ({ tipo, caminho, estado }));
}

// ---------------------------------------------------------------- Linux

const ESPECIAIS_EXEC = /["`$\\]/g;

/** Um argumento do Exec: sempre entre aspas, com escape da especificação (e % dobrado). */
function argExec(s) {
  semControle(s);
  return `"${String(s).replace(ESPECIAIS_EXEC, '\\$&').replace(/%/g, '%%')}"`;
}

/** Valor de chave do .desktop: a barra invertida é escapada de novo no nível do arquivo. */
const valorDesktop = (s) => String(s).replace(/\\/g, '\\\\');

function gerarDesktop({ node, appDir, icone }) {
  const exec = `${argExec(node)} ${argExec(`${appDir}/bin/wrapadv-abrir.js`)}`;
  semControle(icone);
  return [
    '[Desktop Entry]',
    'Type=Application',
    'Version=1.0',
    `Name=${NOME}`,
    'Comment=Casos e Claude Code',
    `Exec=${valorDesktop(exec)}`,
    `Icon=${valorDesktop(icone)}`,
    'Terminal=false',
    'Categories=Office;',
    MARCA_DESKTOP,
    '',
  ].join('\n');
}

function pastaDesktopLinux(c) {
  const ehDir = (p) => { try { return c.fs.statSync(p).isDirectory(); } catch { return false; } };
  const r = c.spawnSync('xdg-user-dir', ['DESKTOP'], { encoding: 'utf8', timeout: 3000 });
  const xdg = r && !r.error && r.status === 0 ? String(r.stdout).trim() : '';
  const candidatos = [];
  // Sem pasta configurada, o xdg-user-dir devolve o próprio $HOME: não serve.
  if (xdg && c.P.isAbsolute(xdg) && c.P.resolve(xdg) !== c.P.resolve(c.home)) candidatos.push(xdg);
  candidatos.push(c.P.join(c.home, 'Desktop'), c.P.join(c.home, 'Área de Trabalho'));
  return candidatos.find(ehDir) || null;
}

function alvosLinux(c) {
  const icone = c.P.join(c.appDir, 'assets', 'icone', 'png', 'wrapadv-256.png');
  const conteudo = () => gerarDesktop({ node: c.execPath, appDir: c.appDir, icone });
  const arquivo = (tipo, caminho) => ({
    tipo, caminho,
    existe: () => c.fs.existsSync(caminho),
    nosso: () => { try { return c.fs.readFileSync(caminho, 'utf8').split(/\r?\n/).includes(MARCA_DESKTOP); } catch { return false; } },
    criar: () => {
      c.fs.mkdirSync(c.P.dirname(caminho), { recursive: true });
      c.fs.writeFileSync(caminho, conteudo(), { mode: 0o755 });
      c.fs.chmodSync(caminho, 0o755);
      // Sem isso o GNOME mostra o arquivo como "não confiável" na Área de Trabalho. Erro é ignorado.
      c.spawnSync('gio', ['set', caminho, 'metadata::trusted', 'true'], { stdio: 'ignore', timeout: 5000 });
    },
    remover: () => c.fs.rmSync(caminho, { force: true }),
  });
  const alvos = [arquivo('menu', c.P.join(c.home, '.local', 'share', 'applications', 'wrapadv.desktop'))];
  const desk = pastaDesktopLinux(c);
  if (desk) alvos.push(arquivo('atalho-desktop', c.P.join(desk, 'wrapadv.desktop')));
  else c.avisos.push('Não encontrei a pasta da Área de Trabalho; o atalho fica só no menu de aplicativos.');
  if (!c.fs.existsSync(icone)) c.avisos.push(`Não achei o ícone ${icone}.`);
  return alvos;
}

// ---------------------------------------------------------------- macOS

const xml = (s) => String(s).replace(/[&<>]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[ch]));
const shq = (s) => `'${String(s).replace(/'/g, "'\\''")}'`;

function gerarInfoPlist({ versao = '0.1.0' } = {}) {
  const chaves = [
    ['CFBundleName', NOME], ['CFBundleDisplayName', NOME], ['CFBundleIdentifier', BUNDLE_ID],
    ['CFBundleExecutable', NOME], ['CFBundleIconFile', 'wrapadv'], ['CFBundlePackageType', 'APPL'],
    ['CFBundleVersion', versao], ['CFBundleShortVersionString', versao],
  ];
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">',
    '<plist version="1.0">',
    '<dict>',
    ...chaves.map(([k, v]) => `  <key>${k}</key>\n  <string>${xml(v)}</string>`),
    '  <key>LSUIElement</key>\n  <true/>',
    '  <key>NSHighResolutionCapable</key>\n  <true/>',
    '</dict>',
    '</plist>',
    '',
  ].join('\n');
}

/** Script do bundle. O PATH de quem criou o atalho é guardado: apps abertos pelo Finder têm um PATH mínimo. */
function gerarScriptMac({ node, appDir, logDir, path: pathEnv }) {
  semControle(node, appDir, logDir, pathEnv || '');
  return [
    '#!/bin/bash',
    '# Gerado pelo WrapAdv. Para refazer: node bin/atalho.js --recriar',
    ...(pathEnv ? [`export PATH=${shq(pathEnv)}`] : []),
    `LOGS=${shq(logDir)}`,
    'mkdir -p "$LOGS"',
    `${shq(node)} ${shq(`${appDir}/bin/wrapadv-abrir.js`)} >>"$LOGS/atalho.log" 2>&1 &`,
    '',
  ].join('\n');
}

function alvosMac(c) {
  const bundle = c.P.join(c.home, 'Applications', `${NOME}.app`);
  const link = c.P.join(c.home, 'Desktop', `${NOME}.app`);
  const icns = c.P.join(c.appDir, 'assets', 'icone', 'wrapadv.icns');
  const lstat = (p) => { try { return c.fs.lstatSync(p); } catch { return null; } };
  const app = {
    tipo: 'app', caminho: bundle,
    existe: () => Boolean(lstat(bundle)),
    nosso: () => {
      try { return new RegExp(`<key>CFBundleIdentifier</key>\\s*<string>${BUNDLE_ID}</string>`).test(c.fs.readFileSync(c.P.join(bundle, 'Contents', 'Info.plist'), 'utf8')); } catch { return false; }
    },
    criar: () => {
      c.fs.mkdirSync(c.P.join(bundle, 'Contents', 'MacOS'), { recursive: true });
      c.fs.mkdirSync(c.P.join(bundle, 'Contents', 'Resources'), { recursive: true });
      c.fs.writeFileSync(c.P.join(bundle, 'Contents', 'Info.plist'), gerarInfoPlist());
      const exe = c.P.join(bundle, 'Contents', 'MacOS', NOME);
      c.fs.writeFileSync(exe, gerarScriptMac({ node: c.execPath, appDir: c.appDir, logDir: c.P.join(c.dataDir, 'logs'), path: c.env.PATH }), { mode: 0o755 });
      c.fs.chmodSync(exe, 0o755);
      if (c.fs.existsSync(icns)) c.fs.copyFileSync(icns, c.P.join(bundle, 'Contents', 'Resources', 'wrapadv.icns'));
      else c.avisos.push(`Não achei o ícone ${icns}.`);
      const agora = c.agora();
      c.fs.utimesSync(bundle, agora, agora); // o Finder relê o ícone
    },
    remover: () => c.fs.rmSync(bundle, { recursive: true, force: true }),
  };
  const atalho = {
    tipo: 'atalho-desktop', caminho: link,
    existe: () => Boolean(lstat(link)),
    nosso: () => {
      const st = lstat(link);
      if (!st || !st.isSymbolicLink()) return false;
      try { return c.P.resolve(c.P.dirname(link), c.fs.readlinkSync(link)) === c.P.resolve(bundle); } catch { return false; }
    },
    criar: () => {
      c.fs.mkdirSync(c.P.dirname(link), { recursive: true });
      c.fs.symlinkSync(bundle, link);
    },
    remover: () => c.fs.rmSync(link, { force: true }),
  };
  return [app, atalho];
}

// ---------------------------------------------------------------- execução comum

function executarArquivos(acao, alvos, c) {
  return alvos.map((a) => {
    const existe = a.existe();
    const nosso = existe && a.nosso();
    const item = { tipo: a.tipo, caminho: a.caminho, estado: 'ausente' };
    if (acao === 'status') {
      item.estado = !existe ? 'ausente' : nosso ? 'existe' : 'nao-e-nosso';
    } else if (acao === 'remover') {
      if (existe && !nosso) item.estado = 'nao-e-nosso';
      else if (existe) { item.estado = 'removido'; if (!c.dryRun) a.remover(); }
    } else if (existe && !nosso) {
      item.estado = 'nao-e-nosso';
    } else if (existe && acao === 'criar') {
      item.estado = 'ja-existe';
    } else {
      item.estado = existe ? 'recriado' : 'criado';
      if (!c.dryRun) { if (existe) a.remover(); a.criar(); }
    }
    if (c.dryRun && ['criado', 'recriado', 'removido'].includes(item.estado)) item.simulado = true;
    return item;
  });
}

// Estado local do app: caminho NATIVO (não c.P, que nos testes pode ser path.win32 em outro SO).
const arquivoEstado = (c) => path.join(c.dataDir, 'atalho.json');

/**
 * Executa uma ação. `silencioso` (usado pelos lançadores) só cria se nunca houve decisão registrada:
 * quem removeu o atalho de propósito, ou apagou o ícone na mão, não o vê voltar sozinho.
 * Devolve { acao, plataforma, itens, avisos, pulado }.
 */
function executar(acao, opts = {}) {
  if (!ACOES.includes(acao)) throw new Error(`Ação desconhecida: ${acao}`);
  const c = contexto(opts);
  const estadoAtual = readJson(arquivoEstado(c), null);
  if (c.silencioso && acao === 'criar' && estadoAtual) return { acao, plataforma: c.plataforma, itens: [], avisos: [], pulado: true };

  let itens;
  if (c.plataforma === 'win32') itens = executarWindows(acao, c);
  else if (c.plataforma === 'darwin') itens = executarArquivos(acao, alvosMac(c), c);
  else itens = executarArquivos(acao, alvosLinux(c), c);

  if (!c.dryRun && acao !== 'status') {
    const falhou = itens.some((i) => i.estado === 'nao-e-nosso') && !itens.some((i) => ['criado', 'recriado', 'ja-existe', 'removido'].includes(i.estado));
    if (!falhou) {
      writeJsonAtomic(arquivoEstado(c), {
        versao: 1, plataforma: c.plataforma, atualizadoEm: c.agora().toISOString(), removido: acao === 'remover',
      });
    }
  }
  return { acao, plataforma: c.plataforma, itens, avisos: c.avisos, pulado: false };
}

const TEXTO_ESTADO = {
  criado: 'criado',
  recriado: 'refeito',
  'ja-existe': 'já existia (use --recriar para refazer)',
  removido: 'removido',
  ausente: 'não existe',
  existe: 'existe',
  'nao-e-nosso': 'existe, mas não foi criado pelo WrapAdv; deixei como está',
  simulado: 'simulação',
};

/** Linhas em português simples para o terminal. */
function formatar(r, { dryRun = false } = {}) {
  if (r.pulado) return [];
  const linhas = [];
  if (dryRun) linhas.push('Simulação: nada foi alterado.');
  for (const i of r.itens) {
    if (i.estado === 'simulado') { linhas.push(i.mensagem); continue; }
    const rotulo = ROTULOS[i.tipo] || i.tipo;
    const prefixo = i.simulado ? 'Seria ' : '';
    linhas.push(`${rotulo}: ${prefixo}${TEXTO_ESTADO[i.estado] || i.estado}${i.caminho ? ` (${i.caminho})` : ''}`);
  }
  for (const a of r.avisos) linhas.push(`Aviso: ${a}`);
  return linhas;
}

module.exports = {
  executar, formatar, scriptPowerShell, codificarPowerShell, psq, gerarDesktop, argExec, gerarInfoPlist, gerarScriptMac,
  ACOES, NOME, DESCRICAO, BUNDLE_ID, MARCA_DESKTOP,
};
