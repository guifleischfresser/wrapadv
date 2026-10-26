# Arquitetura do WrapAdv (Fase 1)

```
navegador (public/, 127.0.0.1)
   │  JSON + SSE, token por execução, Host/Origin conferidos
   ▼
src/server.js ── índice/varredura (src/escritorio/) ── disco do advogado (fonte da verdade)
   │
   ├─ por mensagem: src/runner.js
   │     1. resolve o modo (src/permissoes/modos.js: caso → config → "perguntar")
   │     2. gera e VALIDA ~/.wrapadv/sessoes/<caso>/<conversa>/settings.json (src/permissoes/settings.js)
   │        deny dos originais (todos os modos) · ask em pecas/ só no "perguntar" · ask mcp__* · hooks
   │     3. inclui casos pedidos por @caso/botão em incluidos.json ANTES do turno
   │     4. spawn: claude -p … (src/claude-args.js; sem bypass, --setting-sources user, cwd = caso)
   │     5. confere o init (permissionMode esperado, servidor wrapadv conectado)
   │     6. espera o sinal SessionStart (bin/hooks/sinal-carga.js); sem ele em 10 s → encerra
   │
   ├─ hooks PreToolUse (rodam dentro do CLI):
   │     bin/hooks/guarda-caso.js → outro caso: ask (cartão) · incluído + leitura: allow · escrita: ask
   │     bin/hooks/guarda-mcp.js  → mcp__.*: ask
   │
   └─ cartões: CLI → bin/permission-mcp.js (mcp__wrapadv__aprovar) → POST /api/interno/permissao
         SEGUNDA BARREIRA: reaplica src/permissoes/politica.js
           escrita em original → nega sem cartão · segredo → nega · mcp__wrapadv__* → nega
         senão monta o cartão (src/permissoes/cartoes.js) e espera o advogado (long-poll)
```

- A política mora num único módulo (`politica.js`), usado pelo gerador do settings, pelos hooks e pelo servidor, com testes POSIX e Windows (`path.win32`).
- `incluidos.json` só é gravado pelo servidor, por ação do advogado (botão, chip `@caso` ou "Permitir nesta conversa"). Texto solto só gera sugestão.
- Contexto em camadas: com `--setting-sources user` o CLI só lê o CLAUDE.md do cwd; o app junta raiz, área, cliente e o perfil de escrita em `contexto.md` (`--append-system-prompt-file`).

## Atalho e abertura no navegador

- `src/abrir-navegador.js`: único ponto que abre o navegador **padrão** (`rundll32 url.dll,FileProtocolHandler` no Windows, `open` no macOS, `xdg-open` no Linux). Sem modo app e sem navegador específico.
- `src/abrir-app.js` + `bin/wrapadv-abrir.js`: o que o atalho roda. Consulta `GET /api/saude` (pública, só `{ app: 'wrapadv', ok: true }`, depois das checagens de Host/Origin); se não responde, inicia o servidor desacoplado e espera até 15 s.
- `src/atalho.js` + `bin/atalho.js`: cria/recria/remove/lista os atalhos. Só mexe no que tem a marca do WrapAdv (descrição do `.lnk`, `X-WrapAdv=1` no `.desktop`, `br.adv.wrapadv` no `Info.plist`). `~/.wrapadv/atalho.json` guarda que já houve uma decisão, para o lançador não recriar o que foi removido.
- No Windows o `.lnk` é criado por PowerShell (`-EncodedCommand`), com as pastas vindas de `[Environment]::GetFolderPath`.
