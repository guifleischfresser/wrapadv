'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
// Pastas de dados temporárias reais (o estado do atalho é gravado nelas); apagadas no fim.
const _tmps = [];
function tmpDados() { const d = require('node:fs').mkdtempSync(path.join(require('node:os').tmpdir(), 'wrapadv-atalho-')); _tmps.push(d); return d; }
test.after(() => { for (const d of _tmps) require('node:fs').rmSync(d, { recursive: true, force: true }); });
const { tmpDir } = require('./helpers');
const A = require('../src/atalho');

const RAIZ_APP = path.resolve(__dirname, '..');
const naoWindows = process.platform === 'win32' ? { skip: 'usa links simbólicos e chmod' } : {};

/** Lê o Exec como o desktop-file-spec manda: desfaz o escape do arquivo e separa os argumentos entre aspas. */
function lerExec(linha) {
  const valor = linha.replace(/^Exec=/, '').replace(/\\\\/g, '\\');
  const args = [];
  let i = 0;
  while (i < valor.length) {
    if (valor[i] === ' ') { i++; continue; }
    assert.equal(valor[i], '"', `argumento sem aspas em: ${valor}`);
    i++;
    let atual = '';
    while (valor[i] !== '"') {
      if (valor[i] === '\\') i++;
      atual += valor[i++];
    }
    i++;
    args.push(atual.replace(/%%/g, '%'));
  }
  return args;
}

function decodificar(argsPs) {
  const idx = argsPs.indexOf('-EncodedCommand');
  assert.ok(idx > 0);
  return Buffer.from(argsPs[idx + 1], 'base64').toString('utf16le');
}

