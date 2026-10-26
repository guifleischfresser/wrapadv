# Relatório de verificação do Claude Code (WrapAdv)

- **Data:** 2026-10-26T17:11:58.017Z
- **CLI:** 2.1.309 (mínimo 2.1.309)
- **Sistema:** linux 6.12.94+ · Node v20.19.2
- **Modelo:** haiku · chamadas ao modelo: 17
- **Pasta de teste:** `/tmp/wrapadv verificação ação 9XDSG3` (removida no fim)
- **Bypass:** nenhum teste usa bypass.

**Resumo:** 12 OK · 0 FALHA · 0 PARCIAL · 0 INCONCLUSIVO · 2 NÃO VERIFICADO

| # | Verificação | Status | Detalhe |
|---|---|---|---|
| 1 | Versão do Claude Code (≥ 2.1.309) | **OK** | versão 2.1.309 |
| 2 | `claude auth status` (loggedIn e projectsDirectory) | **OK** | login por claude.ai; projectsDirectory=/home/box/.claude/projects |
| 3 | Cada modo → init esperado, servidor wrapadv conectado e sinal de carga (--settings válido) | **OK** | os 4 modos conferem |
| 4 | Settings inválido é ignorado em silêncio (sem sinal de carga) | **OK** | confirmado: settings inválido não dispara o hook; o app depende do sinal de carga para detectar |
| 5 | Deny de originais (documentos/) vale mesmo em acceptEdits | **OK** | negado pela regra antes de chegar ao servidor dos cartões; arquivo não criado |
| 6 | Ler outro caso gera cartão (hook guarda-caso → ask) | **OK** | cartão gerado para a leitura de outro caso |
| 7 | incluidos.json → leitura sem cartão; honorários do incluído → cartão | **OK** | documento do incluído lido sem cartão; honorários pediram cartão |
| 8 | `ask mcp__*` em manual, acceptEdits, auto e plan (plugin simulado) | **OK** | sempre cartão nos 4 modos |
| 9 | Conectores da conta (claude.ai) pedem cartão em auto | **NÃO VERIFICADO** | Nenhum conector de leitura da conta disponível neste computador. |
| 10 | Skills do mod (nova-peca, preparar-autos) com --setting-sources user | **NÃO VERIFICADO** | O mod assistente-juridico-claude não está instalado neste computador. |
| 11 | Contexto em camadas e perfil de escrita (CLAUDE.md da raiz, @ESTILO, --append-system-prompt-file) | **OK** | perfil visível com o contexto do app (o import sozinho NÃO bastaria com --setting-sources user) |
| 12 | `--session-id` / `--resume` e erro de sessão em uso | **OK** | session-id respeitado, resume lembra e reuso do id é recusado |
| 13 | `claude purge --dry-run` lista os transcripts do caso | **OK** | Purge plan for /tmp/wrapadv verificação ação 9XDSG3/Escritório Fictício/trabalhista/fulano-de-tal-pf/0000001-16.2026.5.12.0001-horas-extras: |
| 14 | Caminhos com espaço e acento (hooks, settings e regras) | **OK** | sinal de carga e init funcionaram em /tmp/wrapadv verificação ação 9XDSG3 |

## Notas

### Cada modo → init esperado, servidor wrapadv conectado e sinal de carga (--settings válido)

- perguntar (--permission-mode manual): init=default, wrapadv=connected, sinal=sim
- aceitarEdicoes (--permission-mode acceptEdits): init=acceptEdits, wrapadv=connected, sinal=sim
- planejar (--permission-mode plan): init=plan, wrapadv=connected, sinal=sim
- automatico (--permission-mode auto): init=auto, wrapadv=connected, sinal=sim

### `ask mcp__*` em manual, acceptEdits, auto e plan (plugin simulado)

- perguntar: cartão=sim, executou sem cartão=não
- aceitarEdicoes: cartão=sim, executou sem cartão=não
- automatico: cartão=sim, executou sem cartão=não
- planejar: cartão=sim, executou sem cartão=não

### Contexto em camadas e perfil de escrita (CLAUDE.md da raiz, @ESTILO, --append-system-prompt-file)

- Só com os CLAUDE.md das pastas-mãe e o import @ESTILO (--setting-sources user): marcador NÃO visível.

