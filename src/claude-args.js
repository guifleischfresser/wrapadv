'use strict';
// Origem: guifleischfresser/claude-code-wrap@430b050 (src/claude-args.js), MIT. Adaptado para o WrapAdv.
// Reescrito: os argumentos do plano §5.1, com a tabela de modos como única fonte. Não há
// caminho para bypass: qualquer modo fora de MODOS lança erro.
const { definicaoDoModo } = require('./permissoes/modos');

const PERMISSION_TOOL = 'mcp__wrapadv__aprovar';
const SESSION_ID_RE = /^[A-Za-z0-9_-]{1,128}$/;
const MODELO_RE = /^[A-Za-z0-9._:[\]-]{1,80}$/;
const VERSAO_MINIMA_CLI = '2.1.309';

/**
 * Monta os argumentos do CLI. O prompt NUNCA vai no argv: é enviado por stdin.
 * Nunca inclui --strict-mcp-config (os conectores ficam disponíveis, sempre via cartão).
 * @param {object} o
 * @param {string} o.modo chave de MODOS
 * @param {string} o.sessionId UUID gerado pelo app
 * @param {boolean} o.primeiroTurno true → --session-id; false → --resume
 * @param {string} o.settingsPath settings.json da sessão
 * @param {string} o.mcpConfigPath mcp.json da sessão
 * @param {string[]} [o.addDirs] ficha do cliente e ESTILO/ (somente leitura por regra)
 * @param {string} [o.contextoPath] contexto em camadas (raiz/área/cliente + perfil): --append-system-prompt-file
 * @param {string} [o.modelo]
 */
function montarArgs({ modo, sessionId, primeiroTurno, settingsPath, mcpConfigPath, addDirs = [], modelo, contextoPath } = {}) {
  const def = definicaoDoModo(modo);
  if (!SESSION_ID_RE.test(String(sessionId || ''))) throw new Error('session_id inválido');
  if (!settingsPath || !mcpConfigPath) throw new Error('settings e mcp-config são obrigatórios');
  const args = ['-p', '--output-format', 'stream-json', '--verbose', '--include-partial-messages'];
  args.push('--permission-mode', def.cli);
  args.push('--setting-sources', 'user');
  args.push('--settings', settingsPath);
  for (const d of addDirs) if (d) args.push('--add-dir', d);
  // Com --setting-sources user o CLI não carrega os CLAUDE.md das pastas-mãe: o app injeta o contexto.
  if (contextoPath) args.push('--append-system-prompt-file', contextoPath);
  // --mcp-config é variádico; o próximo argumento começa com "--", então não há ambiguidade.
  args.push('--mcp-config', mcpConfigPath, '--permission-prompt-tool', PERMISSION_TOOL);
  if (modelo) {
    if (!MODELO_RE.test(modelo)) throw new Error('modelo inválido');
    args.push('--model', modelo);
  }
  args.push(primeiroTurno ? '--session-id' : '--resume', sessionId);
  return args;
}

/** Argumentos do modo interativo ("Abrir no terminal"): mesmos settings, setting-sources e modo. */
function montarArgsTerminal({ modo, sessionId, settingsPath, addDirs = [], retomar = false, contextoPath } = {}) {
  const def = definicaoDoModo(modo);
  const args = ['--permission-mode', def.cli, '--setting-sources', 'user', '--settings', settingsPath];
  for (const d of addDirs) if (d) args.push('--add-dir', d);
  if (contextoPath) args.push('--append-system-prompt-file', contextoPath);
  if (retomar && SESSION_ID_RE.test(String(sessionId || ''))) args.push('--resume', sessionId);
  return args;
}

/** Compara versões "2.1.309" (maior ou igual). */
function versaoMaiorOuIgual(versao, minima = VERSAO_MINIMA_CLI) {
  const a = String(versao).split('.').map(Number);
  const b = String(minima).split('.').map(Number);
  for (let i = 0; i < 3; i++) {
    const x = a[i] || 0;
    const y = b[i] || 0;
    if (x !== y) return x > y;
  }
  return true;
}

module.exports = { PERMISSION_TOOL, SESSION_ID_RE, VERSAO_MINIMA_CLI, montarArgs, montarArgsTerminal, versaoMaiorOuIgual };
