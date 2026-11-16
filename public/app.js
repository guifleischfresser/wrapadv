/* Núcleo da interface: estado, roteador por hash, árvore lateral, busca (Ctrl/⌘ K) e seletor de caso. */
(function () {
  'use strict';
  var WA = window.WA;
  var el = WA.el;

  WA.estado = { status: null, indice: null };
  var view = document.getElementById('view');
  var limpezaAtual = null;
  var seqRota = 0;

  // ---------- dados ----------
  WA.recarregar = function () {
    return Promise.all([WA.get('/api/status?cli=0'), WA.get('/api/indice')]).then(function (r) {
      WA.estado.status = r[0];
      WA.estado.indice = r[1];
      document.body.classList.toggle('modo-demo', demoLigado());
      desenharArvore();
      return WA.estado;
    });
  };

  function demoLigado() {
    var st = WA.estado.status;
    return Boolean(st && st.demo && st.demo.ativo);
  }

  WA.casoPorId = function (id) { return (WA.estado.indice.casos || []).filter(function (c) { return c.id === id; })[0] || null; };
  WA.clientePorId = function (id) { return (WA.estado.indice.clientes || []).filter(function (c) { return c.id === id; })[0] || null; };
  WA.nomeDaArea = function (id) {
    var a = (WA.estado.indice.areas || []).filter(function (x) { return x.id === id; })[0];
    return a ? a.nome : id;
  };

  // ---------- roteador ----------
  function rotaAtual() {
    var h = (location.hash || '#/').replace(/^#\/?/, '');
    return h.split('/').filter(Boolean).map(decodeURIComponent);
  }
  WA.ir = function (hash) { location.hash = hash; };

  function resolver(seg) {
    var T = WA.telas;
    if (!seg.length) return { tela: T.raiz, args: [], chave: '' };
    switch (seg[0]) {
      case 'boas-vindas': return { tela: T.boasVindas, args: [], chave: 'boas-vindas', semArvore: true };
      case 'demo': return { tela: T.demo, args: [], chave: 'demo' };
      case 'a': return { tela: T.area, args: [seg[1]], chave: 'a/' + seg[1] };
      case 'c': return { tela: T.cliente, args: [seg[1]], chave: 'c/' + seg[1] };
      case 'k':
        if (seg[2] === 't' && seg[3]) return { tela: WA.conversa.tela, args: [seg[1], seg[3]], chave: 'k/' + seg[1], conversa: true };
        return { tela: T.caso, args: [seg[1], seg[2] || 'resumo'], chave: 'k/' + seg[1] };
      case 'novo': return { tela: T.novo, args: [seg[1], seg[2]], chave: 'novo' };
      case 'catalogar': return { tela: T.catalogar, args: [], chave: 'catalogar' };
      case 'config': return { tela: T.config, args: [], chave: 'config' };
      default: return { tela: T.naoEncontrada, args: [], chave: '' };
    }
  }

  function rotear() {
    var meu = ++seqRota;
    if (limpezaAtual) { try { limpezaAtual(); } catch (e) { /* ignora */ } limpezaAtual = null; }
    var seg = rotaAtual();
    var r = resolver(seg);
    var st = WA.estado.status;
    if (demoLigado()) {
      // No demo só existem a lista, os casos fictícios e as configurações; o resto é do escritório real.
      if (r.chave !== 'demo' && r.chave !== 'config' && r.chave.indexOf('k/') !== 0) { WA.ir('#/demo'); return; }
    } else if (st && !(st.raiz.definida && st.raiz.existe) && r.chave !== 'boas-vindas' && r.chave !== 'demo') { WA.ir('#/boas-vindas'); return; }
    document.body.classList.toggle('sem-arvore', Boolean(r.semArvore));
    document.body.classList.toggle('modo-conversa', Boolean(r.conversa));
    // Antes de escolher a raiz não há o que buscar nem criar: a barra do topo some.
    document.body.classList.toggle('tela-boas-vindas', r.chave === 'boas-vindas');
    WA.limpar(view);
    WA.chaveAtual = r.chave;
    marcarArvore();
    Promise.resolve()
      .then(function () { return r.tela.apply(null, [view].concat(r.args)); })
      .then(function (limpeza) {
        if (meu !== seqRota) { if (typeof limpeza === 'function') limpeza(); return; }
        limpezaAtual = typeof limpeza === 'function' ? limpeza : null;
        if (!r.conversa) window.scrollTo(0, 0);
      })
      .catch(function (err) {
        if (meu !== seqRota) return;
        WA.limpar(view);
        var p = el('div', 'pagina');
        var v = el('div', 'vazio');
        v.appendChild(WA.ilustracao('pasta-vazia', ''));
        v.appendChild(el('h2', { text: err.status === 404 ? 'Não encontramos isto' : 'Algo não saiu como esperado' }));
        v.appendChild(el('p', { text: err.message }));
        v.appendChild(WA.link('#/', 'Voltar ao início', 'btn'));
        p.appendChild(v);
        view.appendChild(p);
      });
  }

  // ---------- árvore lateral ----------
  var arvoreEl = document.getElementById('arvore');
  var fechados = new Set(JSON.parse(sessionStorage.getItem('wa-fechados') || '[]'));
  function salvarFechados() { sessionStorage.setItem('wa-fechados', JSON.stringify(Array.from(fechados))); }

  function itemArvore(chave, href, rotulo, opts) {
    opts = opts || {};
    var li = el('li', { role: 'treeitem', tabindex: '-1', 'data-chave': chave, 'aria-level': String(opts.nivel || 1) });
    var no = el('a', { class: 'no ' + (opts.classe || ''), href: href, tabindex: '-1' });
    var seta = el('span', { class: 'seta-caixa' });
    seta.appendChild(WA.svg('<svg class="seta" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 4l6 6-6 6"/></svg>'));
    no.appendChild(seta);
    if (opts.cor) no.appendChild(el('span', { class: 'ponto', vars: { background: opts.cor } }));
    no.appendChild(el('span', { class: 'nome', text: rotulo }));
    if (opts.conta !== undefined) no.appendChild(el('span', { class: 'conta', text: String(opts.conta) }));
    li.appendChild(no);
    if (opts.filhos && opts.filhos.length) {
      li.setAttribute('aria-expanded', fechados.has(chave) ? 'false' : 'true');
      var ul = el('ul', { role: 'group' });
      opts.filhos.forEach(function (f) { ul.appendChild(f); });
      li.appendChild(ul);
      seta.addEventListener('click', function (e) { e.preventDefault(); e.stopPropagation(); alternar(li); });
    } else {
      no.classList.add('sem-ramo');
    }
    return li;
  }

  function alternar(li, forcar) {
    var abre = forcar === undefined ? li.getAttribute('aria-expanded') !== 'true' : forcar;
    li.setAttribute('aria-expanded', abre ? 'true' : 'false');
    if (abre) fechados.delete(li.dataset.chave); else fechados.add(li.dataset.chave);
    salvarFechados();
  }

  function desenharArvore() {
    var ind = WA.estado.indice;
    WA.limpar(arvoreEl);
    if (demoLigado()) { desenharArvoreDemo(ind); return; }
    if (!ind || !WA.estado.status || !WA.estado.status.raiz.existe) return;
    arvoreEl.appendChild(el('div', { class: 'arvore-titulo', text: 'Escritório' }));
    var ul = el('ul', { class: 'arvore', role: 'tree', 'aria-label': 'Áreas, clientes e casos' });
    ind.areas.filter(function (a) { return a.casos || a.clientes; }).forEach(function (a) {
      var clientes = ind.clientes.filter(function (c) { return c.areas.some(function (x) { return x.area === a.id; }); }).map(function (c) {
        var casos = ind.casos.filter(function (k) { return k.clienteId === c.id && k.area === a.id; }).map(function (k) {
          return itemArvore('k/' + k.id, '#/k/' + k.id, k.titulo, { nivel: 3, classe: 'caso-no' });
        });
        return itemArvore('c/' + c.id + '/' + a.id, '#/c/' + c.id, c.nomeExibicao, { nivel: 2, filhos: casos });
      });
      ul.appendChild(itemArvore('a/' + a.id, '#/a/' + a.id, a.nome, { nivel: 1, cor: WA.corDaArea(a.id), conta: a.casos, filhos: clientes }));
    });
    arvoreEl.appendChild(ul);
    var nc = ind.naoCatalogadas || [];
    if (nc.length) {
      var g = el('div', 'arvore-grupo');
      g.appendChild(el('div', { class: 'arvore-titulo', text: 'Ainda não catalogadas' }));
      var ul2 = el('ul', { class: 'arvore', role: 'tree', 'aria-label': 'Pastas ainda não catalogadas' });
      nc.slice(0, 8).forEach(function (n) {
        var li = itemArvore('nc/' + n.caminho, '#/catalogar', n.nome, { nivel: 1, classe: 'nao-cat' });
        li.querySelector('.no').appendChild(el('span', { class: 'catalogar-link', text: 'Catalogar' }));
        ul2.appendChild(li);
      });
      g.appendChild(ul2);
      if (nc.length > 8) g.appendChild(el('div', { class: 'dica', text: '+ ' + (nc.length - 8) + ' pastas' }));
      arvoreEl.appendChild(g);
    }
    var primeiro = arvoreEl.querySelector('[role=treeitem]');
    if (primeiro) primeiro.tabIndex = 0;
    marcarArvore();
  }

  function desenharArvoreDemo(ind) {
    arvoreEl.appendChild(el('div', { class: 'arvore-titulo', text: 'Casos fictícios' }));
    var ul = el('ul', { class: 'arvore', role: 'tree', 'aria-label': 'Casos fictícios' });
    ind.casos.forEach(function (k) { ul.appendChild(itemArvore('k/' + k.id, '#/k/' + k.id, k.titulo, { nivel: 1, classe: 'caso-no' })); });
    arvoreEl.appendChild(ul);
    var primeiro = arvoreEl.querySelector('[role=treeitem]');
    if (primeiro) primeiro.tabIndex = 0;
    marcarArvore();
  }

  function marcarArvore() {
    var chave = WA.chaveAtual || '';
    arvoreEl.querySelectorAll('.no.atual').forEach(function (n) { n.classList.remove('atual'); n.removeAttribute('aria-current'); });
    arvoreEl.querySelectorAll('[role=treeitem]').forEach(function (li) {
      var k = li.dataset.chave;
      if (k === chave || (k.indexOf('c/') === 0 && chave && k.split('/').slice(0, 2).join('/') === chave)) {
        var no = li.querySelector(':scope > .no');
        no.classList.add('atual');
        no.setAttribute('aria-current', 'page');
        // abre os ancestrais para o item atual ficar visível
        var p = li.parentElement && li.parentElement.closest('[role=treeitem]');
        while (p) { if (p.getAttribute('aria-expanded') === 'false') alternar(p, true); p = p.parentElement && p.parentElement.closest('[role=treeitem]'); }
      }
    });
  }

  function visiveis() {
    return Array.prototype.filter.call(arvoreEl.querySelectorAll('[role=treeitem]'), function (li) {
      var p = li.parentElement.closest('[role=treeitem]');
      while (p) { if (p.getAttribute('aria-expanded') === 'false') return false; p = p.parentElement.closest('[role=treeitem]'); }
      return true;
    });
  }
  function focar(li) {
    arvoreEl.querySelectorAll('[role=treeitem]').forEach(function (x) { x.tabIndex = -1; });
    li.tabIndex = 0;
    li.focus();
  }
  arvoreEl.addEventListener('focusin', function (e) {
    var li = e.target.closest && e.target.closest('[role=treeitem]');
    if (li && e.target === li) { arvoreEl.querySelectorAll('[role=treeitem]').forEach(function (x) { x.tabIndex = -1; }); li.tabIndex = 0; }
  });
  arvoreEl.addEventListener('keydown', function (e) {
    var li = e.target.closest && e.target.closest('[role=treeitem]');
    if (!li || e.target !== li) return;
    var lista = visiveis();
    var i = lista.indexOf(li);
    var temFilhos = li.hasAttribute('aria-expanded');
    var feito = true;
    if (e.key === 'ArrowDown') { if (lista[i + 1]) focar(lista[i + 1]); } else if (e.key === 'ArrowUp') { if (lista[i - 1]) focar(lista[i - 1]); } else if (e.key === 'Home') focar(lista[0]);
    else if (e.key === 'End') focar(lista[lista.length - 1]);
    else if (e.key === 'ArrowRight') {
      if (temFilhos && li.getAttribute('aria-expanded') === 'false') alternar(li, true);
      else if (temFilhos) { var f = li.querySelector('ul > [role=treeitem]'); if (f) focar(f); }
    } else if (e.key === 'ArrowLeft') {
      if (temFilhos && li.getAttribute('aria-expanded') === 'true') alternar(li, false);
      else { var pai = li.parentElement.closest('[role=treeitem]'); if (pai) focar(pai); }
    } else if (e.key === 'Enter' || e.key === ' ') li.querySelector(':scope > .no').click();
    else feito = false;
    if (feito) e.preventDefault();
  });

  // ---------- busca e seletor de caso ----------
  function nomesParte(c) {
    return (c.parteContraria || []).map(function (p) { return typeof p === 'string' ? p : (p && (p.nome || p.name)) || ''; }).join(' ');
  }
  function buscar(q, opts) {
    opts = opts || {};
    var ind = WA.estado.indice;
    var t = WA.semAcento(q).trim();
    var dig = String(q || '').replace(/\D/g, '');
    var tokens = t.split(/\s+/).filter(Boolean);
    function casa(texto) {
      var s = WA.semAcento(texto);
      return tokens.every(function (k) { return s.indexOf(k) !== -1; });
    }
    var clientes = [];
    var casos = (ind.casos || []).filter(function (c) {
      if (opts.excluir && opts.excluir.indexOf(c.id) !== -1) return false;
      if (opts.apenas && opts.apenas.indexOf(c.id) === -1) return false;
      if (!tokens.length) return true;
      var cli = WA.clientePorId(c.clienteId);
      var cnj = String(c.numeroCnj || '').replace(/\D/g, '');
      if (dig.length >= 4 && cnj.indexOf(dig) !== -1) return true;
      return casa([c.titulo, c.assunto, nomesParte(c), cli ? cli.nome : '', WA.nomeDaArea(c.area), c.numeroCnj || ''].join(' '));
    });
    if (!opts.soCasos) {
      clientes = (ind.clientes || []).filter(function (c) { return tokens.length && casa(c.nome + ' ' + c.nomeExibicao); });
    }
    return { clientes: clientes.slice(0, 5), casos: casos.slice(0, opts.limite || 8) };
  }

  /** Diálogo de busca. opts: { soCasos, excluir, titulo, ajuda, aoEscolher(caso) } — sem aoEscolher, navega. */
  WA.abrirBusca = function (opts) {
    opts = opts || {};
    var raiz = el('div');
    if (opts.titulo) {
      var cab = el('div', 'dlg-cabeca');
      cab.appendChild(el('h2', { text: opts.titulo }));
      if (opts.ajuda) cab.appendChild(el('p', { text: opts.ajuda }));
      raiz.appendChild(cab);
    }
    var barra = el('div', 'dlg-busca');
    barra.appendChild(WA.icone('busca'));
    var input = el('input', { type: 'text', placeholder: opts.soCasos ? 'Buscar caso por cliente, processo ou assunto' : 'Buscar cliente, processo (com ou sem pontuação) ou assunto', 'aria-label': 'Buscar', autocomplete: 'off', spellcheck: 'false' });
    barra.appendChild(input);
    raiz.appendChild(barra);
    var lista = el('div', { class: 'dlg-lista', role: 'listbox', 'aria-label': 'Resultados' });
    raiz.appendChild(lista);
    var rod = el('div', 'dlg-rodape');
    rod.appendChild(el('span', { text: '↑ ↓ para escolher' }));
    rod.appendChild(el('span', { text: 'Enter para abrir' }));
    rod.appendChild(el('span', { text: 'Esc para fechar' }));
    raiz.appendChild(rod);
    var dlg = WA.dialogo(raiz, { rotulo: opts.titulo || 'Busca' });
    var itens = [];
    var sel = 0;

    function escolher(acao) { dlg.fechar(); acao(); }
    function marcar() {
      itens.forEach(function (b, i) { b.setAttribute('aria-selected', i === sel ? 'true' : 'false'); });
      if (itens[sel]) itens[sel].scrollIntoView({ block: 'nearest' });
    }
    function itemCaso(c) {
      var cli = WA.clientePorId(c.clienteId);
      var b = el('button', { class: 'dlg-item', type: 'button', role: 'option' });
      b.appendChild(WA.pasta(c.area));
      var p = el('div', 'principal');
      p.appendChild(el('strong', { text: c.titulo }));
      var sub = el('span');
      sub.appendChild(document.createTextNode((cli ? cli.nomeExibicao + ' · ' : '') + WA.nomeDaArea(c.area) + (c.numeroCnj ? ' · ' : '')));
      if (c.numeroCnj) sub.appendChild(el('span', { class: 'mono', text: c.numeroCnj }));
      p.appendChild(sub);
      b.appendChild(p);
      b.addEventListener('click', function () { escolher(function () { if (opts.aoEscolher) opts.aoEscolher(c); else WA.ir('#/k/' + c.id); }); });
      return b;
    }
    function desenhar() {
      WA.limpar(lista);
      itens = [];
      var r = buscar(input.value, opts);
      function grupo(titulo) { lista.appendChild(el('div', { class: 'dlg-grupo', text: titulo })); }
      if (r.clientes.length) {
        grupo('Clientes');
        r.clientes.forEach(function (c) {
          var b = el('button', { class: 'dlg-item', type: 'button', role: 'option' });
          b.appendChild(el('span', { class: 'avatar' + (c.tipo === 'PJ' ? ' pj' : ''), text: WA.iniciais(c.nomeExibicao) }));
          var p = el('div', 'principal');
          p.appendChild(el('strong', { text: c.nomeExibicao }));
          p.appendChild(el('span', { text: c.tipo + (c.documentoMascarado ? ' · ' + c.documentoMascarado : '') }));
          b.appendChild(p);
          b.addEventListener('click', function () { escolher(function () { WA.ir('#/c/' + c.id); }); });
          lista.appendChild(b);
          itens.push(b);
        });
      }
      if (r.casos.length) {
        grupo(input.value.trim() ? 'Casos' : 'Casos do escritório');
        r.casos.forEach(function (c) { var b = itemCaso(c); lista.appendChild(b); itens.push(b); });
      }
      if (!itens.length) {
        var v = el('div', 'vazio vazio-pequeno');
        v.appendChild(WA.ilustracao('busca-vazia', ''));
        v.appendChild(el('h2', { text: 'Nada encontrado' }));
        v.appendChild(el('p', { text: 'Tente o nome do cliente, parte do número do processo ou uma palavra do assunto.' }));
        lista.appendChild(v);
      }
      sel = 0;
      marcar();
    }
    input.addEventListener('input', desenhar);
    input.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowDown') { sel = Math.min(sel + 1, itens.length - 1); marcar(); e.preventDefault(); } else if (e.key === 'ArrowUp') { sel = Math.max(sel - 1, 0); marcar(); e.preventDefault(); } else if (e.key === 'Enter') { if (itens[sel]) itens[sel].click(); e.preventDefault(); }
    });
    desenhar();
    input.focus();
    return dlg;
  };

  // ---------- inicialização ----------
  function iniciarEventos() {
    try {
      var es = new EventSource('/api/eventos?token=' + encodeURIComponent(WA.token));
      var t = null;
      es.onmessage = function (m) {
        var d = {};
        try { d = JSON.parse(m.data); } catch (e) { return; }
        if (d.type !== 'state') return;
        clearTimeout(t);
        t = setTimeout(function () { WA.recarregar().catch(function () {}); }, 250);
      };
    } catch (e) { /* sem SSE: a página funciona, só não atualiza sozinha */ }
  }

  function iniciar() {
    var mac = /Mac|iPhone|iPad/.test(navigator.platform || '');
    document.getElementById('busca-kbd').textContent = mac ? '⌘ K' : 'Ctrl K';
    document.getElementById('marca-icone').appendChild(WA.pasta('', 30));
    document.getElementById('busca-icone').appendChild(WA.icone('busca'));
    var novo = document.getElementById('topo-novo');
    novo.appendChild(WA.icone('mais'));
    novo.appendChild(document.createTextNode('Novo'));
    document.getElementById('topo-config').appendChild(WA.icone('engrenagem'));
    document.getElementById('busca-botao').addEventListener('click', function () { WA.abrirBusca(); });
    document.addEventListener('keydown', function (e) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        if (!document.querySelector('dialog[open]')) WA.abrirBusca();
      }
    });
    window.addEventListener('hashchange', rotear);
    WA.recarregar().then(function () { iniciarEventos(); rotear(); }).catch(function (err) {
      view.appendChild(el('div', { class: 'pagina' }, [el('p', { text: 'Não foi possível falar com o WrapAdv: ' + err.message })]));
    });
  }
  iniciar();
})();
