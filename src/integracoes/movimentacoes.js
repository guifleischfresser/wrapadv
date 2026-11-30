'use strict';
// Grava MOVIMENTACOES.md na pasta do caso a partir de uma consulta ao DataJud ou ao Jusbrasil.
// O arquivo é do app (o Claude lê, mas não reescreve sem cartão), e é refeito a cada consulta.
// Só entram dados processuais (classe, órgão, movimentações); partes, CPF/CNPJ e anexos não.
const fs = require('node:fs');
const path = require('node:path');

const ARQUIVO = 'MOVIMENTACOES.md';
const FONTES = {
  datajud: 'DataJud (API Pública do CNJ)',
  jusbrasil: 'Jusbrasil Soluções (API contratada)',
};

function celula(s) {
  return String(s == null ? '' : s).replace(/\|/g, '\\|').replace(/\s+/g, ' ').trim();
}

function data(s) {
  const t = String(s || '');
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2}))?/.exec(t);
  if (m) return `${m[3]}/${m[2]}/${m[1]}${m[4] ? ` ${m[4]}:${m[5]}` : ''}`;
  const c = /^(\d{4})(\d{2})(\d{2})(\d{2})?(\d{2})?/.exec(t); // dataAjuizamento do DataJud: AAAAMMDDhhmmss
  if (c) return `${c[3]}/${c[2]}/${c[1]}`;
  return t;
}

/** Texto do MOVIMENTACOES.md. */
function montarMarkdown({ fonte, numero, processos, consultadoEm = new Date() }) {
  const linhas = [
    '# Movimentações do processo',
    '',
    `Fonte: ${FONTES[fonte] || fonte} · Consultado em ${data(consultadoEm.toISOString())} (UTC) · Processo ${numero}`,
    '',
    '> Arquivo gerado pelo WrapAdv quando você clica em "Buscar movimentações". Ele é refeito a cada consulta.',
    '> Confira no sistema do tribunal antes de contar um prazo: a base pode estar atrasada.',
    '',
  ];
  if (!processos.length) {
    linhas.push('Nenhum registro encontrado para este número nesta fonte.', '');
    return linhas.join('\n');
  }
  for (const p of processos) {
    const cab = [p.tribunal, p.grau, p.classe, p.orgaoJulgador || p.vara].filter(Boolean).join(' · ');
    linhas.push(`## ${cab || 'Registro'}`, '');
    if (p.dataAjuizamento) linhas.push(`- Ajuizamento: ${data(p.dataAjuizamento)}`);
    if (p.situacao) linhas.push(`- Situação: ${p.situacao}`);
    if (p.assuntos && p.assuntos.length) linhas.push(`- Assuntos: ${p.assuntos.join('; ')}`);
    if (p.atualizadoEm) linhas.push(`- Última atualização na fonte: ${data(p.atualizadoEm)}`);
    linhas.push('', '| Data | Movimentação | Detalhes |', '| --- | --- | --- |');
    for (const m of p.movimentos) {
      const nome = m.nome || m.tipo || '';
      const det = m.complementos ? m.complementos.join('; ') : (m.texto || '');
      linhas.push(`| ${celula(data(m.data))} | ${celula(nome)} | ${celula(det).slice(0, 600)} |`);
    }
    if (!p.movimentos.length) linhas.push('| | Sem movimentações nesta fonte | |');
    linhas.push('');
  }
  return linhas.join('\n');
}

/** Grava de forma atômica na pasta do caso e devolve o caminho. */
function gravarMovimentacoes(casoDir, conteudo) {
  const destino = path.join(casoDir, ARQUIVO);
  const tmp = `${destino}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, conteudo, 'utf8');
  fs.renameSync(tmp, destino);
  return destino;
}

module.exports = { ARQUIVO, FONTES, montarMarkdown, gravarMovimentacoes };
