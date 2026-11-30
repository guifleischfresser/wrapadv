# WrapAdv

App local para o advogado organizar clientes e casos em pastas reais e trabalhar com o Claude Code dentro de cada caso. Tudo roda no seu computador: uma página em `127.0.0.1`, sem nuvem própria e sem telemetria.

> **Quer testar sem ser advogado?** Use o [modo demo](docs/demo.md): as subpastas de uma pasta sua viram casos fictícios, e o WrapAdv nunca grava nelas.

> **Opcional:** [app artefato do Claude Desktop](docs/app-artefato.md), uma frente beta **sem travas** (nem sigilo nem acervo somente leitura). O app local continua com todas as travas.

## Requisitos

- Windows 11 (alvo principal), com Node.js 20 ou mais novo (LTS). Os testes também rodam em macOS e Linux.
- [Claude Code](https://docs.claude.com/en/docs/claude-code) **2.1.309 ou mais novo**, com login feito, para conversar com o Claude. O modo demo funciona sem ele, só com a interface.

## Como rodar (Windows 11, PowerShell)

```powershell
node -v
cd C:\caminho\wrapadv
npm ci
npm start
# abrir http://127.0.0.1:3790
```

Para abrir direto no modo demo:

```powershell
$env:WRAPADV_DEMO="1"
npm start
```

Veja o [guia do modo demo](docs/demo.md): como ligar e desligar, escolher a pasta raiz, o que acontece com arquivos soltos e o aviso de somente leitura.

Variáveis úteis: `WRAPADV_DEMO=1` (força o demo nesta execução), `WRAPADV_ACERVO` (pasta do acervo, somente leitura; prevalece sobre a configuração nesta execução), `WRAPADV_HOME` (pasta de dados; padrão `~/.wrapadv`), `WRAPADV_PORT`, `CLAUDE_BIN` (caminho do `claude`), `NO_OPEN=1`.

## Modo advogado

A tela de boas-vindas confere o Claude Code e pergunta onde ficam seus casos. Cada caso é uma pasta real, `<área>/<cliente>/<caso>/`, com `caso.json`, `CLAUDE.md`, `DOSSIE.md`, `HANDOFF.md`, `PRAZOS.md` e subpastas como `pecas/`, `documentos/`, `provas/` e `decisoes/`. Os dados do app ficam em `~/.wrapadv/`.

**Como o Claude é mantido sob controle:**

- **Sem bypass:** o app não tem nenhum caminho para `--dangerously-skip-permissions` ou `bypassPermissions`.
- **Originais imutáveis:** `documentos/`, `provas/` e `decisoes/` de qualquer caso, `caso.json`, `cliente.json`, `CLAUDE.md` e `.claude/**` têm escrita negada em todos os modos.
- **Outro caso:** sempre passa por cartão ou por inclusão explícita (botão, chip `@caso` ou "Permitir nesta conversa"). Texto solto não inclui nada.
- **Conectores (MCP):** todo `mcp__*` vira cartão, com o aviso de que dados podem sair do computador.
- **Segunda barreira:** o settings é validado antes de iniciar, um hook avisa que as regras carregaram, e o servidor dos cartões reaplica a política de `src/permissoes/politica.js`.

**Acervo (somente leitura):** os casos antigos que ficam fora da pasta do escritório podem ser consultados pelo Claude sem catalogar nada. Em **Configurações › Acervo**, informe o caminho absoluto da pasta (ex.: `C:\Users\voce\Acervo` ou `/home/voce/acervo`) e clique em Salvar; Remover desliga. Também dá para definir por `WRAPADV_ACERVO` (ex.: `$env:WRAPADV_ACERVO="D:\Acervo"`), que prevalece sobre a configuração e trava a edição na tela até você tirar a variável e reabrir o app. O acervo não pode ser a pasta do escritório nem a de dados (nem ficar dentro ou acima delas), nem a raiz do disco. **Nada é gravado no acervo:** o Claude lê, mas não grava, edita, move, apaga nem cria arquivos lá, e o app recusa catalogar pastas do acervo, então nenhum `caso.json` é criado. No modo demo o acervo não é passado ao Claude.

**Integrações:** o [assistente jurídico](https://github.com/guifleischfresser/assistente-juridico-claude), se instalado, passa a funcionar dentro das pastas de cada caso (skills, estilo, memória, checagem de jurisprudência). As movimentações dos processos podem ser buscadas no DataJud (CNJ, gratuito) ou no Jusbrasil (com contrato). Veja o [guia de integrações](docs/integracoes.md) para colocar as chaves.

**Antes de usar com dados de clientes:** o Claude Code envia à Anthropic os prompts, os `CLAUDE.md`, o conteúdo dos arquivos lidos e a saída das ferramentas. Em conta pessoal (Pro/Max), confira em claude.ai → Configurações → Privacidade se o uso das conversas para treinamento está desligado; para dados de clientes, prefira um plano comercial. Use disco criptografado.

## Desenvolvimento

```powershell
npm run lint
npm test              # Claude falso em test/fixtures; não precisa de login
npm run vendor        # copia marked, DOMPurify e as fontes para public/vendor
npm run verificar-cli -- --saida relatorio.md   # confere o Claude Code real (faz chamadas de verdade)
```

Arquitetura resumida em [`docs/arquitetura.md`](docs/arquitetura.md). Os módulos adaptados de [claude-code-wrap](https://github.com/guifleischfresser/claude-code-wrap) estão listados em `NOTICE`. Licença MIT.
