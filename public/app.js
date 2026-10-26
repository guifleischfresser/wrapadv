'use strict';
// Provisório (bloco 1): mostra o status da API. A interface completa é do bloco 2.
(function () {
  const meta = document.querySelector('meta[name="wrapadv-token"]');
  fetch('/api/status?cli=0', { headers: { 'x-wrapadv-token': meta ? meta.content : '' } })
    .then((r) => r.json())
    .then((s) => { document.getElementById('status').textContent = JSON.stringify(s, null, 2); })
    .catch((e) => { document.getElementById('status').textContent = String(e); });
})();
