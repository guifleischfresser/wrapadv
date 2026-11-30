'use strict';
// Assistente jurídico (assistente-juridico-claude, o "mod"): instala hooks e skills no ~/.claude do
// advogado. Como o WrapAdv roda o CLI com `--setting-sources user`, esses hooks e skills já valem nas
// conversas do app; o WrapAdv só diz ao mod onde fica o escritório e que o layout é o dele
// (área/cliente/caso, com a fase no caso.json), pelas variáveis de ambiente da sessão.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

/** Pasta de configuração do CLI (respeita CLAUDE_CONFIG_DIR, como o próprio CLI). */
function pastaClaude(env = process.env) {
  if (env.CLAUDE_CONFIG_DIR) return env.CLAUDE_CONFIG_DIR;
  const home = env.HOME || env.USERPROFILE || os.homedir();
  return path.join(home, '.claude');
}

/** true quando o assistente jurídico está instalado (existe advogado/config.json). */
function modInstalado(env = process.env) {
  try { return fs.existsSync(path.join(pastaClaude(env), 'advogado', 'config.json')); } catch { return false; }
}

module.exports = { pastaClaude, modInstalado };
