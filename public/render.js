/* Origem: guifleischfresser/claude-code-wrap@430b050 (public/render.js), MIT. Adaptado para o WrapAdv:
   sem destaque de código, cartões de permissão do plano §5.6 (textos montados pelo servidor),
   aviso de bloqueio e chips de menção. Todo conteúdo do Claude é tratado como não confiável. */
(function () {
  'use strict';
  var WA = window.WA;
  var el = WA.el;

  DOMPurify.addHook('afterSanitizeAttributes', function (node) {
    if (node.tagName === 'A') {
      node.setAttribute('target', '_blank');
      node.setAttribute('rel', 'noopener noreferrer');
    }
  });

  function markdown(text) {
    var div = el('div', 'md');
    var html = marked.parse(String(text || ''), { gfm: true, breaks: false });
    div.innerHTML = DOMPurify.sanitize(html, { FORBID_TAGS: ['style', 'form', 'input', 'button', 'textarea', 'select', 'img'], FORBID_ATTR: ['style'] });
    return div;
  }

  function codeBlock(text) {
    var pre = el('pre', 'code');
    pre.appendChild(el('code', { text: String(text === undefined || text === null ? '' : text) }));
    return pre;
  }

  function shortPath(p) {
    if (!p) return '';
    var parts = String(p).split(/[\\/]/);
    return parts.length > 3 ? '…/' + parts.slice(-3).join('/') : String(p);
  }

  function diffView(oldText, newText) {
    var lines = WrapDiff.withContext(WrapDiff.diffLines(oldText, newText), 3);
    var box = el('div', 'diff');
    lines.forEach(function (l) {
      var cls = l.type === '+' ? 'add' : l.type === '-' ? 'del' : l.type === '…' ? 'gap' : 'ctx';
      var row = el('div', 'diff-line ' + cls);
      row.appendChild(el('span', { class: 'diff-sign', text: l.type === '…' ? '⋯' : l.type }));
      row.appendChild(el('span', { class: 'diff-text', text: l.text }));
      box.appendChild(row);
    });
    if (!lines.length) box.appendChild(el('div', { class: 'diff-line gap', text: '(sem alterações)' }));
    return box;
  }

  var NOMES = { Read: 'Ler', Edit: 'Editar', Write: 'Gravar', MultiEdit: 'Editar', Glob: 'Procurar arquivos', Grep: 'Procurar texto', Bash: 'Comando', WebFetch: 'Abrir página', WebSearch: 'Pesquisar na internet', TodoWrite: 'Lista de tarefas', Task: 'Ajudante', Agent: 'Ajudante' };
  function nomeFerramenta(n) {
    if (NOMES[n]) return NOMES[n];
    if (/^mcp__/.test(n)) return String(n).split('__').slice(1).join(' › ');
    return n;
  }

  function toolSummary(name, input) {
    input = input || {};
    switch (name) {
      case 'Bash': return String(input.description || input.command || '').split('\n')[0];
      case 'Edit': case 'MultiEdit': case 'Write': case 'Read': case 'NotebookEdit': return shortPath(input.file_path || input.notebook_path);
      case 'Grep': return (input.pattern || '') + (input.path ? '  em ' + shortPath(input.path) : '');
      case 'Glob': return input.pattern || '';
      case 'WebFetch': return input.url || '';
      case 'WebSearch': return input.query || '';
      case 'Task': case 'Agent': return input.description || '';
      case 'TodoWrite': return (input.todos || []).length + ' itens';
      default: return '';
    }
  }

  function toolInputView(name, input) {
    input = input || {};
    var wrap = el('div', 'tool-input');
    if (name === 'Edit') {
      wrap.appendChild(el('div', { class: 'tool-path', text: input.file_path || '' }));
      wrap.appendChild(diffView(input.old_string, input.new_string));
    } else if (name === 'MultiEdit') {
      wrap.appendChild(el('div', { class: 'tool-path', text: input.file_path || '' }));
      (input.edits || []).forEach(function (e) { wrap.appendChild(diffView(e.old_string, e.new_string)); });
    } else if (name === 'Write') {
      wrap.appendChild(el('div', { class: 'tool-path', text: input.file_path || '' }));
      wrap.appendChild(diffView('', input.content));
    } else if (name === 'Bash') {
      wrap.appendChild(codeBlock('$ ' + (input.command || '')));
    } else if (name === 'TodoWrite') {
      var ul = el('ul', 'todos');
      (input.todos || []).forEach(function (t) {
        var mark = t.status === 'completed' ? '✓' : t.status === 'in_progress' ? '◐' : '○';
        ul.appendChild(el('li', { class: 'todo ' + (t.status || ''), text: mark + ' ' + (t.content || t.activeForm || '') }));
      });
      wrap.appendChild(ul);
    } else if (name === 'ExitPlanMode' && input.plan) {
      wrap.appendChild(markdown(input.plan));
    } else {
      wrap.appendChild(codeBlock(JSON.stringify(input, null, 2)));
    }
    return wrap;
  }

  function resultText(content) {
    if (typeof content === 'string') return content;
    if (Array.isArray(content)) return content.map(function (c) { return c && c.type === 'text' ? c.text : c && c.type ? '[' + c.type + ']' : ''; }).join('\n');
    return content === undefined || content === null ? '' : JSON.stringify(content, null, 2);
  }

  function fmtDuration(ms) {
    if (typeof ms !== 'number') return null;
    if (ms < 1000) return ms + ' ms';
    var s = ms / 1000;
    if (s < 60) return s.toFixed(1).replace('.', ',') + ' s';
    return Math.floor(s / 60) + ' min ' + Math.round(s % 60) + ' s';
  }

  /**
   * @param {HTMLElement} container área rolável das mensagens
   * @param {{ onDecide: (permId: string, body: object) => Promise<void> }} hooks
   */
  function createRenderer(container, hooks) {
    var tools = {};
    var perms = {};
    var streaming = null;

    function stick() { return container.scrollHeight - container.scrollTop - container.clientHeight < 140; }
    function add(node) {
      var keep = stick();
      container.appendChild(node);
      if (streaming && streaming.el !== node && streaming.el.parentNode) container.appendChild(streaming.el);
      if (keep) container.scrollTop = container.scrollHeight;
      return node;
    }
    function clear() { WA.limpar(container); tools = {}; perms = {}; streaming = null; }

    function userMsg(entry) {
      var m = el('div', 'msg msg-user');
      var b = el('div', 'bubble');
      b.appendChild(el('div', { class: 'bubble-texto', text: entry.text }));
      if (entry.mencoes && entry.mencoes.length) {
        var chips = el('div', 'bubble-chips');
        entry.mencoes.forEach(function (c) { chips.appendChild(el('span', { class: 'chip chip-caso', text: '@ ' + c.titulo })); });
        b.appendChild(chips);
      }
      m.appendChild(b);
      add(m);
    }

    function assistantText(text) {
      if (!text || !text.trim()) return;
      var m = el('div', 'msg msg-assistant');
      m.appendChild(el('div', { class: 'autor', text: 'Claude' }));
      m.appendChild(markdown(text));
      add(m);
    }

    function toolUse(block) {
      var card = el('details', 'msg tool');
      if (block.name === 'Edit' || block.name === 'Write' || block.name === 'MultiEdit') card.open = true;
      var sum = el('summary', 'tool-head');
      sum.appendChild(el('span', { class: 'tool-name', text: nomeFerramenta(block.name) }));
      sum.appendChild(el('span', { class: 'tool-sum', text: toolSummary(block.name, block.input) }));
      var status = el('span', { class: 'tool-status running', text: '…' });
      sum.appendChild(status);
      card.appendChild(sum);
      var body = el('div', 'tool-body');
      body.appendChild(toolInputView(block.name, block.input));
      card.appendChild(body);
      tools[block.id] = { card: card, status: status, body: body };
      add(card);
    }

    function toolResult(block) {
      var t = tools[block.tool_use_id];
      if (!t) return;
      var text = resultText(block.content);
      t.status.textContent = block.is_error ? 'não feito' : 'feito';
      t.status.className = 'tool-status ' + (block.is_error ? 'error' : 'ok');
      if (block.is_error) t.card.classList.add('is-error');
      if (text) {
        var res = el('div', 'tool-result');
        res.appendChild(el('div', { class: 'tool-result-label', text: block.is_error ? 'Erro' : 'Resultado' }));
        res.appendChild(el('pre', { class: 'output', text: text }));
        t.body.appendChild(res);
      }
    }

    function finishRunningTools() {
      Object.keys(tools).forEach(function (id) {
        var t = tools[id];
        if (t.status.classList.contains('running')) { t.status.textContent = '—'; t.status.className = 'tool-status idle'; }
      });
    }

    function resultLine(ev) {
      var parts = [ev.is_error ? 'Terminou com erro' : 'Concluído'];
      var dur = fmtDuration(ev.duration_ms);
      if (dur) parts.push(dur);
      add(el('div', { class: 'msg meta-line' + (ev.is_error ? ' is-error' : ''), text: parts.join(' · ') }));
      if (ev.is_error && ev.result) {
        var err = el('div', 'msg error-box');
        err.appendChild(el('pre', { class: 'output', text: ev.result }));
        add(err);
      }
    }

    function claudeEvent(ev) {
      if (!ev || !ev.type) return;
      if (ev.type === 'system') {
        if (ev.subtype === 'compact_boundary') add(el('div', { class: 'msg meta-line faint', text: 'O contexto da conversa foi resumido.' }));
        return;
      }
      if (ev.type === 'assistant' && ev.message && Array.isArray(ev.message.content)) {
        ev.message.content.forEach(function (b) {
          if (b.type === 'text') { dropStreaming(); assistantText(b.text); } else if (b.type === 'tool_use') { dropStreaming(); toolUse(b); }
        });
        return;
      }
      if (ev.type === 'user' && ev.message && Array.isArray(ev.message.content)) {
        ev.message.content.forEach(function (b) { if (b.type === 'tool_result') toolResult(b); });
        return;
      }
      if (ev.type === 'result') resultLine(ev);
    }

    // ---------- cartões (plano §5.6) ----------
    var ROTULO_TIPO = {
      'editar-peca': 'Editar peça', 'editar-outro': 'Editar arquivo', 'outro-caso': 'Outro caso', honorarios: 'Honorários', conector: 'Conector',
      bash: 'Comando', web: 'Internet', 'aprovar-plano': 'Plano', pergunta: 'Pergunta', 'fora-escritorio': 'Fora do escritório',
    };

    function permissionCard(entry) {
      var card = el('div', 'msg cartao');
      card.dataset.permId = entry.permId;
      perms[entry.permId] = { card: card, entry: entry };
      drawPermission(card, entry);
      add(card);
    }

    function casoLinha(c) {
      var partes = [c.titulo];
      if (c.cliente) partes.push('cliente ' + c.cliente);
      if (c.area) partes.push(c.area);
      return partes.join(' · ');
    }

    function drawPermission(card, entry) {
      WA.limpar(card);
      var c = entry.cartao || { tipo: 'outro', titulo: 'O Claude quer usar ' + entry.toolName, texto: '', avisos: [], parametros: [], botoes: [{ id: 'uma-vez', rotulo: 'Permitir só desta vez' }, { id: 'nao', rotulo: 'Não' }] };
      card.className = 'msg cartao cartao-' + c.tipo + ' status-' + entry.status + (c.faixaVermelha ? ' com-faixa' : '');
      var avisos = (c.avisos || []).slice();
      if (c.faixaVermelha) {
        var sig = avisos.filter(function (a) { return /sigilo|segredo/i.test(a); });
        avisos = avisos.filter(function (a) { return !/sigilo|segredo/i.test(a); });
        var faixa = el('div', { class: 'cartao-faixa', role: 'alert' });
        faixa.appendChild(WA.icone('alerta'));
        faixa.appendChild(el('span', { text: (sig.length ? sig.join(' ') : 'Este caso exige sigilo reforçado.') + ' Confira com cuidado antes de permitir.' }));
        card.appendChild(faixa);
      }
      var cab = el('div', 'cartao-cabeca');
      cab.appendChild(el('span', { class: 'cartao-selo', text: ROTULO_TIPO[c.tipo] || 'Pedido' }));
      cab.appendChild(el('h3', { class: 'cartao-titulo', text: c.titulo }));
      card.appendChild(cab);
      if (c.texto) card.appendChild(el('p', { class: 'cartao-texto', text: c.texto }));
      if (c.caso && c.tipo === 'outro-caso') card.appendChild(el('div', { class: 'cartao-caso', text: casoLinha(c.caso) }));
      avisos.forEach(function (a) {
        var av = el('div', 'cartao-aviso');
        av.appendChild(WA.icone('aviso'));
        av.appendChild(el('span', { text: a }));
        card.appendChild(av);
      });
      if (c.motivo) {
        var q = el('blockquote', 'cartao-motivo');
        q.appendChild(el('span', { class: 'rotulo', text: 'O Claude disse antes' }));
        q.appendChild(document.createTextNode(c.motivo));
        card.appendChild(q);
      }
      if (c.tipo === 'conector' && c.parametros && c.parametros.length) {
        var dl = el('dl', 'cartao-params');
        c.parametros.forEach(function (p) {
          dl.appendChild(el('dt', { text: p.rotulo }));
          dl.appendChild(el('dd', { text: p.valor }));
        });
        card.appendChild(dl);
      }
      var temDetalhe = ['editar-peca', 'editar-outro', 'aprovar-plano', 'bash'].indexOf(c.tipo) !== -1;

      if (entry.status !== 'pending') {
        var r = entry.response || {};
        var txt = entry.status === 'allowed' ? 'Permitido' : entry.status === 'denied' ? 'Você disse não' : 'Cancelado';
        var cls = entry.status === 'allowed' ? 'ok' : 'nao';
        if (r.answers) txt = 'Respondido: ' + Object.keys(r.answers).map(function (q2) { return r.answers[q2]; }).join(' · ');
        else if (r.message && entry.status === 'denied' && r.message !== 'O advogado negou') txt += ': ' + r.message;
        if (temDetalhe) {
          var det = el('details', 'cartao-detalhe');
          det.appendChild(el('summary', { text: 'Ver o que era' }));
          det.appendChild(toolInputView(entry.toolName, entry.input));
          card.appendChild(det);
        }
        var out = el('div', 'cartao-resultado ' + cls);
        out.appendChild(WA.icone(cls === 'ok' ? 'ok' : 'fechar'));
        out.appendChild(el('span', { text: txt }));
        card.appendChild(out);
        return;
      }

      if (temDetalhe) {
        var d2 = el('details', 'cartao-detalhe');
        if (c.tipo === 'editar-peca' || c.tipo === 'aprovar-plano') d2.open = true;
        d2.appendChild(el('summary', { text: c.tipo === 'aprovar-plano' ? 'Plano' : 'Ver o que será feito' }));
        d2.appendChild(toolInputView(entry.toolName, entry.input));
        card.appendChild(d2);
      }

      var errorEl = el('p', { class: 'form-erro', role: 'alert' });
      var busy = false;
      function decide(body) {
        if (busy) return;
        busy = true;
        card.classList.add('busy');
        hooks.onDecide(entry.permId, body).catch(function (err) {
          busy = false;
          card.classList.remove('busy');
          errorEl.textContent = err.message || 'Não foi possível enviar a resposta.';
        });
      }

      if (c.tipo === 'pergunta' || entry.toolName === 'AskUserQuestion') {
        var questions = (entry.input && entry.input.questions) || [];
        var answers = questions.map(function () { return { picked: [], other: '' }; });
        questions.forEach(function (qn, qi) {
          var box = el('div', 'pergunta');
          if (qn.header) box.appendChild(el('span', { class: 'chip', text: qn.header }));
          box.appendChild(el('p', { class: 'pergunta-texto', text: qn.question }));
          var opts = el('div', 'opcoes');
          (qn.options || []).forEach(function (o) {
            var b = el('button', { class: 'opcao', type: 'button' });
            b.appendChild(el('span', { class: 'opcao-rotulo', text: o.label }));
            if (o.description) b.appendChild(el('span', { class: 'opcao-desc', text: o.description }));
            b.addEventListener('click', function () {
              var a = answers[qi];
              var idx = a.picked.indexOf(o.label);
              if (qn.multiSelect) { if (idx === -1) a.picked.push(o.label); else a.picked.splice(idx, 1); } else {
                a.picked = idx === -1 ? [o.label] : [];
                opts.querySelectorAll('.opcao').forEach(function (x) { x.classList.remove('marcada'); });
              }
              b.classList.toggle('marcada', a.picked.indexOf(o.label) !== -1);
            });
            opts.appendChild(b);
          });
          box.appendChild(opts);
          var other = el('input', { class: 'campo', type: 'text', placeholder: 'Ou escreva outra resposta', 'aria-label': 'Outra resposta' });
          other.addEventListener('input', function () { answers[qi].other = other.value; });
          box.appendChild(other);
          card.appendChild(box);
        });
        var linha = el('div', 'cartao-acoes');
        linha.appendChild(WA.botao('Responder', 'btn-primario', function () {
          var out2 = {};
          for (var i = 0; i < questions.length; i++) {
            var a = answers[i];
            var value = a.other.trim() || a.picked.join(', ');
            if (!value) { errorEl.textContent = 'Responda: ' + questions[i].question; return; }
            out2[questions[i].question] = value;
          }
          decide({ escolha: 'uma-vez', answers: out2 });
        }));
        linha.appendChild(WA.botao('Não responder', '', function () { decide({ escolha: 'nao', message: 'O advogado preferiu não responder.' }); }));
        card.appendChild(linha);
      } else {
        var acoes = el('div', 'cartao-acoes');
        (c.botoes || []).forEach(function (b, i) {
          var cl = b.id === 'nao' ? 'btn-nao' : i === 0 ? 'btn-primario' : '';
          acoes.appendChild(WA.botao(b.rotulo, cl, function () { decide({ escolha: b.id }); }));
        });
        card.appendChild(acoes);
        if (c.tipo === 'conector' && !(c.botoes || []).some(function (b) { return b.id === 'conversa'; })) {
          card.appendChild(el('p', { class: 'cartao-nota', text: 'Por ser uma ação de envio, exclusão ou compartilhamento, esta permissão vale uma vez por vez.' }));
        }
      }
      card.appendChild(errorEl);
    }

    function permissionUpdate(msg) {
      var p = perms[msg.permId];
      if (!p) return;
      p.entry.status = msg.status;
      p.entry.response = msg.response;
      drawPermission(p.card, p.entry);
    }

    function partial(text) {
      if (!streaming) {
        var node = el('div', 'msg msg-assistant streaming');
        streaming = { el: node, text: '', scheduled: false };
        add(node);
      }
      streaming.text += text;
      if (!streaming.scheduled) {
        streaming.scheduled = true;
        var s = streaming;
        requestAnimationFrame(function () {
          s.scheduled = false;
          if (streaming !== s) return;
          var keep = stick();
          WA.limpar(s.el);
          s.el.appendChild(el('div', { class: 'autor', text: 'Claude' }));
          s.el.appendChild(markdown(s.text));
          if (keep) container.scrollTop = container.scrollHeight;
        });
      }
    }

    function dropStreaming() {
      if (streaming && streaming.el.parentNode) streaming.el.parentNode.removeChild(streaming.el);
      streaming = null;
    }

    function entry(e) {
      switch (e.kind) {
        case 'user': return userMsg(e);
        case 'event': return claudeEvent(e.ev);
        case 'permission': return permissionCard(e);
        case 'permission_update': return permissionUpdate(e);
        case 'partial': return partial(e.text);
        case 'partial_reset': return dropStreaming();
        case 'notice': return add(el('div', { class: 'msg meta-line', text: e.text }));
        case 'run_start': return add(el('div', { class: 'msg meta-line faint', text: 'Modo desta resposta: ' + (e.modeLabel || e.mode) }));
        case 'bloqueio': {
          var bl = el('div', 'msg bloqueio');
          bl.appendChild(WA.icone('alerta'));
          bl.appendChild(el('span', { text: 'O WrapAdv bloqueou um pedido do Claude: ' + (e.motivo || 'não permitido.') }));
          return add(bl);
        }
        case 'error': {
          var box = el('div', 'msg error-box');
          box.appendChild(el('strong', { text: e.message }));
          if (e.detail) box.appendChild(el('pre', { class: 'output', text: e.detail }));
          return add(box);
        }
        case 'run_end': dropStreaming(); finishRunningTools(); return undefined;
        default: return undefined;
      }
    }

    return { clear: clear, entry: entry, dropStreaming: dropStreaming, scrollToEnd: function () { container.scrollTop = container.scrollHeight; } };
  }

  WA.render = { createRenderer: createRenderer, fmtDuration: fmtDuration, markdown: markdown };
})();
