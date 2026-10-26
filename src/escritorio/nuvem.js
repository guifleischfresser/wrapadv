'use strict';
// Detecta se um caminho está numa pasta sincronizada na nuvem (aviso, não bloqueio — plano §7).
const SERVICOS = [
  { nome: 'OneDrive', prefixos: ['onedrive'] },
  { nome: 'Google Drive', prefixos: ['googledrive', 'google drive'], exatos: ['my drive', 'meu drive'] },
  { nome: 'Dropbox', prefixos: ['dropbox'] },
  { nome: 'iCloud', prefixos: ['iclouddrive', 'icloud'], exatos: ['mobile documents', 'com~apple~clouddocs'] },
];

/** Função pura. Funciona para caminhos Windows e POSIX (separa por / e \). */
function detectarNuvem(caminho) {
  const segs = String(caminho || '').split(/[\\/]+/).map((s) => s.trim().toLowerCase()).filter(Boolean);
  for (const seg of segs) {
    for (const s of SERVICOS) {
      if (s.prefixos.some((p) => seg.startsWith(p)) || (s.exatos || []).includes(seg)) {
        return { emNuvem: true, servico: s.nome, aviso: `Esta pasta está no ${s.nome}. O WrapAdv funciona aqui, mas arquivos do cliente serão sincronizados com a nuvem.` };
      }
    }
  }
  return { emNuvem: false, servico: null, aviso: null };
}

module.exports = { detectarNuvem };
