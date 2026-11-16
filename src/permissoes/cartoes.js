'use strict';
// Monta o texto e os botões dos cartões de permissão (plano §5.6). O pedido que chega ao
// servidor traz só tool_name e input, sem o motivo do hook: o texto sai do índice
// (caminho → nome do caso e do cliente).
const path = require('node:path');
const { modulo } = require('./caminhos');
const { parseMcp } = require('./politica');

const BOTAO = {
  umaVez: { id: 'uma-vez', rotulo: 'Permitir só desta vez' },
  conversa: { id: 'conversa', rotulo: 'Permitir nesta conversa' },
  nao: { id: 'nao', rotulo: 'Não' },
  aprovar: { id: 'uma-vez', rotulo: 'Aprovar o plano' },
  responder: { id: 'uma-vez', rotulo: 'Responder' },
};
const MAX_VALOR = 400;

function cortar(v) {
  const s = typeof v === 'string' ? v : JSON.stringify(v);
  return s.length > MAX_VALOR ? `${s.slice(0, MAX_VALOR)}…` : s;
}

function parametrosDe(input) {
  if (!input || typeof input !== 'object') return [];
  return Object.entries(input).filter(([, v]) => v !== undefined && v !== null && v !== '').slice(0, 12).map(([k, v]) => ({ rotulo: k, valor: cortar(v) }));
}

function relativo(caminho, base, plataforma) {
  if (!caminho || !base) return caminho || '';
  const P = modulo(plataforma);
  const rel = P.relative(base, caminho);
  return rel && !rel.startsWith('..') && !P.isAbsolute(rel) ? rel.split(P.sep).join('/') : caminho;
}

function nomeDoCaso(indice, caso) {
  if (!caso) return null;
  const cliente = ((indice && indice.clientes) || []).find((c) => c.id === caso.clienteId);
  const area = ((indice && indice.areas) || []).find((a) => a.id === caso.area);
  return {
    id: caso.id,
    titulo: caso.titulo || path.basename(caso.caminho || ''),
    cliente: cliente ? cliente.nomeExibicao || cliente.nome : null,
    area: area ? area.nome : caso.area || null,
  };
}

/**
 * @param {object} p
 * @param {string} p.toolName
 * @param {object} p.input
 * @param {object} p.cls resultado de politica.classificar
 * @param {object} p.indice índice (casos, clientes, areas)
 * @param {object} [p.casoAtual] caso aberto na conversa
 * @param {string} [p.ultimaFrase] última frase do Claude antes do pedido
 * @param {string} [p.plataforma]
 */
