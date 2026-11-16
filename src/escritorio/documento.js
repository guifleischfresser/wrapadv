'use strict';
// CPF/CNPJ aparecem mascarados na tela e nunca vão para o CLAUDE.md (plano §7).
function mascararDocumento(doc) {
  const d = String(doc || '').replace(/\D/g, '');
  if (d.length === 11) return `***.${d.slice(3, 6)}.***-**`;
  if (d.length === 14) return `**.${d.slice(2, 5)}.***/****-**`;
  return d ? '***' : '';
}

module.exports = { mascararDocumento };
