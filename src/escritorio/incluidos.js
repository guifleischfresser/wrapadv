'use strict';
// Lista de casos incluídos na conversa (plano §5.3): sessoes/<casoId>/<tarefaId>/incluidos.json.
// Só o SERVIDOR grava, por ação do advogado (botão, @caso ou cartão). O arquivo fica fora de
// qualquer pasta acessível ao Claude (~/.wrapadv/** recebe deny).
const { writeJsonAtomic, readJson } = require('../store');

const ORIGENS = ['botao', 'mencao', 'cartao'];

function lerIncluidos(arquivo) {
  const d = readJson(arquivo, { casos: [] });
  return Array.isArray(d.casos) ? d.casos : [];
}

/** Inclui (idempotente por casoId). Devolve { lista, novo }. */
function incluirCaso(arquivo, { casoId, caminho, origem, titulo }, { agora = () => new Date().toISOString() } = {}) {
  if (!ORIGENS.includes(origem)) throw Object.assign(new Error('Origem de inclusão inválida'), { status: 400 });
  if (!casoId || !caminho) throw Object.assign(new Error('Caso inválido'), { status: 400 });
  const lista = lerIncluidos(arquivo);
  if (lista.some((c) => c.casoId === casoId)) return { lista, novo: false };
  lista.push({ casoId, caminho, titulo: titulo || null, origem, em: agora() });
  writeJsonAtomic(arquivo, { casos: lista });
  return { lista, novo: true };
}

function removerCaso(arquivo, casoId) {
  const lista = lerIncluidos(arquivo).filter((c) => c.casoId !== casoId);
  writeJsonAtomic(arquivo, { casos: lista });
  return lista;
}

module.exports = { ORIGENS, lerIncluidos, incluirCaso, removerCaso };
