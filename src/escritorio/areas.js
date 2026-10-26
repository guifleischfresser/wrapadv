'use strict';
// Áreas padrão (plano §2.1). Áreas com dados sensíveis vêm com sigiloReforcado.
const AREAS = Object.freeze([
  { id: 'trabalhista', nome: 'Trabalhista', sigiloReforcado: false },
  { id: 'civel', nome: 'Cível', sigiloReforcado: false },
  { id: 'familia-e-sucessoes', nome: 'Família e Sucessões', sigiloReforcado: true },
  { id: 'consumidor', nome: 'Consumidor', sigiloReforcado: false },
  { id: 'previdenciario', nome: 'Previdenciário', sigiloReforcado: true },
  { id: 'tributario', nome: 'Tributário', sigiloReforcado: false },
  { id: 'empresarial-e-societario', nome: 'Empresarial e Societário', sigiloReforcado: false },
  { id: 'imobiliario-e-registral', nome: 'Imobiliário e Registral', sigiloReforcado: false },
  { id: 'criminal', nome: 'Criminal', sigiloReforcado: true },
  { id: 'administrativo', nome: 'Administrativo e Licitações', sigiloReforcado: false },
  { id: 'consultivo-e-contratos', nome: 'Consultivo e Contratos', sigiloReforcado: false },
  { id: 'outros', nome: 'Outros', sigiloReforcado: false },
].map(Object.freeze));

const IDS = new Set(AREAS.map((a) => a.id));

function areaValida(id) {
  return typeof id === 'string' && IDS.has(id);
}

function areaPorId(id) {
  return AREAS.find((a) => a.id === id) || null;
}

/** Procura a área pelo id ou pelo nome (sem acentos, sem diferenciar maiúsculas). */
function areaPorNome(nome) {
  const n = String(nome || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
  return AREAS.find((a) => a.id === n || a.nome.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase() === n) || null;
}

module.exports = { AREAS, areaValida, areaPorId, areaPorNome };
