'use strict';
// DataJud: API Pública do CNJ (metadados e movimentações dos processos dos tribunais).
// Documentação: https://datajud-wiki.cnj.jus.br/api-publica/
//   POST https://api-publica.datajud.cnj.jus.br/api_publica_<tribunal>/_search
//   Authorization: APIKey <chave pública>
// A chave pública é divulgada pelo CNJ na página "Acesso" da wiki e pode ser trocada a qualquer
// momento; por isso ela NUNCA fica no código: vem da tela de Integrações ou de WRAPADV_DATAJUD_KEY.
//
// Quem chama é o servidor do WrapAdv, quando o advogado aperta o botão. O Claude não faz esta
// consulta (a política nega WebFetch com número de processo).

const BASE_PADRAO = 'https://api-publica.datajud.cnj.jus.br';

// Justiça estadual (J = 8): código TR do número CNJ (Res. CNJ 65/2008), em ordem alfabética de UF.
const UF_POR_TR = [
  null, 'ac', 'al', 'ap', 'am', 'ba', 'ce', 'df', 'es', 'go', 'ma', 'mt', 'ms', 'mg', 'pa',
  'pb', 'pr', 'pe', 'pi', 'rj', 'rn', 'rs', 'ro', 'rr', 'sc', 'se', 'sp', 'to',
];

class ErroDatajud extends Error {
  constructor(mensagem, { status = 424, codigo = 'datajud' } = {}) {
    super(mensagem);
    this.status = status;
    this.codigo = codigo;
  }
}

/** Só os 20 dígitos do número CNJ (NNNNNNN-DD.AAAA.J.TR.OOOO). */
function digitosCnj(numero) {
  const d = String(numero || '').replace(/\D/g, '');
  if (d.length !== 20) throw new ErroDatajud('O número do processo precisa ter os 20 dígitos do padrão CNJ.', { status: 400, codigo: 'numero' });
  return d;
}

/**
 * Descobre o "alias" do tribunal no DataJud pelo próprio número (segmento J e tribunal TR).
 * Devolve null quando o número não diz o tribunal com segurança (ex.: STF, que não está no DataJud).
 */
function aliasDoNumero(numero) {
  const d = digitosCnj(numero);
  const j = d[13];
  const tr = Number(d.slice(14, 16));
  switch (j) {
    case '3': return 'stj';
    case '4': return tr >= 1 && tr <= 6 ? `trf${tr}` : null;
    case '5': return tr === 0 ? 'tst' : (tr >= 1 && tr <= 24 ? `trt${tr}` : null);
    case '6': return tr === 0 ? 'tse' : (UF_POR_TR[tr] ? `tre-${UF_POR_TR[tr]}` : null);
    case '7': return 'stm';
    case '8': {
      const uf = UF_POR_TR[tr];
      if (!uf) return null;
      return uf === 'df' ? 'tjdft' : `tj${uf}`;
    }
    case '9': return { 13: 'tjmmg', 21: 'tjmrs', 26: 'tjmsp' }[tr] || null;
    default: return null;
  }
}

const RE_ALIAS = /^[a-z0-9-]{2,12}$/;

/** Monta a requisição (sem enviar). Útil para teste e para mostrar o que sai da máquina. */
function montarRequisicao({ numero, alias, chave, base = BASE_PADRAO, tamanho = 10 }) {
  const d = digitosCnj(numero);
  const tribunal = String(alias || aliasDoNumero(d) || '').toLowerCase();
  if (!RE_ALIAS.test(tribunal)) {
    throw new ErroDatajud('Não consegui descobrir o tribunal pelo número. Informe o tribunal (ex.: tjpr, trf4, trt9).', { status: 400, codigo: 'tribunal' });
  }
  if (!chave) throw new ErroDatajud('Falta a chave pública do DataJud. Cole a chave em Configurações > Integrações.', { status: 400, codigo: 'sem-chave' });
  return {
    url: `${String(base).replace(/\/+$/, '')}/api_publica_${tribunal}/_search`,
    tribunal,
    init: {
      method: 'POST',
      headers: { Authorization: `APIKey ${chave}`, 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ size: tamanho, query: { match: { numeroProcesso: d } } }),
    },
  };
}

function texto(x) {
  return typeof x === 'string' ? x : (x == null ? '' : String(x));
}

