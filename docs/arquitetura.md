# Arquitetura do WrapAdv (Fase 1)

```
navegador (public/, 127.0.0.1)
   │  JSON + SSE, token por execução, Host/Origin conferidos
   ▼
src/server.js ── índice/varredura (src/escritorio/) ── disco do advogado (fonte da verdade)
   │
   ├─ por mensagem: src/runner.js
   │     1. resolve o modo (src/permissoes/modos.js: caso → config → "automatico" = --permission-mode auto; demo sempre "perguntar")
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
- Assistente jurídico (mod): detectado por `advogado/config.json` na pasta do CLI (`src/integracoes/mod.js`). Com ele, o settings da sessão leva `ADVOGADO_ESCRITORIO`, `ADVOGADO_LAYOUT=wrapadv` e `WRAPADV_MOD=1`; os hooks e skills do mod já carregam por `--setting-sources user`. A política deixa `MEMORIA/*.md` e `ESTILO/perfil-de-escrita.md` na regra normal do modo e nega gravação com CPF, CNPJ ou número CNJ. Veja `docs/integracoes.md`.
- DataJud e Jusbrasil (`src/integracoes/`): só o servidor consulta, no clique do advogado (`POST /api/casos/:id/movimentacoes`), e grava `MOVIMENTACOES.md` no caso. Chaves em `~/.wrapadv/integracoes.json` (0600) ou em variáveis de ambiente; a tela só vê os 4 últimos caracteres.
- Contexto em camadas: com `--setting-sources user` o CLI só lê o CLAUDE.md do cwd; o app junta raiz, área, cliente e o perfil de escrita em `contexto.md` (`--append-system-prompt-file`).

## Política de redação

Antes de redigir uma peça, o Claude busca os dados no próprio caso (outro caso só com autorização, salvo quando o advogado já pediu expressamente para olhar aquele caso). Se faltar dado ou decisão estratégica, ele para e faz uma lista curta e numerada de perguntas, com recomendação quando couber. A peça completa só vem depois das respostas. O texto único fica em `src/escritorio/redacao.js`.

| Onde | O que cobre |
|---|---|
| `CLAUDE.md` do caso (`claudeCaso`) | Casos novos, ou quando o CLAUDE.md é gerado de novo |
| `contexto.md` da sessão (`montarContexto`) | Toda conversa, inclusive de casos antigos e adotados: o app não reescreve o CLAUDE.md que já existe |
| `CONTEXTO_DEMO` | Conversas do demo |
| `classificar()` em `politica.js` | Barreira determinística: nega `Write`/`Edit` em `pecas/` do caso aberto com marcador de lacuna (`acharMarcadores`), no hook e no servidor dos cartões |

Limites: a parte de buscar e perguntar é instrução ao modelo, não uma trava. A barreira só vê texto gravado em `pecas/` pelas ferramentas de escrita. Ela não vê o texto da conversa nem o `.docx` gerado por comando, que passa pelo cartão do advogado, e reconhece só marcadores conhecidos. A lista é conservadora para não barrar texto jurídico, como "art. 5º, XXX".

## Acervo somente leitura

Pasta antiga de clientes fora da raiz, só para consulta. `src/escritorio/acervo.js` resolve o caminho efetivo (`WRAPADV_ACERVO` → `acervoRaiz` do `config.json` → sem acervo) e o valida: absoluto, existente, não a raiz do disco, sem sobrepor a pasta do escritório nem a de dados. Fora do demo, o runner passa o acervo em `--add-dir` e avisa no `contexto.md` que é proibido gravar lá. O settings libera `Read(<acervo>/**)`, nega `Edit/Write/MultiEdit/NotebookEdit` na pasta e em `/**`, põe `WRAPADV_ACERVO` no `env` e liga o guarda de `Bash|PowerShell`. O validador exige tudo isso quando o `env` tem o acervo. Em `politica.js`, depois da pasta de dados e dos segredos, caminho real (após realpath) no acervo dá `permitir` na leitura e `negar` na escrita. Um atalho no acervo que aponta para fora vira cartão, e comando que cita o acervo é negado. O app também não grava lá: `adotarNoLugar`, `POST /api/catalogar/adotar`, `POST /api/raiz` e as rotas que gravam no caso recusam com 400.

## Modo demo

Guia de uso em [`demo.md`](demo.md). Liga por `modoDemo` em `config.json` ou por `WRAPADV_DEMO=1`.

```
src/escritorio/demo-varredura.js  um readdir da raiz → casos fictícios (sem recursão, sem abrir arquivos)
src/server.js                     índice do demo no lugar de varrer(); rotas que gravam → 409; resumo e arquivos inventados
public/demo.js                    tela #/demo e confirmação de abrir o Claude
src/runner.js                     caso.demo: modo e contexto fixos; sem ESTILO, ficha, --add-dir nem terminal
src/permissoes/politica.js        restringirDemo(): só devolve resposta igual ou mais restritiva que a normal
src/permissoes/settings.js        deny de Edit/Write/Bash/rede sem caminho; hook de comandos e rede; o validador exige os dois
```

- O caso é marcado como demo só pelo servidor, ao montar o índice: nada lido do disco consegue definir `demo`.
- O hook lê `WRAPADV_DEMO=1` do `env` do settings da sessão, então o demo vale por conversa, não por processo.
- Conversa no demo exige `confirmarClaudeDemo: true`. Sem ela, nenhum processo do Claude é iniciado.
- Trocar de modo ou de raiz encerra as conversas em andamento.

