'use strict';
// Jusbrasil Soluções (API paga, antiga Digesto). Só funciona com CONTRATO do próprio escritório:
// o Jusbrasil entrega um token de API e habilita os módulos contratados. Sem isso, nada aqui roda.
// Documentação oficial: https://api.jusbrasil.com.br/docs/
//   Base:      https://op.digesto.com.br/api/
//   Auth:      Authorization: Bearer <token>
//   Consulta:  GET /api/base-judicial/tribproc/<numero>?tipo_numero=5   (5 = número no padrão CNJ)
//              exige o módulo "(API) Base judicial: buscas de partes e análises resumida".
// Limites informados na documentação: 5.000 requisições por dia e 120 por minuto (erro 429).
//
// Só usamos o que a documentação descreve. As movimentações ("movs") vêm como listas; a posição de
// cada campo segue o exemplo da documentação e é lida com cuidado (campo desconhecido fica vazio).
// As partes (com CPF/CNPJ) não são gravadas pelo WrapAdv.

const BASE_PADRAO = 'https://op.digesto.com.br';

class ErroJusbrasil extends Error {
  constructor(mensagem, { status = 424, codigo = 'jusbrasil' } = {}) {
    super(mensagem);
    this.status = status;
    this.codigo = codigo;
  }
}

function digitos(numero) {
  const d = String(numero || '').replace(/\D/g, '');
  if (d.length !== 20) throw new ErroJusbrasil('O número do processo precisa ter os 20 dígitos do padrão CNJ.', { status: 400, codigo: 'numero' });
  return d;
}

/** Número no formato com pontos e traço (NNNNNNN-DD.AAAA.J.TR.OOOO). */
function formatarCnj(d) {
  return `${d.slice(0, 7)}-${d.slice(7, 9)}.${d.slice(9, 13)}.${d[13]}.${d.slice(14, 16)}.${d.slice(16)}`;
}

/** Só https e só o host oficial ou um subdomínio do digesto/jusbrasil: o token não vai para outro lugar. */
function baseSegura(base) {
  let u;
  try { u = new URL(String(base || BASE_PADRAO)); } catch { throw new ErroJusbrasil('Endereço da API do Jusbrasil inválido.', { status: 400, codigo: 'base' }); }
  const hostOk = /(^|\.)digesto\.com\.br$/i.test(u.hostname) || /(^|\.)jusbrasil\.com\.br$/i.test(u.hostname);
  if (u.protocol !== 'https:' || !hostOk) {
    throw new ErroJusbrasil('O endereço da API do Jusbrasil precisa ser https e do próprio Jusbrasil (digesto.com.br ou jusbrasil.com.br).', { status: 400, codigo: 'base' });
  }
  return `${u.origin}`;
}

function montarRequisicao({ numero, token, base }) {
  const d = digitos(numero);
  if (!token) throw new ErroJusbrasil('Falta o token do Jusbrasil. Ele vem no contrato da API do Jusbrasil Soluções; cole em Configurações > Integrações.', { status: 400, codigo: 'sem-token' });
  return {
    url: `${baseSegura(base)}/api/base-judicial/tribproc/${encodeURIComponent(formatarCnj(d))}?tipo_numero=5`,
    init: { method: 'GET', headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' } },
  };
}

function texto(x) {
  return typeof x === 'string' ? x : (x == null ? '' : String(x));
}

/** Uma movimentação: lista [data, tipo, texto, ...] (exemplo da documentação) ou objeto. */
function normalizarMov(m) {
  if (Array.isArray(m)) return { data: texto(m[0]), tipo: texto(m[1]), texto: texto(m[2]) };
  if (m && typeof m === 'object') return { data: texto(m.data || m.date), tipo: texto(m.tipo || m.type), texto: texto(m.texto || m.text || m.conteudo) };
  return { data: '', tipo: '', texto: texto(m) };
}

/** Só o que interessa ao caso; partes (CPF/CNPJ) e anexos ficam de fora. */
function normalizarProcesso(p) {
  const s = p && typeof p === 'object' ? p : {};
  const movs = (Array.isArray(s.movs) ? s.movs : []).map(normalizarMov).filter((m) => m.data || m.texto);
  movs.sort((a, b) => (a.data < b.data ? 1 : a.data > b.data ? -1 : 0));
  return {
    numero: texto(s.numero),
    tribunal: texto(s.tribunal),
    vara: texto(s.vara),
    classe: texto(s.classeNatureza),
    situacao: texto(s.situacao),
    movimentos: movs,
  };
}

/**
 * Consulta um processo pelo número CNJ na API do Jusbrasil Soluções.
 * @returns {Promise<{processos: object[]}>}
 */
async function consultarProcesso({ numero, token, base, fetch: f = globalThis.fetch, timeoutMs = 30000 }) {
  const req = montarRequisicao({ numero, token, base });
  let resp;
  try {
    resp = await f(req.url, { ...req.init, signal: AbortSignal.timeout(timeoutMs) });
  } catch (e) {
    throw new ErroJusbrasil(`Não consegui falar com o Jusbrasil (${e && e.name === 'TimeoutError' ? 'demorou demais' : 'sem conexão'}).`, { codigo: 'rede' });
  }
  if (resp.status === 401) throw new ErroJusbrasil('O Jusbrasil recusou o token. Confira o token do seu contrato em Configurações > Integrações.', { status: 401, codigo: 'token' });
  if (resp.status === 403) throw new ErroJusbrasil('O token é válido, mas o seu contrato não tem o módulo de consulta de processos habilitado. Fale com o Jusbrasil.', { status: 403, codigo: 'contrato' });
  if (resp.status === 404) return { processos: [] };
  if (resp.status === 429) throw new ErroJusbrasil('Limite de consultas do Jusbrasil atingido. Tente de novo mais tarde.', { status: 429, codigo: 'limite' });
  if (!resp.ok) throw new ErroJusbrasil(`O Jusbrasil respondeu com erro ${resp.status}.`, { codigo: 'http' });
  let corpo;
  try { corpo = await resp.json(); } catch { throw new ErroJusbrasil('O Jusbrasil devolveu uma resposta que não consegui ler.', { codigo: 'formato' }); }
  const lista = Array.isArray(corpo) ? corpo : (corpo ? [corpo] : []);
  return { processos: lista.map(normalizarProcesso) };
}

module.exports = { BASE_PADRAO, ErroJusbrasil, formatarCnj, baseSegura, montarRequisicao, normalizarMov, normalizarProcesso, consultarProcesso };
