'use strict';
// Número único do CNJ: NNNNNNN-DD.AAAA.J.TR.OOOO, com dígito verificador módulo 97 (Res. CNJ 65/2008).
const RE_FORMATADO = /^(\d{7})-(\d{2})\.(\d{4})\.(\d)\.(\d{2})\.(\d{4})$/;
const RE_DIGITOS = /^\d{20}$/;

// Segmento J (órgão do Judiciário) → áreas sugeridas, da mais provável para a menos.
const SEGMENTOS = {
  1: { nome: 'Supremo Tribunal Federal', areas: [] },
  2: { nome: 'Conselho Nacional de Justiça', areas: [] },
  3: { nome: 'Superior Tribunal de Justiça', areas: [] },
  4: { nome: 'Justiça Federal', areas: ['previdenciario', 'tributario', 'civel', 'criminal'] },
  5: { nome: 'Justiça do Trabalho', areas: ['trabalhista'] },
  6: { nome: 'Justiça Eleitoral', areas: ['outros'] },
  7: { nome: 'Justiça Militar da União', areas: ['criminal'] },
  8: { nome: 'Justiça dos Estados e do DF', areas: ['civel', 'familia-e-sucessoes', 'consumidor', 'criminal', 'empresarial-e-societario', 'imobiliario-e-registral'] },
  9: { nome: 'Justiça Militar Estadual', areas: ['criminal'] },
};

/** Dígito verificador esperado (string de 2 dígitos) a partir das partes. */
function calcularDigito({ sequencial, ano, j, tr, origem }) {
  const base = `${sequencial}${ano}${j}${tr}${origem}00`;
  let resto = 0;
  for (const ch of base) resto = (resto * 10 + Number(ch)) % 97;
  return String(98 - resto).padStart(2, '0');
}

/** Aceita com ou sem pontuação. */
function parseCnj(texto) {
  const s = String(texto || '').trim();
  let m = RE_FORMATADO.exec(s);
  if (!m && RE_DIGITOS.test(s)) m = /^(\d{7})(\d{2})(\d{4})(\d)(\d{2})(\d{4})$/.exec(s);
  if (!m) return null;
  const [, sequencial, dd, ano, j, tr, origem] = m;
  return { sequencial, dd, ano, j, tr, origem };
}

function formatarCnj(p) {
  return `${p.sequencial}-${p.dd}.${p.ano}.${p.j}.${p.tr}.${p.origem}`;
}

/**
 * @returns {{ valido: boolean, motivo?: string, numero?: string, digitoEsperado?: string, segmento?: object, areasSugeridas?: string[] }}
 */
function validarCnj(texto) {
  const p = parseCnj(texto);
  if (!p) return { valido: false, motivo: 'Formato inválido. Use NNNNNNN-DD.AAAA.J.TR.OOOO.' };
  const digitoEsperado = calcularDigito(p);
  const numero = formatarCnj(p);
  if (!SEGMENTOS[p.j]) return { valido: false, motivo: 'Segmento do Judiciário inválido.', numero };
  if (p.dd !== digitoEsperado) return { valido: false, motivo: `Dígito verificador incorreto (esperado ${digitoEsperado}).`, numero, digitoEsperado };
  return { valido: true, numero, digitoEsperado, segmento: { j: Number(p.j), ...SEGMENTOS[p.j] }, areasSugeridas: SEGMENTOS[p.j].areas, ano: p.ano };
}

module.exports = { parseCnj, formatarCnj, calcularDigito, validarCnj, SEGMENTOS };
