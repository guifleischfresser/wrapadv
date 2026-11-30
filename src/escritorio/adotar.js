'use strict';
// "Adotar no lugar" (plano §4.3): cataloga uma pasta existente SEM mover, renomear nem criar
// subpastas. Grava apenas caso.json (e cliente.json da ficha, se o cliente ainda não existir)
// dentro das pastas que já existem. Nada de CLAUDE.md, DOSSIE etc. (isso é ação separada).
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { writeJsonAtomic, readJson } = require('../store');
const { areaValida, areaPorId } = require('./areas');
const { validarCnj } = require('./cnj');
const { FASES } = require('./criar');
const { recusarNoAcervo } = require('./acervo');

function erro(status, msg) {
  return Object.assign(new Error(msg), { status });
}

const ehDir = (p) => { try { return fs.statSync(p).isDirectory(); } catch { return false; } };

/**
 * @param {object} o
 * @param {string} o.casoDir pasta existente do caso
 * @param {string} [o.clienteDir] pasta do cliente (padrão: pasta-mãe do caso)
 * @param {string} o.area
 * @param {string} [o.clienteId] cliente já catalogado
 * @param {{tipo: 'PF'|'PJ', nome: string, documento?: string}} [o.cliente] novo cliente (ficha na própria pasta do cliente)
 * @param {{ agora?: number, acervo?: string|null }} [opts] acervo: pasta somente leitura (adotar lá é recusado)
 */
function adotarNoLugar({ casoDir, clienteDir, area, clienteId, cliente, titulo, assunto, numeroCnj, fase, parteContraria, privacidade }, { agora, acervo } = {}) {
  if (!path.isAbsolute(String(casoDir || ''))) throw erro(400, 'Use um caminho absoluto.');
  // Acervo é somente leitura: nem caso.json nem cliente.json são gravados lá.
  recusarNoAcervo(casoDir, acervo);
  recusarNoAcervo(clienteDir || path.dirname(casoDir), acervo);
  if (!ehDir(casoDir)) throw erro(400, 'A pasta do caso não existe.');
  if (!areaValida(area)) throw erro(400, `Área desconhecida: ${area}`);
  if (fs.existsSync(path.join(casoDir, 'caso.json'))) throw erro(409, 'Esta pasta já está catalogada.');
  let cnj = null;
  if (numeroCnj) {
    const v = validarCnj(numeroCnj);
    if (!v.valido) throw erro(400, `Número do processo inválido: ${v.motivo}`);
    cnj = v.numero;
  }
  const cliDir = clienteDir || path.dirname(casoDir);
  if (!ehDir(cliDir)) throw erro(400, 'A pasta do cliente não existe.');
  const fichaArq = path.join(cliDir, 'cliente.json');
  const existente = readJson(fichaArq, null);
  const escritos = [];
  let idCliente = clienteId;
  let fichaDir = null;
  if (idCliente) {
    // cliente já catalogado em outro lugar: o caso só referencia o id
    fichaDir = existente && existente.id === idCliente ? cliDir : null;
  } else if (existente && existente.id) {
    idCliente = existente.id;
    fichaDir = cliDir;
  } else if (existente && existente.clienteId) {
    idCliente = existente.clienteId;
  } else {
    if (!cliente || !['PF', 'PJ'].includes(cliente.tipo) || !String(cliente.nome || '').trim()) throw erro(400, 'Informe o cliente (tipo e nome).');
    const nome = String(cliente.nome).trim();
    idCliente = crypto.randomUUID();
    writeJsonAtomic(fichaArq, {
      versao: 1, id: idCliente, tipo: cliente.tipo, nome, nomeExibicao: nome, documento: cliente.documento || null,
      contatos: [], observacoes: '', criadoEm: (agora ? new Date(agora) : new Date()).toISOString().slice(0, 10), adotado: true,
    });
    escritos.push(fichaArq);
    fichaDir = cliDir;
  }
  const info = areaPorId(area);
  const caso = {
    versao: 1, id: crypto.randomUUID(), clienteId: idCliente, area,
    titulo: String(titulo || path.basename(casoDir)).trim(), assunto: String(assunto || '').trim(), numeroCnj: cnj,
    tribunal: null, orgao: null, sistema: null, rito: null, polo: null,
    parteContraria: Array.isArray(parteContraria) ? parteContraria : [],
    fase: FASES.includes(fase) ? fase : 'ativo', abertoEm: (agora ? new Date(agora) : new Date()).toISOString().slice(0, 10), encerradoEm: null,
    responsavel: null, etiquetas: [], consentimentoIa: { informado: false, data: null, arquivo: null },
    privacidade: { sigiloReforcado: Boolean(info.sigiloReforcado || (privacidade && privacidade.sigiloReforcado)), segredoDeJustica: Boolean(privacidade && privacidade.segredoDeJustica) },
    claude: { modo: null }, adotado: true, retencao: { descartarApos: null },
  };
  const casoArq = path.join(casoDir, 'caso.json');
  writeJsonAtomic(casoArq, caso);
  escritos.push(casoArq);
  return { caso, escritos, fichaDir };
}

module.exports = { adotarNoLugar };
