/* Tela do modo demo: ligar e desligar, escolher a pasta raiz e ver as subpastas como casos fictícios. */
(function () {
  'use strict';
  var WA = window.WA;
  var el = WA.el;
  var T = WA.telas = WA.telas || {};

  var EXEMPLO_WINDOWS = 'C:\\Users\\voce\\Documentos\\WrapAdv-demo';
  var AVISO_LEITURA = 'O WrapAdv só lê os nomes das subpastas imediatas desta pasta. Ele não abre seus arquivos, não grava nada nela e não envia nomes nem caminhos a nenhum serviço.';

  function redesenhar(view) {
    return WA.recarregar().then(function () { WA.limpar(view); return T.demo(view); });
  }

  function trocarDemo(ligar, view) {
    return WA.put('/api/demo', { ativo: ligar }).then(function () {
      if (ligar) return redesenhar(view);
      return WA.recarregar().then(function () { WA.ir('#/'); });
    }).catch(WA.erro);
  }

  function telaDesligado(view) {
    var p = el('div', 'pagina');
    view.appendChild(p);
    var v = el('div', 'vazio entra');
    v.appendChild(WA.ilustracao('pasta-laco', 'Pasta fechada com um laço'));
    v.appendChild(el('h2', { text: 'Testar sem ser advogado' }));
    v.appendChild(el('p', { text: 'No modo demo você escolhe uma pasta do computador e as subpastas dela aparecem como casos fictícios. ' + AVISO_LEITURA }));
    v.appendChild(WA.botao('Ligar o modo demo', 'btn-primario btn-grande', function () { trocarDemo(true, view); }));
    p.appendChild(v);
  }

  function formularioRaiz(view, demo) {
    var form = el('section', 'demo-raiz entra');
    form.appendChild(el('label', { class: 'rotulo-campo', for: 'demo-caminho', text: demo.raiz ? 'Pasta raiz do demo' : 'Escolha a pasta raiz do demo' }));
    var linha = el('div', 'demo-raiz-linha');
    var campo = el('input', { class: 'campo mono', id: 'demo-caminho', value: demo.raiz || '', placeholder: EXEMPLO_WINDOWS, autocomplete: 'off', spellcheck: 'false', 'aria-describedby': 'demo-dica' });
    var erro = el('p', { class: 'form-erro', role: 'alert' });
    var salvar = WA.botao(demo.raiz ? 'Trocar a pasta' : 'Usar esta pasta', 'btn-primario', function () {
      erro.textContent = '';
      salvar.disabled = true;
      WA.post('/api/demo/raiz', { caminho: campo.value }).then(function () {
        WA.toast('Pasta lida. Nada foi alterado.');
        return redesenhar(view);
      }).catch(function (err) {
        salvar.disabled = false;
        erro.textContent = err.message;
        campo.focus();
      });
    });
    linha.appendChild(campo);
    linha.appendChild(salvar);
    form.appendChild(linha);
    form.appendChild(el('p', { class: 'dica', id: 'demo-dica', text: 'Cole o caminho completo. No Windows, por exemplo: ' + EXEMPLO_WINDOWS }));
    form.appendChild(erro);
    return form;
  }

  function avisos(p, demo) {
    function poe(tipo, titulo, texto) { p.appendChild(WA.faixa(tipo, titulo, texto)); }
    if (demo.erro) poe('vermelho', 'Não foi possível ler a pasta', demo.erro.mensagem);
    if (demo.nuvem && demo.nuvem.emNuvem) poe('amarelo', 'Pasta na nuvem (' + demo.nuvem.servico + ')', 'O WrapAdv não grava nada aqui, mas o que estiver nesta pasta já é sincronizado pelo ' + demo.nuvem.servico + '.');
    if (demo.arquivosSoltos) poe('amarelo', WA.plural(demo.arquivosSoltos, 'arquivo solto ignorado', 'arquivos soltos ignorados'), 'Só subpastas viram casos. Arquivos diretamente na raiz não aparecem e não são abertos.');
    var outros = [];
    if (demo.ocultas) outros.push(WA.plural(demo.ocultas, 'pasta oculta', 'pastas ocultas'));
    if (demo.links) outros.push(WA.plural(demo.links, 'atalho ou link', 'atalhos ou links'));
    if (outros.length) poe('info', 'Também ignorados: ' + outros.join(' e '), 'Pastas ocultas não viram casos, e links não são seguidos porque podem apontar para fora da raiz.');
    (demo.duplicatas || []).forEach(function (d) {
      poe('amarelo', 'Nomes quase iguais: ' + d.titulo, 'Estas ' + d.nomes.length + ' pastas diferem só em maiúsculas ou na forma dos acentos. Elas seguem como casos separados, mas confira qual é qual: ' + d.nomes.join(' · '));
    });
  }

  function listaDeCasos(view, p, ind, demo) {
    var cab = el('div', 'demo-lista-cabeca');
    cab.appendChild(el('h2', { class: 'secao-titulo', text: 'Casos fictícios' }));
    cab.appendChild(WA.botao('Reler a pasta', 'btn-pequeno', function () {
      WA.post('/api/indice/atualizar').then(function () { return redesenhar(view); }).then(function () { WA.toast('Pasta lida de novo.'); }).catch(WA.erro);
    }));
    p.appendChild(cab);
    if (!ind.casos.length) {
      var v = el('div', 'vazio vazio-pequeno');
      v.appendChild(WA.ilustracao('pasta-vazia', 'Pasta vazia'));
      v.appendChild(el('h2', { text: demo.arquivosSoltos ? 'Só há arquivos soltos aqui' : 'Esta pasta está vazia' }));
      v.appendChild(el('p', { text: 'Crie subpastas nela pelo Explorador de Arquivos, com qualquer nome, e clique em Reler a pasta. Cada subpasta vira um caso.' }));
      p.appendChild(v);
      return;
    }
    var lista = el('div', 'lista-casos');
    ind.casos.forEach(function (k, i) {
      var a = el('a', { class: 'linha-caso entra', href: '#/k/' + k.id, vars: { '--i': String(i) } });
      var e = el('div');
      e.appendChild(el('h3', { text: k.titulo }));
      e.appendChild(el('div', { class: 'cnj', text: k.caminho }));
      a.appendChild(e);
      var lado = el('div', 'lado');
      lado.appendChild(el('span', { class: 'chip chip-azul', text: 'Fictício' }));
      if (k.duplicado) lado.appendChild(el('span', { class: 'chip', text: 'Nome quase igual' }));
      a.appendChild(lado);
      lista.appendChild(a);
    });
    p.appendChild(lista);
  }

  T.demo = function (view) {
    var st = WA.estado.status;
    var ind = WA.estado.indice;
    var demo = st.demo;
    if (!demo.ativo) { telaDesligado(view); return undefined; }
    var p = el('div', 'pagina');
    view.appendChild(p);
    var cab = el('div', 'cabeca-pagina');
    var t = el('div');
    t.appendChild(el('h1', { class: 'titulo-pagina', text: 'Modo demo' }));
    t.appendChild(el('p', { class: 'subtitulo', text: 'Casos fictícios a partir dos nomes das suas pastas, sem tocar nelas.' }));
    cab.appendChild(t);
    var ac = el('div', 'cabeca-acoes');
    if (demo.forcadoPorAmbiente) ac.appendChild(el('span', { class: 'chip', text: 'Forçado por WRAPADV_DEMO=1' }));
    else ac.appendChild(WA.botao('Desligar o modo demo', '', function () { trocarDemo(false, view); }));
    cab.appendChild(ac);
    p.appendChild(cab);
    p.appendChild(WA.faixa('azul', 'Somente leitura', AVISO_LEITURA));
    p.appendChild(formularioRaiz(view, demo));
    avisos(p, demo);
    if (demo.raiz && !demo.erro) listaDeCasos(view, p, ind, demo);
    return undefined;
  };

  /** O padrão do demo é só a interface: abrir o Claude numa pasta real pede esta confirmação, a cada conversa. */
  WA.confirmarClaudeDemo = function (caso, aoConfirmar) {
    var box = el('div', 'dlg-demo');
    box.appendChild(el('h2', { text: 'Abrir o Claude nesta pasta?' }));
    box.appendChild(el('p', { class: 'caminho-mono', text: caso.caminho }));
    var ul = el('ul', 'lista-simples');
    [
      'Esta é uma pasta real. O Claude Code vai rodar dentro dela e poderá ler os arquivos dela.',
      'O nome e o caminho da pasta e o que o Claude ler são enviados à Anthropic, como em qualquer uso do Claude Code. Sem esta confirmação, nada disso sai do computador.',
      'Gravar, renomear, apagar, rodar comandos, usar a internet e conectores ficam bloqueados.',
      'Outras pastas da raiz continuam pedindo a sua autorização.',
    ].forEach(function (x) { ul.appendChild(el('li', { text: x })); });
    box.appendChild(ul);
    var rod = el('div', 'rodape-form');
    var dlg;
    rod.appendChild(WA.botao('Cancelar', 'btn-fantasma', function () { dlg.fechar(); }));
    rod.appendChild(WA.botao('Abrir o Claude nesta pasta', 'btn-primario', function () { dlg.fechar(); aoConfirmar(); }));
    box.appendChild(rod);
    dlg = WA.dialogo(box, { rotulo: 'Abrir o Claude nesta pasta' });
  };
})();