/** Lê um literal 'x' do PowerShell (aspas simples e curvas dobradas). */
function literalPs(script, variavel) {
  const m = new RegExp(`^\\$${variavel} = '((?:[^'\\u2018\\u2019\\u201A\\u201B]|(['\\u2018\\u2019\\u201A\\u201B])\\2)*)'`, 'm').exec(script);
  assert.ok(m, `sem $${variavel}`);
  return m[1].replace(/(['\u2018\u2019\u201A\u201B])\1/g, '$1');
}

// ---------------------------------------------------------------- Linux

test('.desktop: campos, Exec com escape e Icon apontando para o PNG que existe', () => {
  const icone = path.join(RAIZ_APP, 'assets', 'icone', 'png', 'wrapadv-256.png');
  assert.ok(fs.existsSync(icone));
  // O .desktop só existe no Linux: o conteúdo é conferido com um caminho POSIX (no Windows o
  // caminho real teria "\\", que a especificação do .desktop escapa).
  const iconePosix = '/opt/wrapadv/assets/icone/png/wrapadv-256.png';
  const txt = A.gerarDesktop({ node: '/usr/bin/node', appDir: RAIZ_APP, icone: iconePosix });
  const linhas = txt.split('\n');
  for (const l of ['[Desktop Entry]', 'Type=Application', 'Name=WrapAdv', 'Terminal=false', 'Categories=Office;', A.MARCA_DESKTOP, `Icon=${iconePosix}`]) assert.ok(linhas.includes(l), l);
  assert.deepEqual(lerExec(linhas.find((l) => l.startsWith('Exec='))), ['/usr/bin/node', `${RAIZ_APP}/bin/wrapadv-abrir.js`]);
});

test('.desktop: espaço, aspas, $, crase, barra e % no caminho voltam iguais depois do escape', () => {
  const estranho = '/home/joão d\'ávila/App "x" $HOME `id` 100% \\b';
  const txt = A.gerarDesktop({ node: '/opt/node 20/bin/node', appDir: estranho, icone: '/i.png' });
  const exec = lerExec(txt.split('\n').find((l) => l.startsWith('Exec=')));
  assert.deepEqual(exec, ['/opt/node 20/bin/node', `${estranho}/bin/wrapadv-abrir.js`]);
  assert.throws(() => A.argExec('a\nb'), /quebra de linha/);
});

test('Linux: cria no menu e na Área de Trabalho, é idempotente e remove só o que é nosso', naoWindows, (t) => {
  const home = tmpDir(t);
  fs.mkdirSync(path.join(home, 'Desktop'));
  const dataDir = path.join(home, 'dados');
  const chamadas = [];
  const spawnSync = (cmd, args) => { chamadas.push([cmd, ...args]); return cmd === 'xdg-user-dir' ? { status: 0, stdout: `${path.join(home, 'Desktop')}\n` } : { status: 0 }; };
  const opts = { plataforma: 'linux', home, dataDir, spawnSync, execPath: '/usr/bin/node', appDir: RAIZ_APP, env: {} };

  const r1 = A.executar('criar', opts);
  assert.deepEqual(r1.itens.map((i) => i.estado), ['criado', 'criado']);
  const menu = path.join(home, '.local', 'share', 'applications', 'wrapadv.desktop');
  const desk = path.join(home, 'Desktop', 'wrapadv.desktop');
  assert.ok(fs.existsSync(menu) && fs.existsSync(desk));
  assert.equal(fs.statSync(desk).mode & 0o111, 0o111);
  assert.ok(chamadas.some((c) => c[0] === 'gio' && c.includes('metadata::trusted') && c.includes(desk)));
  assert.equal(JSON.parse(fs.readFileSync(path.join(dataDir, 'atalho.json'), 'utf8')).removido, false);

  assert.deepEqual(A.executar('criar', opts).itens.map((i) => i.estado), ['ja-existe', 'ja-existe']);
  assert.deepEqual(A.executar('recriar', opts).itens.map((i) => i.estado), ['recriado', 'recriado']);

  // arquivo de outra pessoa com o mesmo nome: nunca é apagado nem sobrescrito
  fs.writeFileSync(desk, '[Desktop Entry]\nName=Outro\n');
  assert.equal(A.executar('recriar', opts).itens[1].estado, 'nao-e-nosso');
  assert.equal(A.executar('remover', opts).itens[1].estado, 'nao-e-nosso');
  assert.match(fs.readFileSync(desk, 'utf8'), /Outro/);
  assert.ok(!fs.existsSync(menu));
  assert.equal(JSON.parse(fs.readFileSync(path.join(dataDir, 'atalho.json'), 'utf8')).removido, true);
  assert.deepEqual(A.executar('status', opts).itens.map((i) => i.estado), ['ausente', 'nao-e-nosso']);
});

test('--dry-run não grava nada e --silencioso respeita a decisão anterior', naoWindows, (t) => {
  const home = tmpDir(t);
  const dataDir = path.join(home, 'dados');
  const opts = { plataforma: 'linux', home, dataDir, spawnSync: () => ({ status: 1 }), appDir: RAIZ_APP, env: {} };
  const seco = A.executar('criar', { ...opts, dryRun: true });
  assert.equal(seco.itens[0].simulado, true);
  assert.ok(A.formatar(seco, { dryRun: true })[0].startsWith('Simulação'));
  assert.ok(!fs.existsSync(path.join(home, '.local')) && !fs.existsSync(dataDir));

  assert.equal(A.executar('criar', { ...opts, silencioso: true }).pulado, false); // primeira vez
  A.executar('remover', opts);
  const de_novo = A.executar('criar', { ...opts, silencioso: true });
  assert.equal(de_novo.pulado, true); // removeu de propósito: não volta
  assert.ok(!fs.existsSync(path.join(home, '.local', 'share', 'applications', 'wrapadv.desktop')));
  assert.equal(A.executar('recriar', opts).itens[0].estado, 'criado'); // --recriar força
});

// ---------------------------------------------------------------- macOS

test('Info.plist: chaves exigidas, ícone "wrapadv" e XML válido', () => {
  const plist = A.gerarInfoPlist();
  const valor = (k) => new RegExp(`<key>${k}</key>\\s*<string>([^<]*)</string>`).exec(plist)[1];
  assert.equal(valor('CFBundleName'), 'WrapAdv');
  assert.equal(valor('CFBundleIdentifier'), 'br.adv.wrapadv');
  assert.equal(valor('CFBundleExecutable'), 'WrapAdv');
  assert.equal(valor('CFBundleIconFile'), 'wrapadv');
  assert.equal(valor('CFBundlePackageType'), 'APPL');
  assert.match(plist, /<key>LSUIElement<\/key>\s*<true\/>/);
  assert.ok(plist.startsWith('<?xml') && plist.includes('<plist version="1.0">') && plist.trim().endsWith('</plist>'));
});

test('script do .app: aspas simples escapadas, node absoluto, segundo plano e log', () => {
  const s = A.gerarScriptMac({ node: '/usr/local/bin/node', appDir: "/Users/João D'Ávila/WrapAdv app", logDir: '/Users/x/.wrapadv/logs', path: '/opt/homebrew/bin:/usr/bin' });
  assert.ok(s.startsWith('#!/bin/bash\n'));
  assert.ok(s.includes("'/usr/local/bin/node' '/Users/João D'\\''Ávila/WrapAdv app/bin/wrapadv-abrir.js' >>\"$LOGS/atalho.log\" 2>&1 &"));
  assert.ok(s.includes("export PATH='/opt/homebrew/bin:/usr/bin'"));
});

test('macOS: gera o .app com ícone copiado, link na Área de Trabalho e remove só o que é nosso', naoWindows, (t) => {
  const home = tmpDir(t);
  fs.mkdirSync(path.join(home, 'Desktop'));
  const opts = { plataforma: 'darwin', home, dataDir: path.join(home, 'dados'), execPath: '/usr/local/bin/node', appDir: RAIZ_APP, env: { PATH: '/usr/bin' } };
  assert.deepEqual(A.executar('criar', opts).itens.map((i) => i.estado), ['criado', 'criado']);
  const app = path.join(home, 'Applications', 'WrapAdv.app');
  const link = path.join(home, 'Desktop', 'WrapAdv.app');
  assert.deepEqual(fs.readFileSync(path.join(app, 'Contents', 'Resources', 'wrapadv.icns')), fs.readFileSync(path.join(RAIZ_APP, 'assets', 'icone', 'wrapadv.icns')));
  assert.equal(fs.statSync(path.join(app, 'Contents', 'MacOS', 'WrapAdv')).mode & 0o111, 0o111);
  assert.match(fs.readFileSync(path.join(app, 'Contents', 'Info.plist'), 'utf8'), /br\.adv\.wrapadv/);
  assert.ok(fs.lstatSync(link).isSymbolicLink());
  assert.deepEqual(A.executar('criar', opts).itens.map((i) => i.estado), ['ja-existe', 'ja-existe']);
  assert.deepEqual(A.executar('recriar', opts).itens.map((i) => i.estado), ['recriado', 'recriado']);
  assert.deepEqual(A.executar('remover', opts).itens.map((i) => i.estado), ['removido', 'removido']);
  assert.ok(!fs.existsSync(app) && !fs.existsSync(link));

  // um WrapAdv.app de outro programa e uma pasta com o nome do link não são tocados
  fs.mkdirSync(path.join(app, 'Contents'), { recursive: true });
  fs.writeFileSync(path.join(app, 'Contents', 'Info.plist'), '<key>CFBundleIdentifier</key><string>com.outro.app</string>');
  fs.mkdirSync(link);
  assert.deepEqual(A.executar('remover', opts).itens.map((i) => i.estado), ['nao-e-nosso', 'nao-e-nosso']);
  assert.deepEqual(A.executar('recriar', opts).itens.map((i) => i.estado), ['nao-e-nosso', 'nao-e-nosso']);
  assert.ok(fs.existsSync(app) && fs.existsSync(link));
});

// ---------------------------------------------------------------- Windows

test('PowerShell: usa GetFolderPath Desktop e Programs, IconLocation com o .ico que existe e vbs oculto', () => {
  const ico = path.join(RAIZ_APP, 'assets', 'icone', 'wrapadv.ico');
  assert.ok(fs.existsSync(ico));
  assert.ok(fs.existsSync(path.join(RAIZ_APP, 'assets', 'windows', 'iniciar-oculto.vbs')));
  let recebido;
  const spawnSync = (cmd, args, o) => { recebido = { cmd, args, o }; return { status: 0, stdout: 'desktop\tC:\\U\\Desktop\\WrapAdv.lnk\tcriado\r\niniciar\tC:\\U\\Programs\\WrapAdv.lnk\tcriado\r\n' }; };
  const r = A.executar('criar', { plataforma: 'win32', appDir: RAIZ_APP, execPath: 'C:\\Program Files\\nodejs\\node.exe', spawnSync, dataDir: tmpDados(), dryRun: false, fs: { existsSync: () => true }, home: 'C:\\U', env: {} });
  assert.deepEqual(r.itens.map((i) => [i.tipo, i.estado]), [['desktop', 'criado'], ['iniciar', 'criado']]);
  assert.equal(recebido.cmd, 'powershell.exe');
  assert.equal(recebido.o.windowsHide, true);
  for (const f of ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass']) assert.ok(recebido.args.includes(f));
  const s = decodificar(recebido.args);
  assert.match(s, /\[Environment\]::GetFolderPath\('Desktop'\)/);
  assert.match(s, /\[Environment\]::GetFolderPath\('Programs'\)/);
  assert.match(s, /\$s\.IconLocation = \$icone/);
  assert.match(literalPs(s, 'icone'), /assets.icone.wrapadv\.ico,0$/);
  assert.equal(literalPs(s, 'descricao'), 'WrapAdv — casos e Claude Code');
  assert.equal(literalPs(s, 'nome'), 'WrapAdv.lnk');
  assert.match(s, /wscript\.exe/);
  assert.match(s, /\$s\.WorkingDirectory = \$raiz/);
  assert.match(literalPs(s, 'vbs'), /iniciar-oculto\.vbs$/);
});

test('PowerShell: caminhos com espaço, acento, apóstrofo e aspas curvas sobrevivem ao -EncodedCommand', () => {
  const appDir = "C:\\Users\\João D'Ávila\\OneDrive - Escritório\\Apps ’WrapAdv’ ‘2’";
  const node = "C:\\Arquivos de Programas\\node js\\node.exe";
  const chamadas = [];
  const spawnSync = (cmd, args) => { chamadas.push(args); return { status: 0, stdout: '' }; };
  A.executar('recriar', { plataforma: 'win32', appDir, execPath: node, spawnSync, dryRun: false, fs: { existsSync: () => true }, dataDir: tmpDados(), env: {} });
  const s = decodificar(chamadas[0]);
  assert.equal(literalPs(s, 'raiz'), appDir);
  assert.equal(literalPs(s, 'node'), node);
  assert.equal(literalPs(s, 'icone'), `${appDir}\\assets\\icone\\wrapadv.ico,0`);
  assert.equal(literalPs(s, 'vbs'), `${appDir}\\assets\\windows\\iniciar-oculto.vbs`);
  assert.match(literalPs(s, 'acao'), /^recriar$/);
  // nenhum caminho foi montado na mão a partir de %USERPROFILE% além do fallback
  assert.equal((s.match(/USERPROFILE/g) || []).length, 1);
  assert.throws(() => A.scriptPowerShell('criar', { appDir: 'C:\\a\nb', vbs: 'v', icone: 'i', node: 'n' }), /quebra de linha/);
});

test('PowerShell: remover e status passam a ação; falha do PowerShell vira erro claro; dry-run não chama nada', () => {
  const dataDir = tmpDados();
  const base = { plataforma: 'win32', appDir: 'C:\\App', execPath: 'C:\\n\\node.exe', fs: { existsSync: () => true }, dataDir, env: {} };
  const vistos = [];
  const ok = (cmd, args) => { vistos.push(literalPs(decodificar(args), 'acao')); return { status: 0, stdout: 'desktop\tC:\\D\\WrapAdv.lnk\texiste\n' }; };
  assert.equal(A.executar('status', { ...base, spawnSync: ok }).itens[0].estado, 'existe');
  assert.deepEqual(vistos, ['status']);
  assert.throws(() => A.executar('status', { ...base, spawnSync: () => ({ status: 1, stderr: 'boom' }) }), /PowerShell.*boom/);
  assert.throws(() => A.executar('status', { ...base, spawnSync: () => ({ error: new Error('ENOENT') }) }), /PowerShell.*ENOENT/);
  const seco = A.executar('criar', { ...base, dryRun: true, spawnSync: () => { throw new Error('não deveria chamar'); } });
  assert.match(seco.itens[0].mensagem, /Criaria WrapAdv\.lnk na Área de Trabalho e no Menu Iniciar/);
});

test('iniciar-oculto.vbs: janela oculta (0), sem esperar, node recebido por argumento', () => {
  const vbs = fs.readFileSync(path.join(RAIZ_APP, 'assets', 'windows', 'iniciar-oculto.vbs'), 'utf8');
  assert.match(vbs, /\.Run cmd, 0, False/);
  assert.match(vbs, /wrapadv-abrir\.js/);
  assert.match(vbs, /WScript\.Arguments\(0\)/);
  assert.ok([...vbs].every((ch) => ch.charCodeAt(0) < 128), 'vbs deve ser ASCII (wscript lê na página de código local)');
});
