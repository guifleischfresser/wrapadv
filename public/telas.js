/* Telas: Raiz, Área, Cliente, Caso, Novo (assistente) e Catalogar. Boas-vindas e Configurações ficam em config.js. */
(function () {
  'use strict';
  var WA = window.WA;
  var el = WA.el;
  var T = WA.telas = WA.telas || {};

  function pagina(view) {
    var p = el('div', 'pagina');
    view.appendChild(p);
    return p;
  }
  function entrada(nodes) { nodes.forEach(function (n, i) { if (n) { n.classList.add('entra'); n.style.setProperty('--i', String(i)); } }); }
  function migalhas(itens) {
    var m = el('nav', { class: 'migalhas', 'aria-label': 'Onde você está' });
    itens.forEach(function (it, i) {
      if (i) m.appendChild(el('span', { class: 'sep', 'aria-hidden': 'true', text: '›' }));
      m.appendChild(it.href ? WA.link(it.href, it.texto) : el('span', { text: it.texto, 'aria-current': 'page' }));
    });
    return m;
  }
  function contagem(a) { return WA.plural(a.clientes, 'cliente', 'clientes') + ' · ' + WA.plural(a.casos, 'caso', 'casos'); }

  // ---------- Raiz ----------
  T.raiz = function (view) {
    var ind = WA.estado.indice;
    var st = WA.estado.status;
    var p = pagina(view);
    if (!ind.clientes.length && !ind.casos.length) {
      var v = el('div', 'vazio');
      v.appendChild(WA.ilustracao('balanca-pastas', 'Balança com duas pastas vazias'));
      v.appendChild(el('h2', { text: 'Nenhum cliente ainda' }));
      v.appendChild(el('p', { text: 'Cadastre o primeiro cliente e o primeiro caso, ou catalogue as pastas que você já tem sem mover nenhum arquivo.' }));
      var linha = el('div', 'cabeca-acoes');
      linha.appendChild(WA.link('#/novo', 'Cadastrar o primeiro cliente', 'btn btn-primario btn-grande'));
      linha.appendChild(WA.link('#/catalogar', 'Catalogar pastas existentes', 'btn btn-grande'));
      v.appendChild(linha);
      p.appendChild(v);
      return undefined;
    }
    var hero = el('section', 'raiz-hero');
    hero.appendChild(WA.pasta('', 132));
    var txt = el('div');
    txt.appendChild(el('h1', { class: 'titulo-pagina', text: 'Seu escritório' }));
    txt.appendChild(el('div', { class: 'raiz-caminho', text: ind.raiz }));
    var nums = el('div', 'raiz-numeros');
    [[ind.clientes.length, 'clientes'], [ind.casos.length, 'casos'], [ind.areas.filter(function (a) { return a.casos; }).length, 'áreas em uso']].forEach(function (n) {
      var d = el('div', 'numero');
      d.appendChild(el('strong', { text: String(n[0]) }));
      d.appendChild(el('span', { text: n[1] }));
      nums.appendChild(d);
    });
    txt.appendChild(nums);
    hero.appendChild(txt);
    p.appendChild(hero);
    var extras = [];
    if (st.raiz.nuvem && st.raiz.nuvem.emNuvem) { var f = WA.faixa('amarelo', 'Pasta na nuvem', st.raiz.nuvem.aviso); f.style.marginTop = '18px'; p.appendChild(f); extras.push(f); }
    if (ind.naoCatalogadas.length) {
      var f2 = WA.faixa('azul', WA.plural(ind.naoCatalogadas.length, 'pasta ainda não catalogada', 'pastas ainda não catalogadas'), 'Você pode adotá-las no lugar, sem mover nada.');
      f2.style.marginTop = '18px';
      f2.querySelector('.faixa-corpo').appendChild(WA.link('#/catalogar', 'Catalogar agora'));
      p.appendChild(f2);
      extras.push(f2);
    }
    var sec = el('section', 'secao');
    sec.appendChild(el('h2', { class: 'secao-titulo', text: 'Áreas' }));
    var grade = el('div', 'grade-areas');
    var cards = ind.areas.filter(function (a) { return a.casos || a.clientes; }).map(function (a) {
      var c = el('a', { class: 'card-area abre', href: '#/a/' + a.id });
      c.appendChild(WA.pasta(a.id));
      var d = el('div');
      d.appendChild(el('h3', { text: a.nome }));
      d.appendChild(el('div', { class: 'contagem', text: contagem(a) }));
      c.appendChild(d);
      if (a.sigiloReforcado) c.appendChild(el('span', { class: 'selo-sigilo', text: 'Sigilo reforçado' }));
      grade.appendChild(c);
      return c;
    });
    sec.appendChild(grade);
    p.appendChild(sec);
    var vazias = ind.areas.filter(function (a) { return !a.casos && !a.clientes; });
    if (vazias.length) {
      var sec2 = el('section', 'secao');
      sec2.appendChild(el('h2', { class: 'secao-titulo', text: 'Áreas sem clientes' }));
      var pil = el('div', 'areas-vazias');
      vazias.forEach(function (a) {
        var l = el('a', { class: 'pilula', href: '#/a/' + a.id });
        l.appendChild(el('span', { class: 'ponto', vars: { background: WA.corDaArea(a.id) } }));
        l.appendChild(document.createTextNode(a.nome));
        pil.appendChild(l);
      });
      sec2.appendChild(pil);
      p.appendChild(sec2);
      extras.push(sec2);
    }
    entrada([hero].concat(cards));
    return undefined;
  };

  // ---------- Área ----------
  T.area = function (view, id) {
    return WA.get('/api/areas/' + encodeURIComponent(id)).then(function (area) {
      WA.ultimaArea = id;
      var p = pagina(view);
      p.appendChild(migalhas([{ texto: 'Início', href: '#/' }, { texto: area.nome }]));
      var cab = el('div', 'cabeca-pagina');
      var t = el('div');
      t.appendChild(el('h1', { class: 'titulo-pagina', text: area.nome }));
      t.appendChild(el('p', { class: 'subtitulo', text: contagem({ clientes: area.clientes.length, casos: area.casos }) + (area.sigiloReforcado ? ' · área com sigilo reforçado' : '') }));
      cab.appendChild(t);
      var ac = el('div', 'cabeca-acoes');
      ac.appendChild(WA.link('#/novo/' + id, '+ Cliente nesta área', 'btn btn-primario'));
      cab.appendChild(ac);
      p.appendChild(cab);

      if (!area.clientes.length) {
        var v = el('div', 'vazio');
        v.appendChild(WA.ilustracao('pasta-vazia', 'Pasta vazia'));
        v.appendChild(el('h2', { text: 'Esta pasta ainda está vazia' }));
        v.appendChild(el('p', { text: 'Quando você cadastrar um cliente nesta área, ele aparece aqui.' }));
        v.appendChild(WA.link('#/novo/' + id, '+ Cliente nesta área', 'btn btn-primario'));
        p.appendChild(v);
        return undefined;
      }
      var fase = 'todas';
      var filtros = el('div', 'filtros');
      filtros.appendChild(el('span', { class: 'rotulo', text: 'Fase' }));
      var grade = el('div', 'grade-clientes');
      var casosDaArea = function (c) { return c.casos.filter(function (k) { return k.area === id; }); };
      function desenhar() {
        WA.limpar(grade);
        var lista = area.clientes.filter(function (c) { return fase === 'todas' || casosDaArea(c).some(function (k) { return k.fase === fase; }); });
        if (!lista.length) grade.appendChild(el('p', { class: 'suave', text: 'Nenhum cliente com casos nesta fase.' }));
        lista.forEach(function (c, i) {
          var card = el('a', { class: 'card-cliente entra', href: '#/c/' + c.id, vars: { '--i': String(i) } });
          card.appendChild(el('span', { class: 'avatar' + (c.tipo === 'PJ' ? ' pj' : ''), text: WA.iniciais(c.nomeExibicao), 'aria-hidden': 'true' }));
          var d = el('div', 'principal');
          d.style.minWidth = '0';
          d.appendChild(el('h3', { text: c.nomeExibicao }));
          var l = el('div', 'linha');
          l.appendChild(el('span', { class: 'chip chip-azul', text: c.tipo }));
          if (c.documentoMascarado) l.appendChild(el('span', { class: 'chip chip-mono', text: c.documentoMascarado }));
          d.appendChild(l);
          var cm = el('div', 'casos-mini');
          casosDaArea(c).slice(0, 3).forEach(function (k) { cm.appendChild(el('div', { text: k.titulo })); });
          d.appendChild(cm);
          card.appendChild(d);
          grade.appendChild(card);
        });
      }
      [['todas', 'Todas']].concat(Object.keys(WA.FASES).map(function (k) { return [k, WA.FASES[k]]; })).forEach(function (f) {
        var b = el('button', { class: 'pilula', type: 'button', 'aria-pressed': f[0] === 'todas' ? 'true' : 'false', text: f[1] });
        b.addEventListener('click', function () {
          fase = f[0];
          filtros.querySelectorAll('.pilula').forEach(function (x) { x.setAttribute('aria-pressed', x === b ? 'true' : 'false'); });
          desenhar();
        });
        filtros.appendChild(b);
      });
      p.appendChild(filtros);
      p.appendChild(grade);
      desenhar();
      return undefined;
    });
  };

  // ---------- Cliente ----------
  T.cliente = function (view, id) {
    return WA.get('/api/clientes/' + encodeURIComponent(id)).then(function (c) {
      var p = pagina(view);
      p.appendChild(migalhas([{ texto: 'Início', href: '#/' }, { texto: c.nomeExibicao }]));
      var cab = el('div', 'cabeca-pagina');
      var topo = el('div', 'cliente-topo');
      topo.appendChild(el('span', { class: 'avatar' + (c.tipo === 'PJ' ? ' pj' : ''), text: WA.iniciais(c.nomeExibicao), 'aria-hidden': 'true' }));
      var t = el('div');
      t.appendChild(el('h1', { class: 'titulo-pagina', text: c.nomeExibicao }));
      var meta = el('div', 'meta-linha');
      meta.appendChild(el('span', { class: 'chip chip-azul', text: c.tipo === 'PJ' ? 'Pessoa jurídica' : 'Pessoa física' }));
      if (c.documentoMascarado) meta.appendChild(el('span', { class: 'chip chip-mono', text: c.documentoMascarado }));
      var outras = c.areas.filter(function (a) { return a.area !== WA.ultimaArea; });
      if (c.areas.length > 1 && WA.ultimaArea && outras.length < c.areas.length) meta.appendChild(el('span', { class: 'suave', text: 'Também em' }));
      else if (c.areas.length) meta.appendChild(el('span', { class: 'suave', text: 'Áreas' }));
      (c.areas.length > 1 && WA.ultimaArea ? outras : c.areas).forEach(function (a) {
        meta.appendChild(WA.link('#/a/' + a.area, a.nome + ' (' + a.casos + ')', 'chip'));
      });
      t.appendChild(meta);
      topo.appendChild(t);
      cab.appendChild(topo);
      var ac = el('div', 'cabeca-acoes');
      var trabalhar = WA.botao('Trabalhar com o Claude no cliente', 'btn-primario', function () { escolherCasoDoCliente(c); }, c.casos.length ? {} : { disabled: true });
      ac.appendChild(trabalhar);
      ac.appendChild(WA.link('#/novo/-/' + c.id, '+ Caso', 'btn'));
      cab.appendChild(ac);
      p.appendChild(cab);

      var sec = el('section', 'secao');
      sec.appendChild(el('h2', { class: 'secao-titulo', text: 'Casos' }));
      if (!c.casos.length) {
        var v = el('div', 'vazio vazio-pequeno');
        v.appendChild(WA.ilustracao('pasta-vazia', 'Pasta vazia'));
        v.appendChild(el('h2', { text: 'Este cliente ainda não tem casos' }));
        v.appendChild(WA.link('#/novo/-/' + c.id, '+ Criar o primeiro caso', 'btn btn-primario'));
        sec.appendChild(v);
      } else {
        var lista = el('div', 'lista-casos');
        c.casos.forEach(function (k, i) {
          var a = el('a', { class: 'linha-caso entra', href: '#/k/' + k.id, vars: { '--i': String(i) } });
          var e = el('div');
          e.appendChild(el('h3', { text: k.titulo }));
          if (k.numeroCnj) e.appendChild(el('div', { class: 'cnj', text: k.numeroCnj }));
          a.appendChild(e);
          var lado = el('div', 'lado');
          lado.appendChild(el('span', { class: 'chip', text: WA.nomeDaArea(k.area) }));
          lado.appendChild(el('span', { class: 'chip chip-azul', text: WA.FASES[k.fase] || k.fase }));
          a.appendChild(lado);
          lista.appendChild(a);
        });
        sec.appendChild(lista);
      }
      p.appendChild(sec);
      return undefined;
    });
  };

  /** A conversa fica ancorada em um caso: com vários, pergunta qual. */
  function escolherCasoDoCliente(c) {
    if (c.casos.length === 1) { novaConversa(c.casos[0].id); return; }
    var apenas = c.casos.map(function (k) { return k.id; });
    WA.abrirBusca({ soCasos: true, apenas: apenas, titulo: 'Em qual caso de ' + c.nomeExibicao + '?', ajuda: 'A conversa com o Claude sempre acontece dentro de um caso.', aoEscolher: function (k) { novaConversa(k.id); } });
  }

  function novaConversa(casoId, corpo) {
    return WA.post('/api/casos/' + casoId + '/conversas', corpo || {}).then(function (t) { WA.ir('#/k/' + casoId + '/t/' + t.id); }).catch(WA.erro);
  }

  function trabalharNoCaso(caso) {
    if (!caso.demo) { novaConversa(caso.id); return; }
    WA.confirmarClaudeDemo(caso, function () { novaConversa(caso.id, { confirmarClaudeDemo: true }); });
  }

  // ---------- Caso ----------
  var SUBPASTAS = {
    pecas: ['Peças', 'Minutas e peças do caso'],
    documentos: ['Documentos', 'Originais do cliente, somente leitura'],
    'autos-md': ['Autos em texto', 'Autos convertidos para leitura'],
    provas: ['Provas', 'Somente leitura'],
    decisoes: ['Decisões', 'Somente leitura'],
    audiencias: ['Audiências', 'Atas e roteiros'],
    comunicacoes: ['Comunicações', 'E-mails e mensagens'],
    honorarios: ['Honorários', 'Sempre pede sua confirmação'],
  };

  function fato(rotulo, valor, mono) {
    var f = el('div', 'fato');
    f.appendChild(el('div', { class: 'rotulo', text: rotulo }));
    var v = el('div', { class: 'valor' + (mono ? ' mono' : '') });
    if (typeof valor === 'string') v.textContent = valor; else v.appendChild(valor);
    f.appendChild(v);
    return f;
  }

  function nomesPartes(lista) {
    return (lista || []).map(function (x) { return typeof x === 'string' ? x : (x && (x.nome || x.name)) || ''; }).filter(Boolean).join('; ');
  }

  T.caso = function (view, id, aba) {
    return Promise.all([WA.get('/api/casos/' + encodeURIComponent(id)), WA.get('/api/status?cli=0')]).then(function (r) {
      var caso = r[0];
      var st = r[1];
      WA.ultimaArea = caso.area;
      var p = pagina(view);
      p.appendChild(migalhas(caso.demo ? [{ texto: 'Modo demo', href: '#/demo' }, { texto: caso.titulo }] : [{ texto: 'Início', href: '#/' }, { texto: caso.areaNome, href: '#/a/' + caso.area }, { texto: caso.cliente ? caso.cliente.nome : 'Cliente', href: caso.cliente ? '#/c/' + caso.cliente.id : null }, { texto: caso.titulo }]));
      if (caso.demo) p.appendChild(WA.faixa('azul', 'Caso fictício', 'Só o título vem do disco: é o nome da pasta. Cliente, resumo, arquivos e prazos abaixo são inventados, e o WrapAdv não abriu nenhum arquivo desta pasta.'));

      var consent = caso.consentimentoIa;
      if (consent && consent.informado === false) {
        p.appendChild(WA.faixa('amarelo', 'Cliente ainda não informado sobre o uso de IA neste caso.', 'Registre o consentimento antes de enviar documentos ao Claude (seção "Uso de IA" do DOSSIÊ).'));
      }
      if (caso.nuvem && caso.nuvem.emNuvem) p.appendChild(WA.faixa('amarelo', 'Pasta na nuvem', caso.nuvem.aviso));
      if (caso.avisoCaminho) p.appendChild(WA.faixa('amarelo', 'Caminho longo', caso.avisoCaminho));

      var cab = el('header', 'caso-cabeca');
      cab.appendChild(el('h1', { text: caso.titulo }));
      if (caso.numeroCnj) cab.appendChild(el('div', { class: 'caso-cnj', text: caso.numeroCnj }));
      var fatos = el('div', 'caso-fatos');
      fatos.appendChild(fato('Juízo', caso.orgao || 'Não informado'));
      fatos.appendChild(fato('Fase', WA.FASES[caso.fase] || caso.fase));
      var cli = caso.cliente;
      fatos.appendChild(fato('Cliente', cli ? WA.link('#/c/' + cli.id, cli.nome + ' (' + cli.tipo + ')') : (caso.demo ? 'Maria Exemplo (fictícia)' : '—')));
      fatos.appendChild(fato('Parte contrária', nomesPartes(caso.parteContraria) || 'Não informada'));
      cab.appendChild(fatos);
      if (caso.tambemEm) cab.appendChild(el('p', { class: 'dica', text: caso.tambemEm }));
      var chips = el('div', 'meta-linha');
      if (caso.segredoDeJustica) chips.appendChild(el('span', { class: 'selo-sigilo', text: 'Segredo de justiça' }));
      if (caso.sigiloReforcado) chips.appendChild(el('span', { class: 'selo-sigilo', text: 'Sigilo reforçado' }));
      if (caso.adotado) chips.appendChild(el('span', { class: 'chip', text: 'Pasta adotada no lugar' }));
      if (caso.demo) chips.appendChild(el('span', { class: 'chip', text: 'Somente leitura' }));
      if (chips.children.length) cab.appendChild(chips);

      var acoes = el('div', 'caso-acoes');
      acoes.appendChild(WA.botao(caso.demo ? 'Abrir o Claude nesta pasta' : 'Trabalhar com o Claude', 'btn-primario btn-grande', function () { trabalharNoCaso(caso); }));
      var seletor = el('label', 'seletor-modo');
      seletor.appendChild(document.createTextNode('Modo deste caso'));
      var sel = el('select', { 'aria-label': 'Modo deste caso' });
      var padrao = st.modos.filter(function (m) { return m.chave === st.modoPadrao; })[0];
      sel.appendChild(el('option', { value: '', text: 'Usar o padrão (' + (padrao ? padrao.rotulo : '') + ')' }));
      st.modos.forEach(function (m) { sel.appendChild(el('option', { value: m.chave, text: m.rotulo })); });
      sel.value = caso.modo.configurado || '';
      var aviso = el('div');
      function mostrarAviso(c) {
        WA.limpar(aviso);
        if (c.modo.aviso) aviso.appendChild(WA.faixa('amarelo', 'Modo Automático', 'O Claude faz alterações sem perguntar a cada uma. Originais, honorários, outros casos e conectores continuam protegidos.'));
      }
      sel.addEventListener('change', function () {
        WA.put('/api/casos/' + caso.id + '/modo', { modo: sel.value || null }).then(function (c) { mostrarAviso(c); WA.toast('Modo deste caso: ' + c.modo.rotulo); }).catch(function (e) { WA.erro(e); sel.value = caso.modo.configurado || ''; });
      });
      seletor.appendChild(sel);
      if (!caso.demo) acoes.appendChild(seletor);
      // Movimentações: consulta na fonte só no clique; grava MOVIMENTACOES.md no caso.
      if (!caso.demo && caso.numeroCnj) {
        var mov = el('label', 'seletor-modo');
        mov.appendChild(document.createTextNode('Movimentações'));
        var fonte = el('select', { 'aria-label': 'Fonte das movimentações' });
        fonte.appendChild(el('option', { value: 'datajud', text: 'DataJud (CNJ)' }));
        fonte.appendChild(el('option', { value: 'jusbrasil', text: 'Jusbrasil (contrato)' }));
        mov.appendChild(fonte);
        acoes.appendChild(mov);
        acoes.appendChild(WA.botao('Buscar movimentações', '', function () {
          return WA.post('/api/casos/' + caso.id + '/movimentacoes', { fonte: fonte.value }).then(function (r) {
            WA.toast(r.registros ? WA.plural(r.movimentacoes, 'movimentação gravada', 'movimentações gravadas') + ' em ' + r.arquivo + '.' : 'Nenhum registro deste processo nesta fonte.');
          }).catch(function (e) {
            if (e && (e.codigo === 'sem-chave' || e.codigo === 'sem-token')) { WA.erro(e); WA.ir('#/config'); return; }
            WA.erro(e);
          });
        }));
      }
      cab.appendChild(acoes);
      mostrarAviso(caso);
      cab.appendChild(aviso);
      p.appendChild(cab);

      var abas = [['resumo', 'Resumo'], ['arquivos', 'Arquivos'], ['prazos', 'Prazos'], ['conversas', 'Conversas']];
      var tl = el('div', { class: 'abas', role: 'tablist', 'aria-label': 'Partes do caso' });
      abas.forEach(function (a) {
        var l = el('a', { class: 'aba', href: '#/k/' + caso.id + (a[0] === 'resumo' ? '' : '/' + a[0]), role: 'tab', 'aria-selected': a[0] === aba ? 'true' : 'false' });
        l.appendChild(document.createTextNode(a[1]));
        if (a[0] === 'conversas' && caso.conversas) l.appendChild(el('span', { class: 'conta', text: String(caso.conversas) }));
        tl.appendChild(l);
      });
      p.appendChild(tl);
      var painel = el('div', { class: 'painel', role: 'tabpanel' });
      p.appendChild(painel);
      entrada([cab]);
      return painelDaAba(painel, caso, aba);
    });
  };

  function painelDaAba(painel, caso, aba) {
    if (aba === 'arquivos') {
      return WA.get('/api/casos/' + caso.id + '/arquivos').then(function (pastas) {
        var grade = el('div', 'grade-subpastas');
        pastas.forEach(function (sp, i) {
          var info = SUBPASTAS[sp.nome] || [sp.nome, ''];
          var c = el('section', { class: 'subpasta entra', vars: { '--i': String(i) } });
          var cb = el('div', 'subpasta-cabeca');
          cb.appendChild(WA.ilustracao('sub-' + sp.nome, ''));
          var d = el('div');
          d.appendChild(el('h3', { text: info[0] }));
          d.appendChild(el('div', { class: 'desc', text: info[1] }));
          cb.appendChild(d);
          c.appendChild(cb);
          if (!sp.total) c.appendChild(el('div', { class: 'vazia', text: 'Nada aqui ainda.' }));
          else {
            var ul = el('ul');
            sp.itens.slice(0, 5).forEach(function (it) {
              var li = el('li');
              li.appendChild(el('span', { text: it.nome + (it.pasta ? '/' : '') }));
              li.appendChild(el('span', { text: it.pasta ? '' : WA.tamanho(it.tamanho) }));
              ul.appendChild(li);
            });
            if (sp.total > 5) ul.appendChild(el('li', {}, [el('span', { text: '+ ' + (sp.total - 5) + ' arquivos' }), el('span')]));
            c.appendChild(ul);
          }
          grade.appendChild(c);
        });
        painel.appendChild(grade);
      });
    }
    if (aba === 'prazos') {
      return WA.get('/api/casos/' + caso.id + '/resumo').then(function (r) {
        if (!r.prazos.length) {
          var v = el('div', 'vazio vazio-pequeno');
          v.appendChild(WA.ilustracao('calendario', 'Calendário vazio'));
          v.appendChild(el('h2', { text: 'Sem prazos cadastrados' }));
          v.appendChild(el('p', { text: 'Os prazos ficam na tabela do arquivo PRAZOS.md deste caso. A conferência de datas é sempre sua.' }));
          painel.appendChild(v);
          return;
        }
        var t = el('table', 'tabela');
        var th = el('thead');
        var tr = el('tr');
        ['Vencimento', 'O que fazer', 'Origem', 'Situação'].forEach(function (h) { tr.appendChild(el('th', { text: h })); });
        th.appendChild(tr);
        t.appendChild(th);
        var tb = el('tbody');
        r.prazos.forEach(function (x) {
          var row = el('tr');
          row.appendChild(el('td', { class: 'mono', text: x.vencimento }));
          row.appendChild(el('td', { text: x.oQueFazer }));
          row.appendChild(el('td', { text: x.origem }));
          row.appendChild(el('td', { text: x.status }));
          tb.appendChild(row);
        });
        t.appendChild(tb);
        painel.appendChild(t);
      });
    }
    if (aba === 'conversas') {
      return WA.get('/api/casos/' + caso.id + '/conversas').then(function (lista) {
        if (!lista.length) {
          var v = el('div', 'vazio vazio-pequeno');
          v.appendChild(WA.ilustracao('conversa-vazia', ''));
          v.appendChild(el('h2', { text: 'Nenhuma conversa neste caso' }));
          v.appendChild(el('p', { text: caso.demo ? 'No demo, o Claude só abre nesta pasta depois da sua confirmação, e só para leitura.' : 'Comece uma conversa para pedir resumos, minutas ou cálculo de prazos.' }));
          v.appendChild(WA.botao(caso.demo ? 'Abrir o Claude nesta pasta' : 'Trabalhar com o Claude', 'btn-primario', function () { trabalharNoCaso(caso); }));
          painel.appendChild(v);
          return;
        }
        var cab = el('div', 'cabeca-acoes');
        cab.style.marginBottom = '16px';
        cab.appendChild(WA.botao('+ Nova conversa', 'btn-primario', function () { trabalharNoCaso(caso); }));
        painel.appendChild(cab);
        var l = el('div', 'conversas');
        lista.forEach(function (t) {
          var a = el('a', { class: 'linha-conversa', href: '#/k/' + caso.id + '/t/' + t.id });
          if (t.running) a.appendChild(el('span', { class: 'pulso', title: 'Trabalhando agora' }));
          a.appendChild(el('span', { class: 'titulo', text: t.titulo }));
          a.appendChild(el('span', { class: 'data', text: new Date(t.atualizadoEm).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) }));
          l.appendChild(a);
        });
        painel.appendChild(l);
      });
    }
    return WA.get('/api/casos/' + caso.id + '/resumo').then(function (r) {
      var d = el('div', 'dossie');
      if (r.dossie.trim()) d.appendChild(WA.render.markdown(r.dossie));
      else d.appendChild(el('p', { class: 'suave', text: 'O DOSSIÊ deste caso ainda não existe. Ele é a memória viva do caso: o Claude lê e atualiza.' }));
      painel.appendChild(d);
    });
  }

  T.naoEncontrada = function (view) {
    var p = pagina(view);
    var v = el('div', 'vazio');
    v.appendChild(WA.ilustracao('pasta-vazia', ''));
    v.appendChild(el('h2', { text: 'Página não encontrada' }));
    v.appendChild(WA.link('#/', 'Voltar ao início', 'btn btn-primario'));
    p.appendChild(v);
  };

  // ---------- Novo (assistente) ----------
  T.novo = function (view, areaId, clienteId) {
    var p = pagina(view);
    var dados = { tipo: 'PF', nome: '', documento: '', area: areaId && areaId !== '-' ? areaId : '', titulo: '', assunto: '', cnj: '', segredo: false };
    var passo = 0;
    var existente = null;
    var carregado = clienteId ? WA.get('/api/clientes/' + encodeURIComponent(clienteId)).then(function (c) { existente = c; dados.tipo = c.tipo; dados.nome = c.nomeExibicao; passo = 1; }) : Promise.resolve();
    return carregado.then(function () {
      var cartao = el('div', 'cartao-form');
      p.appendChild(cartao);
      var nomes = ['Cliente', 'Área', 'Caso', 'Conferir'];
      function topo() {
        var ps = el('div', 'passos');
        nomes.forEach(function (n, i) { ps.appendChild(el('div', { class: 'passo ' + (i < passo ? 'feito' : i === passo ? 'atual' : ''), title: n })); });
        cartao.appendChild(ps);
        cartao.appendChild(el('div', { class: 'secao-titulo', text: 'Passo ' + (passo + 1) + ' de 4 · ' + nomes[passo] }));
      }
      function rodape(voltar, proximo, rotuloProx) {
        var r = el('div', 'rodape-form');
        r.appendChild(voltar ? WA.botao('Voltar', '', voltar) : WA.link('#/', 'Cancelar', 'btn btn-fantasma'));
        r.appendChild(WA.botao(rotuloProx || 'Continuar', 'btn-primario', proximo));
        cartao.appendChild(r);
      }
      function desenhar() {
        WA.limpar(cartao);
        topo();
        [passoCliente, passoArea, passoCaso, passoConferir][passo]();
      }

      function passoCliente() {
        cartao.appendChild(el('h1', { class: 'titulo-pagina', text: existente ? 'Novo caso de ' + existente.nomeExibicao : 'Quem é o cliente?' }));
        if (existente) {
          cartao.appendChild(el('p', { class: 'subtitulo', text: 'O cadastro do cliente continua o mesmo; só o caso é novo.' }));
          rodape(null, function () { passo = 1; desenhar(); });
          return;
        }
        var alt = el('div', { class: 'alternativas', role: 'radiogroup', 'aria-label': 'Tipo de cliente' });
        cartao.appendChild(el('span', { class: 'rotulo-campo', text: 'Tipo' }));
        [['PF', 'Pessoa física', 'CPF'], ['PJ', 'Pessoa jurídica', 'CNPJ']].forEach(function (t) {
          var b = el('button', { class: 'alternativa', type: 'button', role: 'radio', 'aria-checked': dados.tipo === t[0] ? 'true' : 'false' }, [el('strong', { text: t[1] }), el('span', { text: 'Documento: ' + t[2] })]);
          b.addEventListener('click', function () { dados.tipo = t[0]; alt.querySelectorAll('.alternativa').forEach(function (x) { x.setAttribute('aria-checked', x === b ? 'true' : 'false'); }); });
          alt.appendChild(b);
        });
        cartao.appendChild(alt);
        cartao.appendChild(el('label', { class: 'rotulo-campo', for: 'f-nome', text: 'Nome completo ou razão social' }));
        var nome = el('input', { class: 'campo', id: 'f-nome', value: dados.nome, autocomplete: 'off' });
        cartao.appendChild(nome);
        cartao.appendChild(el('label', { class: 'rotulo-campo', for: 'f-doc', text: 'CPF ou CNPJ (opcional)' }));
        var doc = el('input', { class: 'campo mono', id: 'f-doc', value: dados.documento, autocomplete: 'off' });
        cartao.appendChild(doc);
        cartao.appendChild(el('p', { class: 'dica', text: 'O documento fica só na ficha do cliente e aparece sempre mascarado. Se já existir um cliente com este nome, a ficha é reaproveitada.' }));
        var erro = el('p', { class: 'form-erro', role: 'alert' });
        cartao.appendChild(erro);
        rodape(null, function () {
          dados.nome = nome.value.trim();
          dados.documento = doc.value.trim();
          if (!dados.nome) { nome.classList.add('campo-erro'); erro.textContent = 'Informe o nome do cliente.'; nome.focus(); return; }
          passo = 1;
          desenhar();
        });
        nome.focus();
      }

      function passoArea() {
        cartao.appendChild(el('h1', { class: 'titulo-pagina', text: 'Em que área?' }));
        cartao.appendChild(el('p', { class: 'subtitulo', text: 'A área decide em que pasta o caso fica. Um cliente pode ter casos em várias áreas.' }));
        var grade = el('div', 'areas-vazias');
        grade.style.marginTop = '18px';
        WA.estado.indice.areas.forEach(function (a) {
          var b = el('button', { class: 'pilula', type: 'button', 'aria-pressed': dados.area === a.id ? 'true' : 'false' });
          b.appendChild(el('span', { class: 'ponto', vars: { background: WA.corDaArea(a.id) } }));
          b.appendChild(document.createTextNode(a.nome));
          b.addEventListener('click', function () { dados.area = a.id; grade.querySelectorAll('.pilula').forEach(function (x) { x.setAttribute('aria-pressed', x === b ? 'true' : 'false'); }); erro.textContent = ''; });
          grade.appendChild(b);
        });
        cartao.appendChild(grade);
        var erro = el('p', { class: 'form-erro', role: 'alert' });
        cartao.appendChild(erro);
        rodape(function () { passo = 0; desenhar(); }, function () {
          if (!dados.area) { erro.textContent = 'Escolha uma área.'; return; }
          passo = 2;
          desenhar();
        });
      }

      function passoCaso() {
        cartao.appendChild(el('h1', { class: 'titulo-pagina', text: 'Sobre o caso' }));
        cartao.appendChild(el('label', { class: 'rotulo-campo', for: 'f-titulo', text: 'Título do caso' }));
        var titulo = el('input', { class: 'campo', id: 'f-titulo', value: dados.titulo, placeholder: 'Ex.: Horas extras Fulano x Acme', autocomplete: 'off' });
        cartao.appendChild(titulo);
        cartao.appendChild(el('label', { class: 'rotulo-campo', for: 'f-assunto', text: 'Assunto (usado no nome da pasta)' }));
        var assunto = el('input', { class: 'campo', id: 'f-assunto', value: dados.assunto, placeholder: 'Ex.: horas extras', autocomplete: 'off' });
        cartao.appendChild(assunto);
        cartao.appendChild(el('label', { class: 'rotulo-campo', for: 'f-cnj', text: 'Número do processo (opcional)' }));
        var cnj = el('input', { class: 'campo mono', id: 'f-cnj', value: dados.cnj, placeholder: '0000000-00.0000.0.00.0000', autocomplete: 'off', inputmode: 'numeric' });
        cartao.appendChild(cnj);
        var cnjMsg = el('p', { class: 'dica', role: 'status' });
        cartao.appendChild(cnjMsg);
        var chk = el('input', { type: 'checkbox' });
        chk.checked = dados.segredo;
        var linha = el('label', { class: 'dica' }, [chk, ' O processo corre em segredo de justiça']);
        linha.style.display = 'flex';
        linha.style.gap = '8px';
        linha.style.marginTop = '16px';
        cartao.appendChild(linha);
        var timer = null;
        var cnjOk = true;
        function checar() {
          var v = cnj.value.trim();
          cnj.classList.remove('campo-erro');
          if (!v) { cnjMsg.textContent = 'Sem número ainda? Tudo bem, a pasta recebe um número de ordem.'; cnjMsg.className = 'dica'; cnjOk = true; return Promise.resolve(); }
          return WA.get('/api/cnj?numero=' + encodeURIComponent(v)).then(function (r) {
            cnjOk = r.valido;
            if (r.valido) { cnjMsg.className = 'dica'; cnjMsg.textContent = '✓ ' + r.numero + ' · ' + (r.segmento ? r.segmento.nome : ''); if (!dados.area && r.areasSugeridas && r.areasSugeridas[0]) dados.area = r.areasSugeridas[0]; } else { cnjMsg.className = 'form-erro'; cnjMsg.textContent = r.motivo; cnj.classList.add('campo-erro'); }
          });
        }
        cnj.addEventListener('input', function () { clearTimeout(timer); timer = setTimeout(checar, 300); });
        checar();
        var erro = el('p', { class: 'form-erro', role: 'alert' });
        cartao.appendChild(erro);
        function guardar() { dados.titulo = titulo.value.trim(); dados.assunto = assunto.value.trim(); dados.cnj = cnj.value.trim(); dados.segredo = chk.checked; }
        rodape(function () { guardar(); passo = 1; desenhar(); }, function () {
          guardar();
          checar().then(function () {
            if (!dados.titulo && !dados.assunto) { titulo.classList.add('campo-erro'); erro.textContent = 'Dê um título ou assunto ao caso.'; titulo.focus(); return; }
            if (!cnjOk) { cnj.focus(); erro.textContent = 'Corrija o número do processo ou deixe em branco.'; return; }
            passo = 3;
            desenhar();
          });
        });
        titulo.focus();
      }

      function passoConferir() {
        cartao.appendChild(el('h1', { class: 'titulo-pagina', text: 'Tudo certo?' }));
        cartao.appendChild(el('p', { class: 'subtitulo', text: 'É assim que as pastas vão ficar. Os nomes das pastas são simplificados (sem acentos e espaços).' }));
        var areaNome = WA.nomeDaArea(dados.area);
        var pre = el('pre', 'previa');
        var cnjOuOrdem = dados.cnj || (new Date().getFullYear() + '-001');
        pre.appendChild(document.createTextNode(WA.estado.indice.raiz.split(/[\\/]/).pop() + '/\n'));
        pre.appendChild(el('span', { class: 'pasta-nome', text: '  ' + areaNome + '/\n' }));
        pre.appendChild(el('span', { class: 'pasta-nome', text: '    ' + dados.nome + '/' }));
        pre.appendChild(el('span', { class: 'faint', text: '   ← ' + (existente ? 'ficha do cliente já existe' : 'ficha única do cliente') + '\n' }));
        pre.appendChild(el('span', { class: 'pasta-nome', text: '      ' + cnjOuOrdem + '-' + (dados.assunto || dados.titulo).toLowerCase().slice(0, 24) + '/\n' }));
        ['caso.json · CLAUDE.md · DOSSIE.md · HANDOFF.md · PRAZOS.md', 'pecas/  documentos/  autos-md/  provas/', 'decisoes/  audiencias/  comunicacoes/  honorarios/'].forEach(function (l) { pre.appendChild(el('span', { class: 'faint', text: '        ' + l + '\n' })); });
        cartao.appendChild(pre);
        var erro = el('p', { class: 'form-erro', role: 'alert' });
        cartao.appendChild(erro);
        var criando = false;
        rodape(function () { passo = 2; desenhar(); }, function (e) {
          if (criando) return;
          criando = true;
          var btn = e.currentTarget;
          btn.disabled = true;
          erro.textContent = '';
          var cliente = existente ? Promise.resolve({ id: existente.id }) : WA.post('/api/clientes', { tipo: dados.tipo, nome: dados.nome, documento: dados.documento || undefined, areas: [dados.area] });
          cliente.then(function (c) {
            return WA.post('/api/casos', { clienteId: c.id, area: dados.area, titulo: dados.titulo || dados.assunto, assunto: dados.assunto || dados.titulo, numeroCnj: dados.cnj || undefined, privacidade: { segredoDeJustica: dados.segredo } });
          }).then(function (caso) {
            return WA.recarregar().then(function () { WA.toast('Caso criado.'); WA.ir('#/k/' + caso.id); });
          }).catch(function (err) {
            criando = false;
            btn.disabled = false;
            erro.textContent = err.message;
            if (err.codigo === 'cnj-invalido') { passo = 2; desenhar(); var m = cartao.querySelector('.dica'); if (m) { m.className = 'form-erro'; m.textContent = err.message; } }
          });
        }, 'Criar');
      }
      desenhar();
    });
  };

  // ---------- Catalogar ----------
  T.catalogar = function (view) {
    var p = pagina(view);
    p.appendChild(migalhas([{ texto: 'Início', href: '#/' }, { texto: 'Catalogar pastas' }]));
    var cab = el('div', 'cabeca-pagina');
    var t = el('div');
    t.appendChild(el('h1', { class: 'titulo-pagina', text: 'Catalogar pastas existentes' }));
    t.appendChild(el('p', { class: 'subtitulo', text: '"Adotar no lugar" cria só o arquivo caso.json dentro da pasta. Nada é movido, renomeado ou apagado.' }));
    cab.appendChild(t);
    var ac = el('div', 'cabeca-acoes');
    ac.appendChild(WA.botao('Procurar de novo', '', function () { WA.post('/api/indice/atualizar').then(function () { return WA.recarregar(); }).then(function () { WA.limpar(view); T.catalogar(view); }).catch(WA.erro); }));
    cab.appendChild(ac);
    p.appendChild(cab);
    var lista = el('div', 'conversas');
    p.appendChild(lista);
    var itens = WA.estado.indice.naoCatalogadas;
    if (!itens.length) {
      var v = el('div', 'vazio vazio-pequeno');
      v.appendChild(WA.ilustracao('pasta-vazia', ''));
      v.appendChild(el('h2', { text: 'Nenhuma pasta para catalogar' }));
      v.appendChild(el('p', { text: 'Tudo o que está dentro das pastas de áreas já tem caso.json. Para adotar uma pasta de outro lugar, escolha-a como raiz nas Configurações.' }));
      lista.appendChild(v);
      return undefined;
    }
    itens.forEach(function (n, i) {
      var c = el('div', { class: 'candidato entra', vars: { '--i': String(i) } });
      var e = el('div');
      e.appendChild(el('h3', { text: n.nome }));
      e.appendChild(el('div', { class: 'sugestao', text: 'Sugestão: ' + (n.area ? WA.nomeDaArea(n.area) : 'área a escolher') + ' · cliente ' + n.nomeCliente }));
      c.appendChild(e);
      var ac2 = el('div', 'acoes');
      var form = el('div', { class: 'form-adotar oculto' });
      ac2.appendChild(WA.botao('Adotar no lugar', 'btn-primario btn-pequeno', function () { form.classList.toggle('oculto'); }));
      ac2.appendChild(WA.botao('Ignorar', 'btn-pequeno', function () { WA.post('/api/catalogar/ignorar', { caminho: n.caminho }).then(function () { return WA.recarregar(); }).then(function () { WA.limpar(view); T.catalogar(view); }).catch(WA.erro); }));
      c.appendChild(ac2);
      c.appendChild(el('div', { class: 'caminho', text: n.caminho }));
      // formulário de adoção
      var selArea = el('select', { 'aria-label': 'Área' });
      WA.estado.indice.areas.forEach(function (a) { selArea.appendChild(el('option', { value: a.id, text: a.nome })); });
      if (n.area) selArea.value = n.area;
      var selTipo = el('select', { 'aria-label': 'Tipo do cliente' }, [el('option', { value: 'PF', text: 'Pessoa física' }), el('option', { value: 'PJ', text: 'Pessoa jurídica' })]);
      var nomeCli = el('input', { class: 'campo', value: n.nomeCliente, 'aria-label': 'Nome do cliente' });
      var titulo = el('input', { class: 'campo', value: n.nome, 'aria-label': 'Título do caso' });
      var cnj = el('input', { class: 'campo mono', placeholder: 'Número do processo (opcional)', 'aria-label': 'Número do processo' });
      var erro = el('p', { class: 'form-erro', role: 'alert' });
      [['Área', selArea], ['Tipo', selTipo], ['Cliente', nomeCli], ['Título do caso', titulo], ['Processo', cnj]].forEach(function (x) {
        var w = el('div');
        w.appendChild(el('span', { class: 'rotulo-campo', text: x[0] }));
        w.firstChild.style.marginTop = '0';
        w.appendChild(x[1]);
        form.appendChild(w);
      });
      var go = WA.botao('Adotar', 'btn-primario', function () {
        go.disabled = true;
        WA.post('/api/catalogar/adotar', { caminho: n.caminho, clienteDir: n.clienteDir, area: selArea.value, cliente: { tipo: selTipo.value, nome: nomeCli.value.trim() }, titulo: titulo.value.trim(), numeroCnj: cnj.value.trim() || undefined })
          .then(function (caso) { return WA.recarregar().then(function () { WA.toast('Caso adotado.'); WA.ir('#/k/' + caso.id); }); })
          .catch(function (err) { go.disabled = false; erro.textContent = err.message; });
      });
      var rod = el('div');
      rod.style.alignSelf = 'end';
      rod.appendChild(go);
      form.appendChild(rod);
      form.appendChild(erro);
      c.appendChild(form);
      lista.appendChild(c);
    });
    return undefined;
  };
})();
