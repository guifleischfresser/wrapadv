'use strict';
// Ponto único dos modos de permissão (plano §5.5). Nenhum outro arquivo conhece
// nomes de modo do CLI. Não existe chave para bypass.

const MODOS = Object.freeze({
  perguntar: Object.freeze({ cli: 'manual', initEsperado: 'default', askEmPecas: true, rotulo: 'Perguntar antes de alterar' }),
  aceitarEdicoes: Object.freeze({ cli: 'acceptEdits', initEsperado: 'acceptEdits', askEmPecas: false, rotulo: 'Aceitar edições nas peças' }),
  planejar: Object.freeze({ cli: 'plan', initEsperado: 'plan', askEmPecas: true, rotulo: 'Só planejar' }),
  automatico: Object.freeze({ cli: 'auto', initEsperado: 'auto', askEmPecas: false, rotulo: 'Automático (avançado)', aviso: true }),
});

// Pedido do usuário: sessões em --permission-mode auto por padrão. A trava do acervo,
// originais, honorários e outros casos continua valendo (settings deny + hook).
const MODO_PADRAO_DE_FABRICA = 'automatico';
// O demo não segue a fábrica: é sempre "Perguntar antes de alterar".
const MODO_DO_DEMO = 'perguntar';

function modoValido(chave) {
  return typeof chave === 'string' && Object.prototype.hasOwnProperty.call(MODOS, chave);
}

/** Devolve a definição do modo ou lança erro para qualquer chave fora da tabela. */
function definicaoDoModo(chave) {
  if (!modoValido(chave)) throw new Error(`Modo de permissão desconhecido: ${String(chave)}`);
  return MODOS[chave];
}

/**
 * Resolução: caso.json (claude.modo) → config.json (modoPadrao) → fábrica.
 * Valores inválidos (adulterados) são ignorados e a resolução segue para o próximo nível.
 */
function resolverModo({ caso, config } = {}) {
  const doCaso = caso && caso.claude && caso.claude.modo;
  if (modoValido(doCaso)) return doCaso;
  const daConfig = config && config.modoPadrao;
  if (modoValido(daConfig)) return daConfig;
  return MODO_PADRAO_DE_FABRICA;
}

/** Visão para a UI (rótulos, aviso do modo automático). */
function listarModos() {
  return Object.entries(MODOS).map(([chave, m]) => ({ chave, rotulo: m.rotulo, aviso: Boolean(m.aviso) }));
}

module.exports = { MODOS, MODO_PADRAO_DE_FABRICA, MODO_DO_DEMO, modoValido, definicaoDoModo, resolverModo, listarModos };
