'use strict';
// Detecção do Claude Code: versão mínima 2.1.309 e login via `claude auth status` (plano §5.1, §8.2).
const { spawnClaude, killTree } = require('./proc');
const { VERSAO_MINIMA_CLI, versaoMaiorOuIgual } = require('./claude-args');

/** Roda o CLI com uma lista de argumentos e devolve { code, stdout, stderr }. */
function executar(bin, args, { env = process.env, timeoutMs = 15000, cwd } = {}) {
  return new Promise((resolve) => {
    let stdout = '';
    let stderr = '';
    let terminou = false;
    let child;
    const fim = (extra) => {
      if (terminou) return;
      terminou = true;
      clearTimeout(timer);
      resolve({ stdout, stderr, code: null, ...extra });
    };
    try {
      child = spawnClaude(bin, args, { cwd, env });
    } catch (err) {
      resolve({ stdout, stderr, code: null, erro: err.message });
      return;
    }
    const timer = setTimeout(() => { killTree(child); fim({ erro: 'tempo esgotado' }); }, timeoutMs);
    child.stdout.on('data', (c) => { stdout += c; });
    child.stderr.on('data', (c) => { stderr += c; });
    child.stdin.on('error', () => {});
    child.stdin.end();
    child.on('error', (err) => fim({ erro: err.message }));
    child.on('close', (code) => fim({ code }));
  });
}

function extrairVersao(texto) {
  const m = /(\d+\.\d+\.\d+)/.exec(String(texto || ''));
  return m ? m[1] : null;
}

/**
 * @returns {Promise<{encontrado: boolean, versao: string|null, versaoOk: boolean, versaoMinima: string, loggedIn: boolean|null, projectsDirectory: string|null, authMethod: string|null, erro: string|null}>}
 */
async function verificarCli(bin, { env = process.env, timeoutMs } = {}) {
  const base = { encontrado: Boolean(bin), versao: null, versaoOk: false, versaoMinima: VERSAO_MINIMA_CLI, loggedIn: null, projectsDirectory: null, authMethod: null, erro: null };
  if (!bin) return { ...base, erro: 'Claude Code não encontrado.' };
  const v = await executar(bin, ['--version'], { env, timeoutMs });
  const versao = extrairVersao(v.stdout);
  if (!versao) return { ...base, erro: v.erro || 'Não foi possível ler a versão do Claude Code.' };
  const out = { ...base, versao, versaoOk: versaoMaiorOuIgual(versao) };
  if (!out.versaoOk) return { ...out, erro: `Versão ${versao} é antiga; é preciso ${VERSAO_MINIMA_CLI} ou mais nova.` };
  const a = await executar(bin, ['auth', 'status'], { env, timeoutMs });
  let dados = null;
  try { dados = JSON.parse(a.stdout); } catch { /* texto */ }
  if (!dados || typeof dados !== 'object') return { ...out, loggedIn: false, erro: 'Não foi possível ler o estado de login.' };
  return {
    ...out, loggedIn: dados.loggedIn === true, authMethod: dados.authMethod || null,
    projectsDirectory: typeof dados.projectsDirectory === 'string' ? dados.projectsDirectory : null,
    erro: dados.loggedIn === true ? null : 'Entre na sua conta do Claude (abra o terminal e rode "claude").',
  };
}

module.exports = { executar, extrairVersao, verificarCli };
