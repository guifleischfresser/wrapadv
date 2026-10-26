# WrapAdv

App local para o advogado organizar clientes e casos em pastas reais e trabalhar com o Claude Code dentro de cada caso. Tudo roda no seu computador: uma página em `127.0.0.1`, sem nuvem própria, sem telemetria e sem CDN.

> **Estado:** Fase 1 (MVP "pastas + Claude no caso"). As capturas abaixo usam só dados fictícios.

| Raiz | Área |
|---|---|
| ![Raiz](docs/screenshots/01-raiz.png) | ![Área](docs/screenshots/02-area.png) |
| **Caso** | **Conversa** |
| ![Caso](docs/screenshots/03-caso.png) | ![Conversa com cartão de outro caso](docs/screenshots/04-conversa.png) |

## Requisitos

- Node.js 20 ou mais novo.
- [Claude Code](https://docs.claude.com/en/docs/claude-code) **2.1.309 ou mais novo**, com login feito (`claude` uma vez no terminal).
- Windows 11 (alvo principal), macOS ou Linux. Uma pessoa por computador.

## Como instalar e abrir

**Windows 11 (principal)**
1. Instale o [Node.js](https://nodejs.org) 20 ou mais novo (versão LTS) e o Claude Code; abra o PowerShell e rode `claude` uma vez para entrar na sua conta.
2. Baixe e descompacte o WrapAdv numa pasta sua (ex.: `C:\Users\voce\WrapAdv-app`).
3. Dê dois cliques em **`WrapAdv.bat`**. Na primeira vez ele prepara as dependências; depois abre o navegador padrão em `http://127.0.0.1:3790`.

**macOS:** dois cliques em **`WrapAdv.command`** (na primeira vez, clique com o botão direito → Abrir).
**Linux:** `./wrapadv.sh`.

Pelo terminal, em qualquer sistema:
```
npm ci
npm start            # abre http://127.0.0.1:3790
```

**Primeiros passos.** A tela de boas-vindas confere o Claude Code (versão e login) e pergunta onde ficam seus casos: a pasta `ESCRITORIO` do assistente jurídico (se instalado), **uma pasta que você já usa** (adotar no lugar, sem mover nada) ou uma pasta nova. Se a pasta estiver no OneDrive, Google Drive, Dropbox ou iCloud, aparece um aviso, mas nada é bloqueado. Ela também lembra de desligar o uso dos seus dados para treinamento na conta Claude.

Variáveis úteis: `WRAPADV_HOME` (pasta de dados; padrão `~/.wrapadv`), `WRAPADV_PORT`, `CLAUDE_BIN` (caminho do `claude`), `NO_OPEN=1`.

## Atalho na Área de Trabalho

<img src="assets/icone/png/wrapadv-128.png" width="96" alt="Ícone do WrapAdv: balança da justiça com o símbolo do Claude"> 

![Ícone em vários tamanhos, favicon e simulação do atalho](docs/screenshots/07-icone.png)

Na primeira vez que você abre o WrapAdv pelo lançador (`WrapAdv.bat`, `WrapAdv.command` ou `wrapadv.sh`), ele cria um atalho com o ícone da balança (arquivos em `assets/icone/`). Depois é só clicar no atalho: **o app abre no seu navegador padrão** (Edge, Chrome, Firefox, Safari…), sem janela preta de terminal. Se o WrapAdv já estiver aberto, o atalho só leva você até ele.

Se você apagar o atalho de propósito, o lançador **não** o recria sozinho. Para refazer ou remover:

```
npm run atalho              # cria, se não existir
node bin/atalho.js --recriar
npm run atalho:remover      # apaga só o que o WrapAdv criou
node bin/atalho.js --status # mostra o que existe
node bin/atalho.js --criar --dry-run   # só mostra o que faria
```
Também dá para usar os botões em **Configurações → Atalho**. Se você mudar a pasta do WrapAdv de lugar, use `--recriar`.

| Sistema | O que é criado | Onde |
|---|---|---|
| **Windows 11** | `WrapAdv.lnk` com o ícone `wrapadv.ico`, que roda `assets\windows\iniciar-oculto.vbs` (janela oculta) | Área de Trabalho (mesmo se estiver no OneDrive: o Windows informa a pasta certa) e Menu Iniciar |
| **macOS** | `WrapAdv.app` com o ícone `wrapadv.icns` | `~/Applications/WrapAdv.app` e um link na Área de Trabalho |
| **Linux** | `wrapadv.desktop` com o ícone `wrapadv-256.png` | `~/.local/share/applications/` e a Área de Trabalho |

O atalho executa `bin/wrapadv-abrir.js`: se o servidor ainda não está rodando, ele o inicia em segundo plano (registro em `~/.wrapadv/logs/servidor.log`), espera ficar pronto e abre o navegador. Se a porta (3790, ou `WRAPADV_PORT`) estiver ocupada por outro programa, abre uma página de aviso e grava em `~/.wrapadv/logs/atalho.log`.

**Se o computador reclamar do atalho**
- *Windows (SmartScreen / "Windows protegeu o computador"):* clique em **Mais informações → Executar assim mesmo**. O atalho só chama o Node.js da sua máquina e os arquivos desta pasta.
- *macOS (Gatekeeper, "não é possível abrir"):* clique com o botão direito em `WrapAdv.app` → **Abrir** → **Abrir**. Se ainda bloquear, vá em Ajustes do Sistema → Privacidade e Segurança → **Abrir mesmo assim**.
- *Linux (GNOME mostra "não confiável"):* clique com o botão direito no atalho → **Permitir execução** (o WrapAdv já tenta marcar como confiável).

## Antes de usar com dados de clientes

- **O que vai para a Anthropic:** o Claude Code envia prompts, os CLAUDE.md, o conteúdo dos arquivos que ele lê e a saída das ferramentas. Se você usa conta pessoal (Pro/Max), confira em claude.ai → Configurações → Privacidade se o uso das conversas para **treinamento está desligado**; para dados de clientes, prefira plano comercial (Team, Enterprise ou API). O app mostra esse aviso, mas não bloqueia.
- **Pastas na nuvem** (OneDrive, Google Drive, Dropbox, iCloud): funcionam, com aviso, porque os arquivos do cliente serão sincronizados.
- **Resíduos do Claude Code:** além dos transcripts (guardados por 30 dias, `cleanupPeriodDays: 30`), o CLI pode manter cópias do `.claude.json` em `~/.claude/backups` (até 5, com rotação), `shell-snapshots/` e os planos do modo "Só planejar" em `~/.claude/plans/`. `claude purge -y <pasta do caso>` limpa os transcripts; o descarte completo vem em fase posterior.
- Use sempre disco criptografado (BitLocker, FileVault ou LUKS).

## Onde ficam as coisas

| O quê | Onde |
|---|---|
| Casos e clientes | Pastas reais da sua raiz (padrão sugerido: `~/WrapAdv`): `<área>/<cliente>/<caso>/` com `caso.json`, `CLAUDE.md`, `DOSSIE.md`, `HANDOFF.md`, `PRAZOS.md` e as subpastas `pecas/`, `documentos/`, `autos-md/`, `provas/`, `decisoes/`, `audiencias/`, `comunicacoes/`, `honorarios/` |
| Ficha única do cliente | `<raiz>/_cadastro/clientes/<cliente>/cliente.json`; em cada área só um atalho `{ clienteId, area }` |
| Estilo de escrita | `<raiz>/ESTILO/` (amostras são somente leitura) |
| Dados do app | `~/.wrapadv/`: `config.json`, `indice.json` (cache reconstruível), `conversas/<casoId>/<tarefaId>.json`, `sessoes/<casoId>/<tarefaId>/{settings.json,mcp.json,incluidos.json,contexto.md}`, `logs/` (só eventos e ids) |

**Adotar no lugar:** uma pasta que você já tem pode virar caso sem mover nada. O app grava somente o `caso.json` (e o `cliente.json` do cliente, se ele ainda não existir) dentro das pastas existentes.

## Como o Claude é mantido sob controle

O Claude roda com `cwd` na pasta do caso, um processo por mensagem, com `--permission-mode`, `--setting-sources user`, um `--settings` gerado por conversa e o servidor de aprovação `wrapadv` (`--permission-prompt-tool mcp__wrapadv__aprovar`). **Não existe modo bypass**: o código lança erro para qualquer modo fora de `src/permissoes/modos.js`.

- **Modos** (padrão: *Perguntar antes de alterar*): perguntar, aceitar edições, só planejar e automático. Resolução: `caso.json` → `config.json` (`modoPadrao`) → padrão de fábrica. Em qualquer modo valem os itens abaixo.
- **Originais imutáveis:** `documentos/`, `provas/`, `decisoes/` de qualquer caso, `caso.json`, `cliente.json`, `CLAUDE.md`, `.claude/**`, `ESTILO/amostras/**` e a ficha do cliente têm `deny` de escrita. Certificados, `.env`, `~/.ssh` e `~/.wrapadv` têm `deny` de leitura e escrita.
- **Outro caso:** sempre cartão, ou inclusão explícita (botão "Incluir caso", chip `@caso` ou "Permitir nesta conversa" no cartão). Texto solto ("olha o caso X") não inclui nada: só sugere. A inclusão vale só para leitura. Escrita em outro caso e **honorários** (de qualquer caso) sempre perguntam.
- **Conectores (MCP):** todo `mcp__*` vira cartão, com o aviso de que dados podem sair do computador. Ferramentas de envio, exclusão ou compartilhamento nunca têm "Permitir nesta conversa".
- **Falha silenciosa do CLI:** o settings é validado antes de iniciar; um hook `SessionStart` avisa o app de que as regras carregaram. Sem o aviso em 10 s, a conversa é encerrada ("As regras de segurança não carregaram; a conversa foi encerrada.").
- **Segunda barreira:** o servidor dos cartões reaplica a mesma política (`src/permissoes/politica.js`) antes de mostrar qualquer cartão.
- **Contexto em camadas:** com `--setting-sources user` o CLI não carrega os CLAUDE.md das pastas-mãe; o app junta os níveis (raiz, área, cliente) e o perfil de escrita em `contexto.md` e o passa por `--append-system-prompt-file`.

## Verificar o Claude Code real

```
npm run verificar-cli -- --saida relatorio.md
```

Repete a verificação da Fase 0 com cerca de 17 chamadas curtas (`--modelo haiku` por padrão), em pastas fictícias temporárias, e gera um relatório em markdown. Também aceita `--so versao,auth,modos` e `--claude <caminho>`. Nunca usa bypass e limpa tudo no fim. A CI **não** roda este script. Sem login, ele sai com código 2 e uma mensagem clara.

## Desenvolvimento

```
npm run lint
npm test              # Claude falso em test/fixtures; não precisa de login
npm run vendor        # copia marked, DOMPurify e as fontes para public/vendor
npm run capturas      # gera docs/screenshots/ com dados fictícios (Chrome do sistema + playwright-core)
```

Arquitetura resumida em [`docs/arquitetura.md`](docs/arquitetura.md).

Os módulos copiados ou adaptados de [claude-code-wrap](https://github.com/guifleischfresser/claude-code-wrap) estão listados no arquivo `NOTICE`. Licença MIT.
