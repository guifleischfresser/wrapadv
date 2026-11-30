/* Telas: Boas-vindas (primeira execução) e Configurações. */
(function () {
  'use strict';
  var WA = window.WA;
  var el = WA.el;
  var T = WA.telas = WA.telas || {};

  var DESCRICAO_MODO = {
    perguntar: 'O Claude pede a sua permissão antes de gravar ou editar qualquer peça. É o mais cauteloso.',
    aceitarEdicoes: 'Edições nas peças passam sem perguntar. O resto (outros casos, honorários, conectores) continua pedindo.',
    planejar: 'O Claude só propõe um plano e espera a sua aprovação. Nada é gravado.',
    automatico: 'O Claude decide sozinho o que fazer, sem perguntar a cada passo. É o padrão. Originais, honorários, outros casos, conectores e o acervo continuam travados.',
  };
  var AVISO_AUTOMATICO = 'No modo Automático o Claude faz alterações sem perguntar a cada uma. Use só se você acompanha a conversa. Originais, honorários, outros casos e conectores continuam protegidos.';
  var AVISO_TREINAMENTO = 'Recomendamos desligar o uso dos seus dados para treinamento na sua conta Claude (claude.ai → Configurações → Privacidade).';

  function verificacao(ok, titulo, sub) {
    var v = el('div', 'verificacao ' + (ok ? 'ok' : 'falta'));
    var m = el('span', 'marca-status');
    m.appendChild(WA.icone(ok ? 'ok' : 'alerta'));
    v.appendChild(m);
    var t = el('div');
    t.appendChild(el('div', { text: titulo }));
    if (sub) t.appendChild(el('div', { class: 'sub', text: sub }));
    v.appendChild(t);
    return v;
  }

  function checagemCli(cli) {
    var itens = [];
    if (!cli.encontrado) {
      itens.push(verificacao(false, 'Claude Code não encontrado', 'Instale o Claude Code (docs.claude.com) e abra o WrapAdv de novo. Se ele está em outra pasta, indique o caminho em Configurações → Claude Code.'));
      return itens;
    }
    itens.push(verificacao(cli.versaoOk, cli.versao ? 'Claude Code ' + cli.versao : 'Versão do Claude Code não identificada', cli.versaoOk ? 'Versão compatível (precisa ser ' + (cli.versaoMinima || '2.1.309') + ' ou mais nova).' : (cli.erro || 'Atualize o Claude Code para a versão ' + (cli.versaoMinima || '2.1.309') + ' ou mais nova.')));
    if (cli.versaoOk) itens.push(verificacao(cli.loggedIn === true, cli.loggedIn === true ? 'Você está logado no Claude' : 'Você ainda não entrou na sua conta do Claude', cli.loggedIn === true ? null : 'Abra um terminal, digite claude e siga as instruções para entrar. Depois volte e verifique de novo.'));
    return itens;
  }

  // ---------- Boas-vindas ----------
  T.boasVindas = function (view) {
    var estado = WA.estado.status;
    var p = el('div', 'pagina');
    var bv = el('div', 'bv');
    p.appendChild(bv);
    view.appendChild(p);
    var topo = el('div', 'bv-topo entra');
    topo.appendChild(WA.ilustracao('pasta-laco', 'Pasta fechada com um laço'));
    topo.appendChild(el('h1', { text: 'Vamos montar o seu escritório.' }));
    topo.appendChild(el('p', { text: 'Em três passos: conferir o Claude Code, escolher a pasta dos seus casos e ler dois avisos importantes.' }));
    bv.appendChild(topo);
    var soTestar = WA.faixa('azul', 'Só quer testar, sem ser advogado?', 'O modo demo mostra as subpastas de uma pasta sua como casos fictícios, sem alterar nada nela.');
    soTestar.classList.add('entra');
    soTestar.querySelector('.faixa-corpo').appendChild(WA.link('#/demo', 'Ir para o modo demo'));
    bv.appendChild(soTestar);

    // 1. Claude Code
    var sec1 = el('section', 'entra');
    sec1.appendChild(el('h2', { class: 'secao-titulo', text: '1 · Claude Code' }));
    var ver = el('div', 'verificacoes');
    sec1.appendChild(ver);
    var linhaBtn = el('div', 'cabeca-acoes');
    sec1.appendChild(linhaBtn);
    function verificar() {
      WA.limpar(ver);
      ver.appendChild(verificacao(false, 'Verificando…', null));
      return WA.get('/api/status').then(function (s) {
        WA.limpar(ver);
        checagemCli(s.cli).forEach(function (v) { ver.appendChild(v); });
        if (s.mod && s.mod.detectado) ver.appendChild(verificacao(true, 'Assistente jurídico (mod) encontrado', s.mod.escritorio || null));
        else ver.appendChild(verificacao(false, 'Assistente jurídico (mod) não encontrado', 'É opcional: o WrapAdv funciona sem ele, só não terá as skills jurídicas.'));
        WA.limpar(linhaBtn);
        if (!(s.cli.versaoOk && s.cli.loggedIn)) linhaBtn.appendChild(WA.botao('Verificar de novo', 'btn-pequeno', verificar));
      }).catch(WA.erro);
    }
    bv.appendChild(sec1);
    verificar();

    // 2. Pasta
    var sec2 = el('section', { class: 'secao entra' });
    sec2.appendChild(el('h2', { class: 'secao-titulo', text: '2 · Onde ficam os seus casos' }));
    var opcoes = el('div', { class: 'opcoes-raiz', role: 'radiogroup', 'aria-label': 'Pasta do escritório' });
    var escolha = { acao: 'criar', caminho: estado.raiz.caminho || estado.raiz.sugerida };
    var campoCaminho = el('input', { class: 'campo mono', id: 'bv-caminho', value: escolha.caminho, autocomplete: 'off', spellcheck: 'false', 'aria-describedby': 'bv-dica' });
    var opts = [];
    if (estado.mod && estado.mod.escritorio) opts.push({ acao: 'adotar', caminho: estado.mod.escritorio, titulo: 'Usar a pasta do assistente jurídico', texto: 'Encontramos a sua pasta ESCRITORIO. Usamos como está, sem mover nada.', pasta: 'trabalhista' });
    opts.push({ acao: 'adotar', caminho: '', titulo: 'Adotar no lugar uma pasta que já tenho', texto: 'Aponte para a pasta onde você já guarda seus casos. Nenhum arquivo é movido ou alterado.', livre: true, pasta: 'civel' });
    opts.push({ acao: 'criar', caminho: estado.raiz.sugerida, titulo: 'Criar uma pasta nova', texto: 'Começa do zero, com a estrutura de áreas, clientes e casos.', livre: true, pasta: 'familia-e-sucessoes' });
    var selecionada = opts[opts.length - 1];
    var botoes = [];
    var avisoNuvem = el('div');
    var erro = el('p', { class: 'form-erro', role: 'alert' });
    var timer = null;
    function checarNuvem() {
      clearTimeout(timer);
      timer = setTimeout(function () {
        WA.get('/api/nuvem?caminho=' + encodeURIComponent(campoCaminho.value)).then(function (n) {
          WA.limpar(avisoNuvem);
          if (n.emNuvem) avisoNuvem.appendChild(WA.faixa('amarelo', 'Pasta na nuvem (' + n.servico + ')', 'Funciona, mas os arquivos dos clientes serão sincronizados com a nuvem. Prefira uma pasta só do seu computador, se puder.'));
        }).catch(function () {});
      }, 250);
    }
    function marcarOpcao(o, b) {
      selecionada = o;
      botoes.forEach(function (x) { x.setAttribute('aria-checked', x === b ? 'true' : 'false'); });
      escolha.acao = o.acao;
      if (!o.livre) campoCaminho.value = o.caminho;
      else if (o.caminho) campoCaminho.value = o.caminho;
      else if (campoCaminho.value === estado.raiz.sugerida) campoCaminho.value = '';
      campoCaminho.readOnly = !o.livre;
      campoCaminho.focus();
      checarNuvem();
    }
    opts.forEach(function (o) {
      var b = el('button', { class: 'opcao-raiz', type: 'button', role: 'radio', 'aria-checked': o === selecionada ? 'true' : 'false' });
      b.appendChild(WA.pasta(o.pasta, 38));
      var d = el('div');
      d.appendChild(el('strong', { text: o.titulo }));
      d.appendChild(el('span', { text: o.texto }));
      b.appendChild(d);
      b.addEventListener('click', function () { marcarOpcao(o, b); });
      botoes.push(b);
      opcoes.appendChild(b);
    });
    sec2.appendChild(opcoes);
    sec2.appendChild(el('label', { class: 'rotulo-campo', for: 'bv-caminho', text: 'Caminho da pasta' }));
    sec2.appendChild(campoCaminho);
    sec2.appendChild(el('p', { class: 'dica', id: 'bv-dica', text: 'Cole o caminho completo, por exemplo C:\\Users\\voce\\Escritório (Windows), /Users/voce/Escritorio (Mac) ou /home/voce/escritorio (Linux).' }));
    campoCaminho.addEventListener('input', checarNuvem);
    sec2.appendChild(avisoNuvem);
    sec2.appendChild(erro);
    bv.appendChild(sec2);
    checarNuvem();

    // 3. Avisos
    var sec3 = el('section', 'secao entra');
    sec3.appendChild(el('h2', { class: 'secao-titulo', text: '3 · Antes de começar' }));
    var caixa = el('div', 'caixa-aviso');
    caixa.appendChild(el('h3', { text: 'Sigilo profissional e consentimento do cliente' }));
    caixa.appendChild(el('p', { text: 'Quando você trabalha com o Claude, o texto das suas mensagens e o conteúdo dos arquivos que ele lê são enviados à Anthropic para gerar as respostas. Antes de usar com dados de um cliente, informe-o sobre o uso de inteligência artificial e registre o consentimento (Rec. CFOAB 001/2024). O WrapAdv avisa em cada caso em que isso ainda não foi registrado.' }));
    sec3.appendChild(caixa);
    sec3.appendChild(WA.faixa('amarelo', 'Treinamento de modelos', AVISO_TREINAMENTO + ' Para dados de clientes, prefira um plano comercial (Team, Enterprise ou API).'));
    var ciente = el('label', { class: 'dica' });
    var chk = el('input', { type: 'checkbox' });
    chk.checked = Boolean(estado.avisoTreinamento && estado.avisoTreinamento.visto);
    ciente.appendChild(chk);
    ciente.appendChild(document.createTextNode(' Li os avisos'));
    ciente.style.cssText = 'display:flex;gap:8px;align-items:center';
    sec3.appendChild(ciente);
    sec3.appendChild(el('p', { class: 'dica', text: 'Estes avisos não bloqueiam nada; são só um lembrete.' }));
    bv.appendChild(sec3);

    var fim = el('div', 'rodape-form');
    fim.appendChild(estado.raiz.definida && estado.raiz.existe ? WA.link('#/', 'Cancelar', 'btn btn-fantasma') : el('span'));
    var ir = WA.botao('Começar', 'btn-primario btn-grande', function () {
      erro.textContent = '';
      ir.disabled = true;
      var acao = selecionada.acao;
      WA.post('/api/raiz', { acao: acao, caminho: campoCaminho.value.trim() }).then(function () {
        return WA.put('/api/config', { avisoTreinamentoVisto: chk.checked }).catch(function () {});
      }).then(function () { return WA.recarregar(); }).then(function () { WA.ir('#/'); }).catch(function (err) {
        ir.disabled = false;
        erro.textContent = err.message;
        if (err.codigo === 'usar-adotar') {
          var alvo = opts.filter(function (o) { return o.acao === 'adotar' && o.livre; })[0];
          marcarOpcao(alvo, botoes[opts.indexOf(alvo)]);
          campoCaminho.value = campoCaminho.value || '';
        }
      });
    });
    fim.appendChild(ir);
    bv.appendChild(fim);
    return undefined;
  };

  // ---------- Configurações ----------
  function linha(rotulo, valor, mono) {
    var l = el('div', 'linha-config');
    l.appendChild(el('span', { text: rotulo }));
    var v = el('span', { class: 'valor' + (mono === false ? ' ui' : '') });
    if (typeof valor === 'string') v.textContent = valor; else v.appendChild(valor);
    l.appendChild(v);
    return l;
  }
  function secao(id, titulo, texto) {
    var s = el('section', { class: 'config-secao', id: 'cfg-' + id });
    s.appendChild(el('h2', { text: titulo }));
    if (texto) s.appendChild(el('p', { text: texto }));
    return s;
  }

  T.config = function (view) {
    return Promise.all([WA.get('/api/status'), WA.get('/api/config'), WA.get('/api/integracoes')]).then(function (r) {
      var st = r[0];
      var cfg = r[1];
      var integ = r[2];
      WA.estado.status = st;
      var p = el('div', 'pagina');
      view.appendChild(p);
      var cab = el('div', 'cabeca-pagina');
      var t = el('div');
      t.appendChild(el('h1', { class: 'titulo-pagina', text: 'Configurações' }));
      t.appendChild(el('p', { class: 'subtitulo', text: 'Tudo fica no seu computador. Nada aqui é enviado a lugar nenhum.' }));
      cab.appendChild(t);
      p.appendChild(cab);
      var lay = el('div', 'config-layout');
      var indice = el('nav', { class: 'config-indice', 'aria-label': 'Seções' });
      var corpo = el('div', 'config-corpo');
      lay.appendChild(indice);
      lay.appendChild(corpo);
      p.appendChild(lay);
      var secoes = [];
      function add(s, titulo) { secoes.push([s.id, titulo]); corpo.appendChild(s); }

      // Modo demo
      var demo = st.demo;
      var sD = secao('demo', 'Modo demo', 'Para testar sem ser advogado: as subpastas de uma pasta sua viram casos fictícios, e o WrapAdv nunca grava nelas. A preferência fica em config.json, no seu computador.');
      sD.appendChild(linha('Situação', demo.ativo ? 'Ligado' : 'Desligado', false));
      sD.appendChild(linha('Pasta raiz do demo', demo.raiz || 'Não definida', true));
      if (demo.forcadoPorAmbiente) sD.appendChild(WA.faixa('info', 'Forçado por WRAPADV_DEMO=1', 'Para desligar, feche o app, tire a variável de ambiente e abra de novo.'));
      var acD = el('div', 'cabeca-acoes');
      acD.style.marginTop = '14px';
      if (!demo.forcadoPorAmbiente) {
        acD.appendChild(WA.botao(demo.ativo ? 'Desligar o modo demo' : 'Ligar o modo demo', demo.ativo ? '' : 'btn-primario', function () {
          WA.put('/api/demo', { ativo: !demo.ativo }).then(function () { return WA.recarregar(); }).then(function () { WA.ir(demo.ativo ? '#/' : '#/demo'); }).catch(WA.erro);
        }));
      }
      if (demo.ativo) acD.appendChild(WA.link('#/demo', 'Escolher a pasta raiz', 'btn'));
      sD.appendChild(acD);
      add(sD, 'Modo demo');

      // Estilo de escrita
      var s1 = secao('estilo', 'Estilo de escrita', 'O Claude aprende o seu jeito de redigir a partir das suas peças e modelos.');
      if (st.mod.detectado) {
        s1.appendChild(el('p', { text: 'Com o assistente jurídico instalado, peça numa conversa de qualquer caso: "aprenda o meu estilo". Ele lê as peças que você colocar em ESTILO/amostras (somente leitura) e grava o perfil em ESTILO/perfil-de-escrita.md, que o WrapAdv passa a mandar em toda conversa. O perfil não pode ter CPF, CNPJ nem número de processo.' }));
      } else {
        s1.appendChild(el('div', { class: 'placeholder', text: 'O aprendizado de estilo vem com o assistente jurídico (veja a seção Assistente jurídico). Sem ele, você pode escrever o ESTILO/perfil-de-escrita.md à mão: o WrapAdv já o manda em toda conversa.' }));
      }
      add(s1, 'Estilo de escrita');

      // Áreas
      var s2 = secao('areas', 'Áreas', 'As pastas de primeiro nível do escritório. Áreas com sigilo reforçado deixam os avisos dos cartões mais fortes.');
      WA.estado.indice.areas.forEach(function (a) {
        var v = el('span', { class: 'valor ui' });
        v.appendChild(document.createTextNode(WA.plural(a.casos, 'caso', 'casos') + (a.sigiloReforcado ? ' · ' : '')));
        if (a.sigiloReforcado) v.appendChild(el('span', { class: 'selo-sigilo', text: 'Sigilo reforçado' }));
        var l = el('div', 'linha-config');
        var rot = el('span');
        rot.style.cssText = 'display:flex;gap:10px;align-items:center';
        rot.appendChild(el('span', { class: 'ponto', vars: { background: WA.corDaArea(a.id), width: '10px', height: '10px', 'border-radius': '3px' } }));
        rot.appendChild(document.createTextNode(a.nome));
        l.appendChild(rot);
        l.appendChild(v);
        s2.appendChild(l);
      });
      if (!demo.ativo) add(s2, 'Áreas');

      // Pasta raiz
      var s3 = secao('raiz', 'Pasta raiz', 'A pasta que contém as áreas, os clientes e os casos.');
      s3.appendChild(linha('Pasta', st.raiz.caminho || 'Não definida', true));
      if (st.raiz.nuvem && st.raiz.nuvem.emNuvem) s3.appendChild(WA.faixa('amarelo', 'Pasta na nuvem (' + st.raiz.nuvem.servico + ')', st.raiz.nuvem.aviso));
      s3.appendChild(linha('Casos encontrados', String(WA.estado.indice.casos.length), false));
      var ac3 = el('div', 'cabeca-acoes');
      ac3.style.marginTop = '14px';
      ac3.appendChild(WA.link('#/boas-vindas', 'Trocar a pasta', 'btn'));
      ac3.appendChild(WA.link('#/catalogar', 'Catalogar pastas', 'btn'));
      ac3.appendChild(WA.botao('Reler as pastas', '', function () { WA.post('/api/indice/atualizar').then(function () { return WA.recarregar(); }).then(function () { WA.toast('Pastas lidas de novo.'); }).catch(WA.erro); }));
      s3.appendChild(ac3);
      if (!demo.ativo) add(s3, 'Pasta raiz');

      // Acervo (somente leitura)
      var acervo = st.acervo;
      var sA = secao('acervo', 'Acervo', 'Pasta com os casos antigos do escritório, fora da pasta raiz. O Claude pode consultá-la quando você pedir, mas é só consulta: nada é gravado, movido ou apagado lá — nem caso.json. Os casos do acervo não são catalogados.');
      sA.appendChild(linha('Pasta', acervo.caminho || acervo.configurado || 'Não definida', true));
      if (acervo.erro) sA.appendChild(WA.faixa('amarelo', 'Acervo desligado', acervo.erro));
      if (acervo.forcadoPorAmbiente) {
        sA.appendChild(WA.faixa('info', 'Forçado por WRAPADV_ACERVO', 'Para mudar ou remover aqui, feche o app, tire a variável de ambiente e abra de novo.'));
      } else {
        var campoAcervo = el('input', { class: 'campo mono', value: acervo.configurado || '', placeholder: 'Caminho absoluto, ex.: C:\\Users\\voce\\Acervo ou /home/voce/acervo', 'aria-label': 'Caminho da pasta do acervo' });
        var rowA = el('div');
        rowA.style.cssText = 'display:flex;gap:10px;margin:14px 0 4px';
        rowA.appendChild(campoAcervo);
        rowA.appendChild(WA.botao('Salvar', 'btn-pequeno', function () {
          WA.put('/api/config', { acervoRaiz: campoAcervo.value.trim() }).then(function () { WA.toast('Acervo salvo (somente leitura).'); return WA.recarregar(); }).catch(WA.erro);
        }));
        if (acervo.configurado) {
          rowA.appendChild(WA.botao('Remover', 'btn-pequeno', function () {
            WA.put('/api/config', { acervoRaiz: null }).then(function () { WA.toast('Acervo removido. Nada foi apagado da pasta.'); return WA.recarregar(); }).catch(WA.erro);
          }));
        }
        sA.appendChild(rowA);
      }
      if (!demo.ativo) add(sA, 'Acervo');

      // Claude Code
      var s4 = secao('claude', 'Claude Code', 'É o programa que o WrapAdv usa para conversar com o Claude dentro de cada caso.');
      var cli = st.cli;
      s4.appendChild(linha('Programa', cli.caminho || 'Não encontrado', true));
      s4.appendChild(linha('Versão', cli.versao ? cli.versao + (cli.versaoOk ? '' : ' (precisa de ' + (cli.versaoMinima || '2.1.309') + ' ou mais nova)') : '—', true));
      s4.appendChild(linha('Login', cli.loggedIn === true ? 'Conectado' : cli.loggedIn === false ? 'Não conectado' : '—', false));
      var campoBin = el('input', { class: 'campo mono', value: cfg.claudeBin || '', placeholder: 'Caminho do claude (deixe vazio para procurar sozinho)', 'aria-label': 'Caminho do programa claude' });
      var salvarBin = WA.botao('Salvar caminho', 'btn-pequeno', function () {
        WA.put('/api/config', { claudeBin: campoBin.value.trim() }).then(function () { WA.toast('Caminho salvo.'); return WA.get('/api/status'); }).catch(WA.erro);
      });
      var rowBin = el('div');
      rowBin.style.cssText = 'display:flex;gap:10px;margin:14px 0 4px';
      rowBin.appendChild(campoBin);
      rowBin.appendChild(salvarBin);
      s4.appendChild(rowBin);
      if (demo.ativo) s4.appendChild(WA.faixa('info', 'Modo fixo no demo', 'Enquanto o demo está ligado, as conversas usam sempre "Perguntar antes de alterar", com gravação bloqueada. A escolha abaixo vale para o modo advogado.'));
      s4.appendChild(el('h3', { text: 'Modo padrão' }));
      s4.lastChild.style.cssText = 'font-size:15px;margin-top:22px';
      s4.appendChild(el('p', { text: 'Como o Claude pede permissão quando você não escolheu um modo para o caso. Cada caso pode ter o seu.' }));
      s4.lastChild.style.cssText = 'color:var(--cinza-600);font-size:14px;margin:4px 0 0';
      var radios = el('div', { class: 'radio-modos', role: 'radiogroup', 'aria-label': 'Modo padrão' });
      var avisoModo = el('div');
      var atual = cfg.modoPadraoEfetivo;
      function mostrarAvisoModo() {
        WA.limpar(avisoModo);
        if (atual === 'automatico') avisoModo.appendChild(WA.faixa('amarelo', 'Modo Automático', AVISO_AUTOMATICO));
      }
      var rbs = [];
      st.modos.forEach(function (m) {
        var b = el('button', { class: 'radio-modo', type: 'button', role: 'radio', 'aria-checked': m.chave === atual ? 'true' : 'false' });
        b.appendChild(el('span', 'bolinha'));
        var d = el('div');
        var forte = el('strong', { text: m.rotulo });
        if (m.chave === 'automatico') forte.appendChild(el('span', { class: 'chip chip-azul', text: 'padrão de fábrica' }));
        if (forte.lastChild !== forte.firstChild) forte.lastChild.style.marginLeft = '10px';
        d.appendChild(forte);
        d.appendChild(el('span', { text: DESCRICAO_MODO[m.chave] || '' }));
        b.appendChild(d);
        b.addEventListener('click', function () {
          WA.put('/api/config', { modoPadrao: m.chave }).then(function () {
            atual = m.chave;
            rbs.forEach(function (x) { x.setAttribute('aria-checked', x === b ? 'true' : 'false'); });
            mostrarAvisoModo();
            WA.toast('Modo padrão: ' + m.rotulo);
          }).catch(WA.erro);
        });
        rbs.push(b);
        radios.appendChild(b);
      });
      s4.appendChild(radios);
      mostrarAvisoModo();
      s4.appendChild(avisoModo);
      add(s4, 'Claude Code');

      // Conectores
      var s5 = secao('conectores', 'Conectores', 'Serviços ligados à sua conta do Claude (e-mail, agenda, drive e outros).');
      s5.appendChild(WA.faixa('azul', 'Conectores sempre pedem permissão', 'Cada uso de um conector aparece como um cartão, com o aviso de que dados do caso podem sair do seu computador e os parâmetros exatos do pedido. Ferramentas de envio, exclusão ou compartilhamento valem uma vez por vez.'));
      s5.appendChild(el('p', { text: 'Para desligar um conector de vez, remova-o em claude.ai → Configurações → Conectores. A lista dos que estão ativos aparece no começo de cada conversa.' }));
      add(s5, 'Conectores');

      // Integrações (DataJud e Jusbrasil)
      var sI = secao('integracoes', 'Integrações', 'Buscar as movimentações de um processo direto da fonte. A consulta só acontece quando você clica em "Buscar movimentações" na tela do caso, e só o número do processo sai do seu computador. As chaves ficam guardadas aqui, fora das pastas do escritório, e o Claude não tem acesso a elas.');
      function blocoChave(opcoes) {
        var info = integ[opcoes.id];
        var b = el('div');
        b.appendChild(el('h3', { text: opcoes.titulo }));
        b.lastChild.style.cssText = 'font-size:15px;margin-top:18px';
        b.appendChild(el('p', { text: opcoes.texto }));
        b.lastChild.style.cssText = 'color:var(--cinza-600);font-size:14px;margin:4px 0 0';
        var sit = info.configurada ? 'Configurada (' + info.final + ')' + (info.origem === 'ambiente' ? ', pela variável de ambiente' : '') : 'Não configurada';
        b.appendChild(linha('Situação', sit, false));
        var campo = el('input', { class: 'campo mono', type: 'password', autocomplete: 'off', placeholder: opcoes.placeholder, 'aria-label': opcoes.rotulo });
        var row = el('div');
        row.style.cssText = 'display:flex;gap:10px;margin:14px 0 4px;flex-wrap:wrap';
        row.appendChild(campo);
        row.appendChild(WA.botao('Salvar', 'btn-pequeno', function () {
          var v = campo.value.trim();
          if (!v) return WA.toast('Cole a chave antes de salvar.');
          var corpo = {};
          corpo[opcoes.id] = {};
          corpo[opcoes.id][opcoes.campo] = v;
          return WA.put('/api/integracoes', corpo).then(function () { WA.toast('Guardado.'); return WA.recarregar(); }).catch(WA.erro);
        }));
        if (info.configurada && info.origem === 'arquivo') {
          row.appendChild(WA.botao('Apagar', 'btn-pequeno', function () {
            var corpo = {};
            corpo[opcoes.id] = {};
            corpo[opcoes.id][opcoes.campo] = null;
            return WA.put('/api/integracoes', corpo).then(function () { WA.toast('Apagado.'); return WA.recarregar(); }).catch(WA.erro);
          }));
        }
        if (opcoes.testar && info.configurada) {
          row.appendChild(WA.botao('Testar', 'btn-pequeno', function () {
            return WA.post(opcoes.testar).then(function () { WA.toast('A chave funciona.'); }).catch(WA.erro);
          }));
        }
        b.appendChild(row);
        return b;
      }
      sI.appendChild(blocoChave({
        id: 'datajud', campo: 'chave', titulo: 'DataJud (CNJ), gratuito',
        texto: 'Base pública do CNJ com as movimentações dos tribunais. Copie a "chave pública" (APIKey) que o CNJ publica na página Acesso da wiki do DataJud e cole aqui. O CNJ troca essa chave de tempos em tempos: se a consulta parar de funcionar, cole a nova.',
        placeholder: 'Chave pública do DataJud', rotulo: 'Chave pública do DataJud', testar: '/api/integracoes/datajud/testar',
      }));
      sI.appendChild(blocoChave({
        id: 'jusbrasil', campo: 'token', titulo: 'Jusbrasil Soluções, precisa de contrato',
        texto: 'Só funciona com um contrato da API do Jusbrasil em nome do seu escritório, com o módulo de consulta de processos habilitado. O token vem do Jusbrasil junto com o contrato. Sem contrato, use o DataJud.',
        placeholder: 'Token da API do Jusbrasil', rotulo: 'Token da API do Jusbrasil',
      }));
      if (!demo.ativo) add(sI, 'Integrações');

      // Mod
      var s6 = secao('mod', 'Assistente jurídico', 'Conjunto opcional de skills e regras para o trabalho jurídico (estilo de escrita, memória de preferências, checagem de jurisprudência, prazos), instalado à parte.');
      s6.appendChild(linha('Situação', st.mod.detectado ? 'Instalado e ligado às conversas do WrapAdv' : 'Não encontrado', false));
      if (st.mod.detectado) {
        s6.appendChild(el('p', { text: 'Nas conversas do WrapAdv o assistente usa as pastas deste escritório (área, cliente, caso) e a fase de cada caso. Casos novos e mudanças de fase continuam sendo feitos aqui no WrapAdv. A memória dele fica em MEMORIA/ e o perfil de escrita em ESTILO/, sem dados de clientes.' }));
      } else {
        s6.appendChild(el('div', { class: 'placeholder', text: 'Instale o assistente jurídico pelo repositório dele (assistente-juridico-claude). Quando ele estiver instalado, o WrapAdv liga os dois sozinho. O WrapAdv funciona sem ele.' }));
      }
      add(s6, 'Assistente jurídico');

      // Privacidade
      var s7 = secao('privacidade', 'Privacidade e retenção');
      var ul = el('ul', 'lista-simples');
      [
        'O que vai para a Anthropic: as suas mensagens, os CLAUDE.md do caso, o conteúdo dos arquivos que o Claude lê e o resultado das ferramentas. O WrapAdv não tem servidor próprio nem telemetria.',
        AVISO_TREINAMENTO,
        'As conversas com o Claude ficam guardadas pelo Claude Code por 30 dias. As conversas do WrapAdv ficam em ~/.wrapadv até o caso ser arquivado.',
        'Pastas de sistema do Claude Code podem guardar cópias: ~/.claude/backups, shell-snapshots e ~/.claude/plans (modo "Só planejar").',
        'Use disco criptografado (BitLocker, FileVault ou LUKS). Os arquivos do WrapAdv têm permissão restrita ao seu usuário.',
      ].forEach(function (x) { ul.appendChild(el('li', { text: x })); });
      s7.appendChild(ul);
      add(s7, 'Privacidade e retenção');

      // Backup
      var s8 = secao('backup', 'Backup', 'Cópia cifrada da raiz e das conversas.');
      s8.appendChild(el('div', { class: 'placeholder', text: 'Chega na Fase 4. Enquanto isso, mantenha o backup normal do seu computador.' }));
      add(s8, 'Backup');

      // Sobre
      var s9 = secao('sobre', 'Sobre');
      s9.appendChild(linha('WrapAdv', st.app.versao, true));
      s9.appendChild(linha('Plataforma', st.app.plataforma, true));
      var cred = el('ul', 'lista-simples');
      [
        'Código de base adaptado do claude-code-wrap (MIT, mesmo autor). Veja o arquivo NOTICE.',
        'Bibliotecas: marked e DOMPurify. Fontes: Instrument Sans, Newsreader e JetBrains Mono (licença OFL).',
        'O WrapAdv não é um produto da Anthropic. Claude e Claude Code são marcas da Anthropic.',
      ].forEach(function (x) { cred.appendChild(el('li', { text: x })); });
      s9.appendChild(cred);
      add(s9, 'Sobre');

      secoes.forEach(function (s) { indice.appendChild(WA.link('#', s[1])); });
      indice.querySelectorAll('a').forEach(function (a, i) {
        a.addEventListener('click', function (e) { e.preventDefault(); document.getElementById(secoes[i][0]).scrollIntoView({ behavior: 'smooth', block: 'start' }); });
      });
    });
  };
})();
