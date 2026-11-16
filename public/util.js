/* Utilitários compartilhados da interface do WrapAdv: API, DOM, ícones, formatação e diálogos. */
(function () {
  'use strict';
  var WA = window.WA = window.WA || {};
  var meta = document.querySelector('meta[name="wrapadv-token"]');
  WA.token = meta ? meta.content : '';

  // ---------- API ----------
  WA.api = function (method, url, body) {
    var opts = { method: method, headers: { 'x-wrapadv-token': WA.token } };
    if (body !== undefined) {
      opts.headers['content-type'] = 'application/json';
      opts.body = JSON.stringify(body);
    }
    return fetch(url, opts).then(function (r) {
      return r.text().then(function (text) {
        var json = null;
        try { json = JSON.parse(text); } catch (e) { /* sem corpo */ }
        if (!r.ok) {
          var err = new Error((json && json.error) || 'Algo deu errado (' + r.status + ').');
          err.status = r.status;
          err.codigo = json && json.codigo;
          throw err;
        }
        return json;
      });
    });
  };
  WA.get = function (url) { return WA.api('GET', url); };
  WA.post = function (url, body) { return WA.api('POST', url, body || {}); };
  WA.put = function (url, body) { return WA.api('PUT', url, body || {}); };
  WA.del = function (url) { return WA.api('DELETE', url); };

  // ---------- DOM ----------
  /** el('div', 'classe', 'texto') ou el('a', { class, href, text }, [filhos]) */
  WA.el = function (tag, attrs, children) {
    var e = document.createElement(tag);
    if (typeof attrs === 'string') attrs = { class: attrs };
    if (typeof children === 'string') children = [children];
    attrs = attrs || {};
    Object.keys(attrs).forEach(function (k) {
      var v = attrs[k];
      if (v === undefined || v === null || v === false) return;
      if (k === 'class') e.className = v;
      else if (k === 'text') e.textContent = v;
      else if (k === 'vars') Object.keys(v).forEach(function (n) { e.style.setProperty(n, v[n]); });
      else if (k.slice(0, 2) === 'on') e.addEventListener(k.slice(2), v);
      else if (v === true) e.setAttribute(k, '');
      else e.setAttribute(k, v);
    });
    (children || []).forEach(function (c) {
      if (c === null || c === undefined || c === false) return;
      e.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
    });
    return e;
  };
  WA.limpar = function (node) { while (node.firstChild) node.removeChild(node.firstChild); return node; };
  WA.svg = function (html) {
    var t = document.createElement('template');
    t.innerHTML = html.trim();
    return t.content.firstChild;
  };
  WA.ilustracao = function (nome, alt, cls) {
    return WA.el('img', { src: '/ilustracoes/' + nome + '.svg', alt: alt || '', class: 'ilustracao ' + (cls || ''), width: '100%', loading: 'lazy' });
  };

  // ---------- formatação ----------
  WA.iniciais = function (nome) {
    var p = String(nome || '?').replace(/\b(ltda|s\.?a\.?|me|epp|eireli)\b\.?/gi, '').trim().split(/\s+/).filter(function (x) { return x.length > 2 || /^[A-ZÀ-Ý]/.test(x); });
    if (!p.length) return String(nome || '?').slice(0, 1).toUpperCase();
    return ((p[0][0] || '') + (p.length > 1 ? p[p.length - 1][0] : (p[0][1] || ''))).toUpperCase();
  };
  WA.plural = function (n, um, varios) { return n + ' ' + (n === 1 ? um : varios); };
  WA.dataBr = function (iso) {
    if (!iso) return '';
    var d = new Date(iso);
    return isNaN(d) ? String(iso) : d.toLocaleDateString('pt-BR');
  };
  WA.tamanho = function (b) {
    if (typeof b !== 'number') return '';
    if (b < 1024) return b + ' B';
    if (b < 1048576) return (b / 1024).toFixed(0) + ' KB';
    return (b / 1048576).toFixed(1).replace('.', ',') + ' MB';
  };
  WA.semAcento = function (s) { return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase(); };
  WA.FASES = { consulta: 'Consulta', ativo: 'Ativo', suspenso: 'Suspenso', arquivado: 'Arquivado' };

  // Cores pastel das faixas de área (um dado visual, não o acento do app)
  WA.AREA_COR = {
    trabalhista: '#E9A58E', civel: '#8FB0D6', 'familia-e-sucessoes': '#E7B7C8', consumidor: '#A8CDB2',
    previdenciario: '#C9B98F', tributario: '#9CC3C9', 'empresarial-e-societario': '#B5B9C9', 'imobiliario-e-registral': '#D9B08C',
    criminal: '#B8837E', administrativo: '#A9B7A0', 'consultivo-e-contratos': '#C7C2A8', outros: '#C4BFB6',
  };
  WA.corDaArea = function (id) { return WA.AREA_COR[id] || '#C4BFB6'; };

  /** Ícone de pasta em duas camadas; a frente "abre" no hover (CSS). A faixa da aba leva a cor da área. */
  WA.pasta = function (areaId, tam) {
    var cor = WA.corDaArea(areaId);
    var s = WA.svg('<svg class="pasta-icone" viewBox="0 0 96 80" aria-hidden="true" focusable="false">' +
      '<path class="pasta-costas" d="M6 14a6 6 0 0 1 6-6h20l8 8h42a6 6 0 0 1 6 6v46a6 6 0 0 1-6 6H12a6 6 0 0 1-6-6z"/>' +
      '<rect class="pasta-faixa" x="12" y="8.5" width="22" height="4.5" rx="2.25"/>' +
      '<rect class="pasta-folha" x="14" y="20" width="68" height="40" rx="3"/>' +
      '<path class="pasta-frente" d="M6 30a6 6 0 0 1 6-6h72a6 6 0 0 1 6 6v38a6 6 0 0 1-6 6H12a6 6 0 0 1-6-6z"/>' +
      '</svg>');
    s.querySelector('.pasta-faixa').setAttribute('fill', cor);
    if (tam) { s.setAttribute('width', tam); s.setAttribute('height', Math.round(tam * 80 / 96)); }
    return s;
  };

  WA.icone = function (nome) {
    var d = {
      busca: '<circle cx="8.5" cy="8.5" r="5.5"/><path d="M13 13l4 4"/>',
      mais: '<path d="M10 4v12M4 10h12"/>',
      engrenagem: '<circle cx="10" cy="10" r="2.6"/><path d="M10 2.5v2M10 15.5v2M2.5 10h2M15.5 10h2M4.7 4.7l1.4 1.4M13.9 13.9l1.4 1.4M4.7 15.3l1.4-1.4M13.9 6.1l1.4-1.4"/>',
      voltar: '<path d="M12 4l-6 6 6 6"/>',
      fechar: '<path d="M5 5l10 10M15 5L5 15"/>',
      enviar: '<path d="M3 10l14-6-5 14-2.5-5.5z"/>',
      parar: '<rect x="5" y="5" width="10" height="10" rx="2"/>',
      terminal: '<rect x="2.5" y="4" width="15" height="12" rx="2"/><path d="M6 8.5l2.5 2L6 12.5M10.5 12.5h3.5"/>',
      alerta: '<path d="M10 3l8 14H2z"/><path d="M10 8.5v4M10 14.8v.1"/>',
      ok: '<path d="M4 10.5l4 4 8-9"/>',
      seta: '<path d="M7 4l6 6-6 6"/>',
      aviso: '<circle cx="10" cy="10" r="7.5"/><path d="M10 6v5M10 13.6v.1"/>',
    }[nome] || '';
    return WA.svg('<svg class="icone" viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' + d + '</svg>');
  };

  // ---------- avisos ----------
  var toastTimer = null;
  WA.toast = function (texto, tipo) {
    var box = document.getElementById('toasts');
    if (!box) return;
    WA.limpar(box);
    var t = WA.el('div', { class: 'toast ' + (tipo || ''), role: tipo === 'erro' ? 'alert' : 'status', text: texto });
    box.appendChild(t);
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { WA.limpar(box); }, tipo === 'erro' ? 7000 : 3500);
  };
  WA.erro = function (err) { WA.toast(err && err.message ? err.message : String(err), 'erro'); };

  // ---------- diálogo (nativo <dialog>) ----------
  /** Abre um <dialog> modal com o conteúdo; devolve { fechar }. */
  WA.dialogo = function (conteudo, opts) {
    opts = opts || {};
    var d = WA.el('dialog', { class: 'dialogo ' + (opts.classe || ''), 'aria-label': opts.rotulo || 'Diálogo' });
    d.appendChild(conteudo);
    document.body.appendChild(d);
    d.addEventListener('close', function () { d.remove(); if (opts.aoFechar) opts.aoFechar(); });
    d.addEventListener('click', function (e) { if (e.target === d) d.close(); });
    d.showModal();
    return { fechar: function () { d.close(); }, el: d };
  };

  /** Aviso em faixa: tipo 'info' | 'amarelo' | 'vermelho' | 'azul' */
  WA.faixa = function (tipo, titulo, texto) {
    var f = WA.el('div', { class: 'faixa faixa-' + tipo, role: tipo === 'vermelho' ? 'alert' : 'note' });
    f.appendChild(WA.icone(tipo === 'azul' ? 'aviso' : 'alerta'));
    var corpo = WA.el('div', 'faixa-corpo');
    if (titulo) corpo.appendChild(WA.el('strong', { text: titulo }));
    if (texto) corpo.appendChild(WA.el('span', { text: texto }));
    f.appendChild(corpo);
    return f;
  };

  WA.botao = function (texto, cls, onclick, extra) {
    var attrs = Object.assign({ class: 'btn ' + (cls || ''), type: 'button', text: texto, onclick: onclick }, extra || {});
    return WA.el('button', attrs);
  };
  WA.link = function (href, children, cls) {
    return WA.el('a', { href: href, class: cls }, typeof children === 'string' ? [children] : children);
  };
})();