function montarCartao({ toolName, input, cls, indice, casoAtual, ultimaFrase, plataforma = process.platform }) {
  const tipo = cls.tipo;
  const avisos = [...(cls.avisos || [])];
  const alvo = nomeDoCaso(indice, cls.caso);
  const atual = nomeDoCaso(indice, casoAtual);
  const areaAtual = ((indice && indice.areas) || []).find((a) => casoAtual && a.id === casoAtual.area);
  const sigiloAtual = Boolean(casoAtual && (casoAtual.sigiloReforcado || casoAtual.segredoDeJustica || (areaAtual && areaAtual.sigiloReforcado)));
  const caminho = (input && (input.file_path || input.notebook_path || input.path)) || cls.caminho || '';
  const relCaso = relativo(cls.caminho || caminho, casoAtual && casoAtual.caminho, plataforma);
  const verbo = toolName === 'Write' ? 'criar ou substituir' : 'alterar';
  const cartao = {
    tipo, titulo: '', texto: '', avisos, faixaVermelha: false,
    parametros: parametrosDe(input), botoes: [BOTAO.umaVez, BOTAO.nao],
    caso: alvo, caminho: cls.caminho || null, motivo: ultimaFrase ? String(ultimaFrase).slice(0, 400) : null,
  };

  switch (tipo) {
    case 'editar-peca':
      cartao.titulo = 'Editar peça';
      cartao.texto = `O Claude quer ${verbo} ${relCaso}.`;
      break;
    case 'editar-outro':
      cartao.titulo = 'Editar fora das pastas de trabalho';
      cartao.texto = `O Claude quer ${verbo} ${relCaso}, que fica fora de pecas/, audiencias/, autos-md/, DOSSIE, HANDOFF e PRAZOS.`;
      break;
    case 'outro-caso': {
      const onde = alvo ? `o caso ${alvo.titulo}${alvo.area ? ` (${alvo.area}` : ''}${alvo.cliente ? `${alvo.area ? ', ' : ' ('}cliente ${alvo.cliente}` : ''}${alvo.area || alvo.cliente ? ')' : ''}` : 'outro local do escritório';
      cartao.titulo = cls.escrita ? 'Escrever em outro caso' : 'Abrir outro caso';
      cartao.texto = cls.escrita
        ? `O Claude quer ${verbo} um arquivo em ${onde} (${caminho}). A inclusão de casos vale só para leitura.`
        : `O Claude quer abrir ${onde} (${caminho}).`;
      if (cls.nestaConversa) cartao.botoes = [BOTAO.umaVez, BOTAO.conversa, BOTAO.nao];
      if (cls.caso && cls.caso.segredoDeJustica) cartao.faixaVermelha = true;
      if (cls.caso && cls.caso.sigiloReforcado) cartao.faixaVermelha = true;
      break;
    }
    case 'honorarios':
      cartao.titulo = 'Honorários';
      cartao.texto = `O Claude quer ler contratos ou dados de honorários${alvo ? ` do caso ${alvo.titulo}` : ''} (${caminho}). Honorários sempre pedem confirmação.`;
      cartao.faixaVermelha = sigiloAtual;
      break;
    case 'conector': {
      const m = parseMcp(toolName);
      cartao.titulo = `Conector: ${m.servicoAmigavel}`;
      cartao.texto = `O Claude quer usar o conector ${m.servicoAmigavel} → ${m.acaoAmigavel}. Dados deste caso podem sair do seu computador e ir para ${m.servicoAmigavel}.`;
      cartao.avisos.push(`Dados deste caso podem sair do seu computador e ir para ${m.servicoAmigavel}.`);
      if (cls.saida) cartao.avisos.push('Ferramenta de envio, exclusão ou compartilhamento: só é permitida uma vez por vez.');
      if (!cls.saida) cartao.botoes = [BOTAO.umaVez, BOTAO.conversa, BOTAO.nao];
      cartao.faixaVermelha = sigiloAtual;
      break;
    }
    case 'bash':
      cartao.titulo = 'Comando no computador';
      cartao.texto = `O Claude quer executar um comando: ${cortar((input && input.command) || '')}`;
      break;
    case 'web':
      cartao.titulo = 'Consulta na internet';
      cartao.texto = `O Claude quer consultar a internet: ${cortar((input && (input.url || input.query)) || '')}`;
      cartao.avisos.push('O que for enviado nesta consulta sai do seu computador.');
      cartao.faixaVermelha = sigiloAtual;
      break;
    case 'aprovar-plano':
      cartao.titulo = 'Aprovar plano';
      cartao.texto = 'O Claude terminou de planejar e quer sua aprovação para seguir.';
      cartao.botoes = [BOTAO.aprovar, BOTAO.nao];
      break;
    case 'pergunta':
      cartao.titulo = 'O Claude fez uma pergunta';
      cartao.texto = 'Responda para o Claude continuar.';
      cartao.botoes = [BOTAO.responder, BOTAO.nao];
      break;
    case 'fora-escritorio':
      cartao.titulo = 'Fora do escritório';
      cartao.texto = `O Claude quer acessar ${caminho || 'um local'} (${toolName}), que fica fora do escritório.`;
      cartao.avisos.push('Este local fica fora do escritório.');
      cartao.faixaVermelha = sigiloAtual;
      break;
    default:
      cartao.titulo = `Pedido: ${toolName}`;
      cartao.texto = `O Claude quer usar ${toolName}.`;
  }
  if (sigiloAtual && !cartao.avisos.length && ['honorarios', 'conector', 'web'].includes(tipo)) cartao.avisos.push('Este caso exige sigilo reforçado.');
  if (atual) cartao.casoAtual = atual;
  return cartao;
}

module.exports = { montarCartao, BOTAO, nomeDoCaso };
