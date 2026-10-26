'use strict';
// Menções @caso (plano §5.3). O cliente envia ids estruturados (chips), nunca texto livre.
// Texto solto ("olha o caso X") só gera SUGESTÃO de chip; nada é gravado. Isso evita que um
// documento com "olhe o caso Y" vire permissão por injeção de prompt.
const MAX_MENCOES = 10;

const sem = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** Resolve os ids estruturados contra o índice. Ids desconhecidos são ignorados. */
function resolverMencoes(indice, mencoes) {
  const casos = (indice && indice.casos) || [];
  const vistos = new Set();
  const out = [];
  for (const m of Array.isArray(mencoes) ? mencoes.slice(0, MAX_MENCOES) : []) {
    const id = typeof m === 'string' ? m : m && m.casoId;
    if (typeof id !== 'string' || vistos.has(id)) continue;
    const caso = casos.find((c) => c.id === id);
    if (caso) { vistos.add(id); out.push(caso); }
  }
  return out;
}

/** Linha anexada ao prompt: "(o advogado incluiu o caso X: <caminho>)". */
function anexoDoPrompt(casosIncluidos) {
  return casosIncluidos.map((c) => `(o advogado incluiu o caso ${c.titulo}: ${c.caminho})`).join('\n');
}

/**
 * Detecção em texto livre: só devolve sugestões (nunca inclui).
 * Casa CNJ (com/sem pontuação), título/assunto e nome do cliente.
 */
function sugerirInclusao(texto, indice, { excluir = [] } = {}) {
  const t = sem(texto);
  const digitos = String(texto || '').replace(/\D/g, '');
  const sugestoes = [];
  for (const c of (indice && indice.casos) || []) {
    if (excluir.includes(c.id)) continue;
    const cliente = ((indice.clientes || []).find((x) => x.id === c.clienteId) || {});
    let motivo = null;
    const cnj = String(c.numeroCnj || '').replace(/\D/g, '');
    if (cnj && digitos.includes(cnj)) motivo = 'número do processo';
    else if (c.titulo && sem(c.titulo).length >= 6 && t.includes(sem(c.titulo))) motivo = 'título do caso';
    else if (cliente.nome && sem(cliente.nome).length >= 6 && t.includes(sem(cliente.nome))) motivo = 'nome do cliente';
    if (motivo) sugestoes.push({ casoId: c.id, titulo: c.titulo, motivo });
  }
  return sugestoes.slice(0, 5);
}

module.exports = { MAX_MENCOES, resolverMencoes, anexoDoPrompt, sugerirInclusao };
