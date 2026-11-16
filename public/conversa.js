/* Tela de conversa: chat, cartões de permissão, casos incluídos, @caso e "Abrir no terminal". */
(function () {
  'use strict';
  var WA = window.WA;
  var el = WA.el;
  WA.conversa = {};

  var SUGESTOES = [
    ['Resumir os autos', 'Resuma os autos deste caso em até dez linhas, com as datas principais e o estado atual do processo.'],
    ['Minuta de contestação', 'Prepare uma contestação para este caso. Primeiro busque os dados no DOSSIÊ, nos documentos, nos autos, nas planilhas e nas peças anteriores. Se faltar dado ou decisão, pare e me pergunte antes de redigir. Com tudo definido, use o meu estilo de escrita e salve a peça completa em pecas/.'],
    ['Calcular prazos', 'Calcule os prazos em aberto deste caso e liste o que vence primeiro.'],
  ];
  var SUGESTOES_DEMO = [
    ['Listar os arquivos', 'Liste os arquivos desta pasta, sem abrir nenhum deles.'],
    ['O que dá para fazer?', 'Explique o que você consegue e o que não consegue fazer neste modo demo.'],
  ];

  WA.conversa.tela = function (view, casoId, tarefaId) {
    return Promise.all([WA.get('/api/casos/' + encodeURIComponent(casoId)), WA.get('/api/conversas/' + encodeURIComponent(tarefaId))]).then(function (r) {
      var caso = r[0];
      var estado = { incluidos: r[1].incluidos || [], pendentes: [], running: Boolean(r[1].running), entradas: 0, tarefa: r[1].tarefa };
      WA.ultimaArea = caso.area;

      // ---------- cabeçalho ----------
      var cab = el('header', 'conv-cabeca');
      var l1 = el('div', 'conv-linha1');
      var voltar = el('a', { class: 'voltar', href: '#/k/' + caso.id + '/conversas' });
      voltar.appendChild(WA.icone('voltar'));
      voltar.appendChild(document.createTextNode('Caso'));
      l1.appendChild(voltar);
      var titulo = el('div', 'conv-titulo');
      titulo.appendChild(document.createTextNode(caso.titulo));
      var sub = el('small', { text: caso.cliente ? caso.cliente.nome : '' });
      titulo.appendChild(sub);
      l1.appendChild(titulo);
      l1.appendChild(el('span', { class: 'chip chip-modo' + (caso.modo.aviso ? ' aviso' : ''), text: 'Modo: ' + caso.modo.rotulo, title: 'Mude o modo na página do caso ou em Configurações' }));
      var btnTerminal = WA.botao('Abrir no terminal', 'btn-pequeno', function () {
        btnTerminal.disabled = true;
        WA.post('/api/conversas/' + tarefaId + '/terminal').then(function (t) {
          if (t.aberto) WA.toast('Aberto no terminal.');
          else mostrarComando(t.comando);
        }).catch(WA.erro).then(function () { btnTerminal.disabled = false; });
      });
      btnTerminal.prepend(WA.icone('terminal'));
      if (!caso.demo) l1.appendChild(btnTerminal);
      cab.appendChild(l1);

      var l2 = el('div', 'conv-linha2');
      l2.appendChild(el('span', { class: 'rotulo', text: 'Casos incluídos nesta conversa' }));
      var chipsInc = el('span');
      chipsInc.style.display = 'contents';
      l2.appendChild(chipsInc);
      var btnIncluir = WA.botao('+ Incluir caso', 'btn-pequeno btn-fantasma', function () {
        var ja = estado.incluidos.map(function (c) { return c.casoId; }).concat(caso.id);
        WA.abrirBusca({
          soCasos: true, excluir: ja, titulo: 'Incluir caso nesta conversa',
          ajuda: 'O Claude poderá ler o caso escolhido (só leitura) até o fim desta conversa. Honorários continuam pedindo permissão.',
          aoEscolher: function (c) { WA.post('/api/conversas/' + tarefaId + '/incluidos', { casoId: c.id }).then(function () { WA.toast('Caso incluído: ' + c.titulo); }).catch(WA.erro); },
        });
      });
      l2.appendChild(btnIncluir);
      cab.appendChild(l2);

      var consent = caso.consentimentoIa;
      if (consent && consent.informado === false) {
        var fx = WA.faixa('amarelo', 'Cliente ainda não informado sobre o uso de IA neste caso.', 'Registre o consentimento antes de enviar documentos ao Claude.');
        fx.style.margin = '12px 0 0';
        cab.appendChild(fx);
      }
      if (caso.demo) {
        var fxDemo = WA.faixa('azul', 'Demo: pasta real, somente leitura', 'O Claude pode ler esta pasta, e o que ele ler vai para a Anthropic. Gravar, rodar comandos, usar a internet e conectores estão bloqueados.');
        fxDemo.style.margin = '12px 0 0';
        cab.appendChild(fxDemo);
      }
      view.appendChild(cab);

      function desenharIncluidos() {
        WA.limpar(chipsInc);
        if (!estado.incluidos.length) chipsInc.appendChild(el('span', { class: 'chip', text: 'Nenhum' }));
        estado.incluidos.forEach(function (c) {
          var chip = el('span', { class: 'chip chip-caso' });
          chip.appendChild(document.createTextNode(c.titulo));
          var x = el('button', { type: 'button', 'aria-label': 'Remover ' + c.titulo + ' desta conversa', title: 'Remover desta conversa' });
          x.appendChild(WA.icone('fechar'));
          x.firstChild.setAttribute('width', '12');
          x.firstChild.setAttribute('height', '12');
          x.addEventListener('click', function () { WA.del('/api/conversas/' + tarefaId + '/incluidos/' + encodeURIComponent(c.casoId)).catch(WA.erro); });
          chip.appendChild(x);
          chipsInc.appendChild(chip);
        });
      }
      desenharIncluidos();

      // ---------- mensagens ----------
      var area = el('div', 'conv-area');
      var corpo = el('div', { class: 'conv-corpo', role: 'log', 'aria-live': 'polite', 'aria-label': 'Conversa com o Claude', tabindex: '0' });
      area.appendChild(corpo);
      var vazio = el('div', 'conv-vazia');
      vazio.appendChild(WA.ilustracao('conversa-vazia', ''));
      vazio.appendChild(el('h2', { text: 'Por onde começamos?' }));
      vazio.appendChild(el('p', { text: caso.demo ? 'O Claude está dentro desta pasta, só para leitura. Peça algo ou use uma sugestão.' : 'O Claude já está dentro do caso e lê o DOSSIÊ. Peça algo ou use uma sugestão.' }));
      var sug = el('div', 'sugestoes');
      vazio.appendChild(sug);
      area.appendChild(vazio);
      view.appendChild(area);
      var renderer = WA.render.createRenderer(corpo, { onDecide: function (permId, body) { return WA.post('/api/cartoes/' + permId, body); } });

      function atualizarVazio() { vazio.classList.toggle('oculto', estado.entradas > 0); }

      // ---------- caixa de mensagem ----------
      var comp = el('div', 'compositor');
      var inn = el('div', 'compositor-in');
      comp.appendChild(inn);
      var sugestaoBox = el('div');
      inn.appendChild(sugestaoBox);
      var popup = el('div', { class: 'mencoes oculto', role: 'listbox', 'aria-label': 'Casos' });
      inn.appendChild(popup);
      var caixa = el('div', 'caixa');
      var chipsCx = el('div', 'caixa-chips');
      caixa.appendChild(chipsCx);
      var linhaCx = el('div', 'caixa-linha');
      var ta = el('textarea', { rows: '1', placeholder: 'Escreva para o Claude. Use @ para incluir outro caso.', 'aria-label': 'Mensagem', 'aria-autocomplete': 'list' });
      linhaCx.appendChild(ta);
      var btnEnviar = el('button', { class: 'btn btn-primario btn-enviar', type: 'button', 'aria-label': 'Enviar' });
      btnEnviar.appendChild(WA.icone('enviar'));
      linhaCx.appendChild(btnEnviar);
      caixa.appendChild(linhaCx);
      inn.appendChild(caixa);
      inn.appendChild(el('div', { class: 'compositor-dica', text: 'Enter envia · Shift+Enter quebra a linha · @ inclui outro caso' }));
      view.appendChild(comp);

      (caso.demo ? SUGESTOES_DEMO : SUGESTOES).forEach(function (s) {
        sug.appendChild(WA.botao(s[0], '', function () { ta.value = s[1]; redimensionar(); ta.focus(); }));
      });

      function redimensionar() { ta.style.height = 'auto'; ta.style.height = Math.min(ta.scrollHeight, 180) + 'px'; }

      function desenharPendentes() {
        WA.limpar(chipsCx);
        estado.pendentes.forEach(function (c) {
          var chip = el('span', { class: 'chip chip-caso' });
          chip.appendChild(document.createTextNode('@ ' + c.titulo));
          var x = el('button', { type: 'button', 'aria-label': 'Tirar ' + c.titulo + ' da mensagem' });
          x.appendChild(WA.icone('fechar'));
          x.firstChild.setAttribute('width', '12');
          x.firstChild.setAttribute('height', '12');
          x.addEventListener('click', function () { estado.pendentes = estado.pendentes.filter(function (p) { return p.casoId !== c.casoId; }); desenharPendentes(); });
          chip.appendChild(x);
          chipsCx.appendChild(chip);
        });
      }

      function estadoBotao() {
        WA.limpar(btnEnviar);
        btnEnviar.appendChild(WA.icone(estado.running ? 'parar' : 'enviar'));
        btnEnviar.setAttribute('aria-label', estado.running ? 'Parar' : 'Enviar');
        btnEnviar.title = estado.running ? 'Parar o Claude' : 'Enviar';
      }

      function enviar() {
        if (estado.running) { WA.post('/api/conversas/' + tarefaId + '/parar').catch(WA.erro); return; }
        var texto = ta.value.trim();
        if (!texto) return;
        btnEnviar.disabled = true;
        WA.post('/api/conversas/' + tarefaId + '/mensagens', { texto: texto, incluir: estado.pendentes.map(function (c) { return c.casoId; }) }).then(function () {
          ta.value = '';
          estado.pendentes = [];
          desenharPendentes();
          limparSugestao();
          redimensionar();
        }).catch(WA.erro).then(function () { btnEnviar.disabled = false; ta.focus(); });
      }
      btnEnviar.addEventListener('click', enviar);

      // ---------- @caso ----------
      var mSel = 0;
      var mLista = [];
      var mTimer = null;
      function fecharPopup() { popup.classList.add('oculto'); WA.limpar(popup); mLista = []; }
      function tokenMencao() {
        var antes = ta.value.slice(0, ta.selectionStart);
        var m = /(^|\s)@([^@\n]{0,40})$/.exec(antes);
        return m ? { q: m[2], inicio: antes.length - m[2].length - 1 } : null;
      }
      function marcarM() {
        Array.prototype.forEach.call(popup.querySelectorAll('.dlg-item'), function (b, i) { b.setAttribute('aria-selected', i === mSel ? 'true' : 'false'); });
      }
      function escolherMencao(c) {
        var tk = tokenMencao();
        if (tk) ta.value = ta.value.slice(0, tk.inicio) + ta.value.slice(ta.selectionStart);
        if (!estado.pendentes.some(function (p) { return p.casoId === c.casoId; }) && !estado.incluidos.some(function (p) { return p.casoId === c.casoId; })) estado.pendentes.push({ casoId: c.casoId, titulo: c.titulo });
        desenharPendentes();
        fecharPopup();
        ta.focus();
      }
      function abrirMencoes() {
        var tk = tokenMencao();
        if (!tk) { fecharPopup(); return; }
        clearTimeout(mTimer);
        mTimer = setTimeout(function () {
          WA.get('/api/conversas/' + tarefaId + '/mencoes?q=' + encodeURIComponent(tk.q)).then(function (lista) {
            var tk2 = tokenMencao();
            if (!tk2) return;
            mLista = lista.filter(function (c) { return !estado.pendentes.some(function (p) { return p.casoId === c.casoId; }); });
            WA.limpar(popup);
            if (!mLista.length) { popup.classList.add('oculto'); return; }
            popup.classList.remove('oculto');
            mLista.forEach(function (c) {
              var b = el('button', { class: 'dlg-item', type: 'button', role: 'option' });
              b.appendChild(WA.pasta(c.area));
              var d = el('div', 'principal');
              d.appendChild(el('strong', { text: c.titulo }));
              var s = el('span');
              s.appendChild(document.createTextNode((c.cliente || '') + ' · ' + WA.nomeDaArea(c.area) + (c.numeroCnj ? ' · ' : '')));
              if (c.numeroCnj) s.appendChild(el('span', { class: 'mono', text: c.numeroCnj }));
              d.appendChild(s);
              b.appendChild(d);
              b.addEventListener('mousedown', function (e) { e.preventDefault(); escolherMencao(c); });
              popup.appendChild(b);
            });
            mSel = 0;
            marcarM();
          }).catch(function () {});
        }, 120);
      }

      // ---------- sugestão em texto livre (nunca inclui sozinha) ----------
      var sTimer = null;
      var dispensadas = {};
      function limparSugestao() { WA.limpar(sugestaoBox); clearTimeout(sTimer); }
      function sugerir() {
        clearTimeout(sTimer);
        var texto = ta.value;
        if (texto.trim().length < 6 || tokenMencao()) { WA.limpar(sugestaoBox); return; }
        sTimer = setTimeout(function () {
          WA.post('/api/conversas/' + tarefaId + '/sugestoes', { texto: texto }).then(function (lista) {
            WA.limpar(sugestaoBox);
            var s = lista.filter(function (x) { return !dispensadas[x.casoId] && !estado.pendentes.some(function (p) { return p.casoId === x.casoId; }); })[0];
            if (!s) return;
            var b = el('div', { class: 'sugestao-inclusao', role: 'status' });
            b.appendChild(document.createTextNode('Você quis incluir '));
            b.appendChild(el('em', { text: s.titulo }));
            b.appendChild(document.createTextNode('?'));
            b.appendChild(WA.botao('Incluir neste caso', 'btn-pequeno btn-primario', function () {
              WA.post('/api/conversas/' + tarefaId + '/incluidos', { casoId: s.casoId }).then(function () { WA.limpar(sugestaoBox); WA.toast('Caso incluído: ' + s.titulo); }).catch(WA.erro);
            }));
            b.appendChild(WA.botao('Não', 'btn-pequeno btn-fantasma', function () { dispensadas[s.casoId] = true; WA.limpar(sugestaoBox); }));
            sugestaoBox.appendChild(b);
          }).catch(function () {});
        }, 600);
      }

      ta.addEventListener('input', function () { redimensionar(); abrirMencoes(); sugerir(); });
      ta.addEventListener('keydown', function (e) {
        if (!popup.classList.contains('oculto') && mLista.length) {
          if (e.key === 'ArrowDown') { mSel = (mSel + 1) % mLista.length; marcarM(); e.preventDefault(); return; }
          if (e.key === 'ArrowUp') { mSel = (mSel - 1 + mLista.length) % mLista.length; marcarM(); e.preventDefault(); return; }
          if (e.key === 'Enter' || e.key === 'Tab') { escolherMencao(mLista[mSel]); e.preventDefault(); return; }
          if (e.key === 'Escape') { fecharPopup(); e.preventDefault(); return; }
        }
        if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); enviar(); }
      });
      ta.addEventListener('blur', function () { setTimeout(fecharPopup, 150); });

      // ---------- stream ----------
      var es = new EventSource('/api/conversas/' + encodeURIComponent(tarefaId) + '/stream?token=' + encodeURIComponent(WA.token));
      es.onmessage = function (m) {
        var e;
        try { e = JSON.parse(m.data); } catch (err) { return; }
        if (e.kind === 'snapshot') {
          renderer.clear();
          estado.entradas = 0;
          (e.entries || []).forEach(function (x) { renderer.entry(x); if (x.kind === 'user' || x.kind === 'event') estado.entradas++; });
          if (e.partial) renderer.entry({ kind: 'partial', text: e.partial });
          estado.incluidos = e.incluidos || [];
          estado.running = Boolean(e.running);
          desenharIncluidos();
          estadoBotao();
          atualizarVazio();
          renderer.scrollToEnd();
          return;
        }
        if (e.kind === 'incluidos') { estado.incluidos = e.incluidos || []; desenharIncluidos(); return; }
        if (e.kind === 'status') { estado.running = Boolean(e.running); estadoBotao(); return; }
        if (e.kind === 'deleted') { WA.ir('#/k/' + caso.id + '/conversas'); return; }
        if (e.kind === 'user' || e.kind === 'event') { estado.entradas++; atualizarVazio(); }
        renderer.entry(e);
      };
      estadoBotao();
      atualizarVazio();
      ta.focus();
      return function () { es.close(); clearTimeout(mTimer); clearTimeout(sTimer); };
    });
  };

  function mostrarComando(comando) {
    var c = el('div', 'dlg-cabeca');
    c.appendChild(el('h2', { text: 'Abra o terminal e cole este comando' }));
    c.appendChild(el('p', { text: 'Não encontramos um terminal para abrir sozinho. Este comando abre a mesma conversa, com as mesmas regras de segurança.' }));
    var pre = el('pre', { class: 'code', text: comando });
    pre.style.margin = '16px 22px';
    var rod = el('div', 'cabeca-acoes');
    rod.style.cssText = 'padding:0 22px 20px';
    var dlg;
    rod.appendChild(WA.botao('Copiar', 'btn-primario', function () {
      if (navigator.clipboard) navigator.clipboard.writeText(comando).then(function () { WA.toast('Comando copiado.'); }, function () { WA.toast('Selecione e copie o texto.'); });
    }));
    rod.appendChild(WA.botao('Fechar', '', function () { dlg.fechar(); }));
    var box = el('div');
    box.appendChild(c);
    box.appendChild(pre);
    box.appendChild(rod);
    dlg = WA.dialogo(box, { rotulo: 'Comando do terminal' });
  }
})();