/** Converte um hit (_source) do DataJud no formato do WrapAdv. */
function normalizarProcesso(src) {
  const s = src && typeof src === 'object' ? src : {};
  const movs = (Array.isArray(s.movimentos) ? s.movimentos : []).map((m) => ({
    data: texto(m && m.dataHora),
    codigo: m && m.codigo != null ? m.codigo : null,
    nome: texto(m && m.nome),
    complementos: (Array.isArray(m && m.complementosTabelados) ? m.complementosTabelados : [])
      .map((c) => [c && c.nome, c && c.descricao].filter(Boolean).join(': '))
      .filter(Boolean),
  }));
  movs.sort((a, b) => (a.data < b.data ? 1 : a.data > b.data ? -1 : 0));
  return {
    numero: texto(s.numeroProcesso),
    tribunal: texto(s.tribunal),
    grau: texto(s.grau),
    classe: texto(s.classe && s.classe.nome),
    orgaoJulgador: texto(s.orgaoJulgador && s.orgaoJulgador.nome),
    dataAjuizamento: texto(s.dataAjuizamento),
    assuntos: (Array.isArray(s.assuntos) ? s.assuntos : []).map((a) => texto(a && a.nome)).filter(Boolean),
    atualizadoEm: texto(s.dataHoraUltimaAtualizacao),
    movimentos: movs,
  };
}

/**
 * Consulta o processo no DataJud. Um mesmo número pode voltar mais de uma vez (um registro por grau).
 * @param {{numero: string, alias?: string, chave: string, base?: string, fetch?: Function, timeoutMs?: number}} op
 * @returns {Promise<{tribunal: string, processos: object[]}>}
 */
async function consultarProcesso({ numero, alias, chave, base, fetch: f = globalThis.fetch, timeoutMs = 20000 }) {
  const req = montarRequisicao({ numero, alias, chave, base });
  let resp;
  try {
    resp = await f(req.url, { ...req.init, signal: AbortSignal.timeout(timeoutMs) });
  } catch (e) {
    throw new ErroDatajud(`Não consegui falar com o DataJud (${e && e.name === 'TimeoutError' ? 'demorou demais' : 'sem conexão'}).`, { codigo: 'rede' });
  }
  if (resp.status === 401 || resp.status === 403) {
    throw new ErroDatajud('O DataJud recusou a chave. O CNJ pode ter trocado a chave pública: copie a atual na wiki do DataJud e cole em Configurações > Integrações.', { status: 401, codigo: 'chave' });
  }
  if (resp.status === 404) throw new ErroDatajud(`O DataJud não conhece o tribunal "${req.tribunal}".`, { status: 400, codigo: 'tribunal' });
  if (resp.status === 429) throw new ErroDatajud('O DataJud pediu para esperar um pouco antes de consultar de novo.', { status: 429, codigo: 'limite' });
  if (!resp.ok) throw new ErroDatajud(`O DataJud respondeu com erro ${resp.status}.`, { codigo: 'http' });
  let corpo;
  try { corpo = await resp.json(); } catch { throw new ErroDatajud('O DataJud devolveu uma resposta que não consegui ler.', { codigo: 'formato' }); }
  const hits = corpo && corpo.hits && Array.isArray(corpo.hits.hits) ? corpo.hits.hits : [];
  return { tribunal: req.tribunal, processos: hits.map((h) => normalizarProcesso(h && h._source)) };
}

/**
 * Confere se a chave funciona com uma busca vazia (size 0) num tribunal conhecido; não envia número de processo.
 * @returns {Promise<{ok: true}>}
 */
async function testarChave({ chave, base = BASE_PADRAO, fetch: f = globalThis.fetch, timeoutMs = 15000 }) {
  if (!chave) throw new ErroDatajud('Falta a chave pública do DataJud.', { status: 400, codigo: 'sem-chave' });
  let resp;
  try {
    resp = await f(`${String(base).replace(/\/+$/, '')}/api_publica_stj/_search`, {
      method: 'POST',
      headers: { Authorization: `APIKey ${chave}`, 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ size: 0, query: { match_all: {} } }),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch {
    throw new ErroDatajud('Não consegui falar com o DataJud.', { codigo: 'rede' });
  }
  if (resp.status === 401 || resp.status === 403) throw new ErroDatajud('O DataJud recusou a chave. Copie a chave pública atual na wiki do DataJud.', { status: 401, codigo: 'chave' });
  if (!resp.ok) throw new ErroDatajud(`O DataJud respondeu com erro ${resp.status}.`, { codigo: 'http' });
  return { ok: true };
}

module.exports = { testarChave, BASE_PADRAO, ErroDatajud, digitosCnj, aliasDoNumero, montarRequisicao, normalizarProcesso, consultarProcesso };
