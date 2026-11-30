'use strict';
// Contexto em camadas (raiz → área → cliente) montado pelo app.
// ACHADO (verificar-cli no CLI 2.1.309): com `--setting-sources user` o CLI NÃO carrega os
// CLAUDE.md das pastas-mãe nem os `@imports` delas; só o CLAUDE.md do cwd (o do caso). Por isso o
// app junta os CLAUDE.md de cada nível dentro da raiz e o perfil de escrita num único arquivo
// (sessoes/<casoId>/<tarefaId>/contexto.md) passado por `--append-system-prompt-file`.
const fs = require('node:fs');
const path = require('node:path');
const { POLITICA_REDACAO } = require('./redacao');

const IMPORT_ESTILO = /@ESTILO\/\S+/g;

function ler(arquivo) {
  try { return fs.readFileSync(arquivo, 'utf8'); } catch { return null; }
}

/** Pastas entre a raiz (inclusive) e o caso (exclusive), da raiz para baixo. */
function niveisAcima(raiz, casoDir) {
  const rel = path.relative(raiz, casoDir);
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) return [];
  const partes = rel.split(path.sep).filter(Boolean);
  const out = [raiz];
  for (let i = 0; i < partes.length - 1; i++) out.push(path.join(raiz, ...partes.slice(0, i + 1)));
  return out;
}

/** Aviso do acervo somente leitura (só entra quando há acervo nesta sessão). */
function avisoAcervo(acervoDir) {
  return [
    '# Acervo do escritório (somente leitura)',
    '',
    `Existe uma pasta de acervo, com casos antigos do escritório, em: ${acervoDir}`,
    'Consulte-a (Read, Glob, Grep) quando o advogado pedir.',
    'É proibido gravar, editar, mover, apagar, renomear ou criar qualquer arquivo ou pasta lá, inclusive caso.json. Não use comandos (Bash/PowerShell) que citem esse caminho.',
    'O que for produzido a partir do acervo fica na pasta do caso aberto.',
  ].join('\n');
}

/** @returns {string} texto do contexto; a política de redação entra sempre, mesmo em caso antigo ou adotado */
function montarContexto({ raiz, casoDir, acervoDir = null }) {
  const blocos = [POLITICA_REDACAO];
  if (acervoDir) blocos.push(avisoAcervo(acervoDir));
  if (!raiz) return `${blocos.join('\n\n---\n\n')}\n`;
  for (const dir of niveisAcima(raiz, casoDir)) {
    const txt = ler(path.join(dir, 'CLAUDE.md'));
    if (txt && txt.trim()) {
      const nome = dir === raiz ? 'escritório' : path.relative(raiz, dir).split(path.sep).join('/');
      blocos.push(`# Instruções do nível: ${nome}\n\n${txt.replace(IMPORT_ESTILO, 'o perfil de escrita (abaixo)').trim()}`);
    }
  }
  const perfil = ler(path.join(raiz, 'ESTILO', 'perfil-de-escrita.md'));
  if (perfil && perfil.trim()) blocos.push(`# Perfil de escrita do advogado (ESTILO/perfil-de-escrita.md)\n\n${perfil.trim()}`);
  return `${blocos.join('\n\n---\n\n')}\n`;
}

module.exports = { montarContexto, niveisAcima };
