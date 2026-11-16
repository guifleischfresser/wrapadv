# Modo demo

Para testar o WrapAdv sem ser advogado e sem OAB. Você escolhe uma pasta do computador, e cada **subpasta imediata** dela aparece como um **caso fictício**. Só o título vem do disco: é o nome da pasta. Cliente, resumo, arquivos e prazos são textos inventados, iguais em todos os casos.

## Windows 11 (PowerShell)

Precisa do Node.js 20 ou mais novo (LTS). O Claude Code só é necessário se você quiser abrir o Claude em uma pasta; a parte visual funciona sem ele.

```powershell
# Node 20+ LTS
node -v
# clone / pasta do app
cd C:\caminho\wrapadv
npm ci
npm test
npm run lint
$env:WRAPADV_DEMO="1"
npm start
# abrir http://127.0.0.1:3790
```

Se o PowerShell disser que a execução de scripts está desabilitada, use `npm.cmd` no lugar de `npm` (`npm.cmd ci`, `npm.cmd start`).

Para criar uma pasta de teste com dados fictícios:

```powershell
$raiz = Join-Path ([Environment]::GetFolderPath('MyDocuments')) 'WrapAdv-demo'
New-Item -ItemType Directory -Force -Path "$raiz\Ação de Cobrança", "$raiz\Divórcio Fictício", "$raiz\Caso Vazio"
Set-Content -Path "$raiz\solto.txt" -Value 'arquivo solto, será ignorado'
$raiz   # este é o caminho para colar no WrapAdv
```

O caminho típico é `C:\Users\voce\Documentos\WrapAdv-demo`. No Windows em português, o Explorador mostra "Documentos", mas a pasta real costuma ser `C:\Users\voce\Documents`, ou ficar dentro do OneDrive. Se o WrapAdv disser que não encontrou a pasta, use o caminho que o comando acima imprimir.

## Ligar e desligar

| Como | O que faz |
|---|---|
| Tela **`#/demo`** → *Ligar o modo demo* (as boas-vindas têm um link para ela) | Salva `"modoDemo": true` em `~/.wrapadv/config.json` |
| **`#/config`** → seção *Modo demo* → *Ligar* ou *Desligar* | Igual ao anterior |
| `$env:WRAPADV_DEMO="1"` antes de `npm start` | Força o demo só nesta execução, sem salvar nada. Na UI, o botão de desligar não aparece |

Para desfazer o `WRAPADV_DEMO`, feche o app e rode `Remove-Item Env:WRAPADV_DEMO` (ou abra outro PowerShell). Só o valor exato `1` força o demo. No `config.json`, só o valor booleano `true` liga.

Desligado, o app volta ao fluxo normal de advogado, com a pasta do escritório dele. Trocar de modo encerra as conversas em andamento.

## Escolher a pasta raiz

Na tela **`#/demo`**, cole o caminho completo e clique em *Usar esta pasta*; para mudar depois, em *Trocar a pasta*. O navegador não informa o caminho de uma pasta a uma página, por isso ele é colado. No Explorador: clique com o botão direito na pasta → *Copiar como caminho* (as aspas são aceitas).

A escolha fica em `~/.wrapadv/config.json` (`demoRaiz`), ou na pasta definida em `WRAPADV_HOME`, e é separada da pasta do escritório.

Não são aceitas a raiz do disco (`C:\`) nem uma pasta que contenha os dados do app, como a sua pasta de usuário.

## O que aparece

| Na pasta | No WrapAdv |
|---|---|
| Subpasta imediata, mesmo vazia | Caso fictício, em ordem alfabética pt-BR, com acentos, `ç` e emoji preservados |
| Arquivo solto na raiz | Ignorado, com um aviso e a contagem. Não é aberto |
| Pasta oculta (nome começando com `.`) | Ignorada, com a contagem |
| Link ou junção | Ignorado, com a contagem: não é seguido, porque pode apontar para fora da raiz |
| Pastas com nomes que diferem só em maiúsculas ou na forma Unicode (NFC/NFD) | Casos **separados**, cada um com seu id, e um aviso para você conferir |
| Algo abaixo do primeiro nível | Nada. Não há recursão |
| Pasta raiz vazia | Tela de orientação |
| Sem permissão de leitura | Mensagem clara. O app não tenta elevar privilégios |

Os ids são estáveis para cada raiz e não contêm o nome da pasta. A mesma pasta mantém o id em NFC ou NFD. Uma pasta de mesmo nome em outra raiz tem outro id, então não herda conversas.

Novas subpastas só aparecem depois de clicar em *Reler a pasta*.

## Somente leitura

**O próprio WrapAdv** nunca cria, edita, apaga, renomeia nem sincroniza nada nas pastas mapeadas. Para montar a lista, faz só uma leitura de diretório na raiz, e não abre o conteúdo de nenhum arquivo. Todas as rotas da API que gravam em pastas do usuário recusam com `409` enquanto o demo está ligado. Nomes e caminhos ficam em `~/.wrapadv`, atendidos só em `127.0.0.1`. O WrapAdv não tem telemetria, analytics nem Sentry.

Outras leituras no disco, fora das pastas mapeadas: as configurações do próprio app e, como no modo normal, `~/.claude/advogado/config.json`, para detectar o assistente jurídico opcional.

## Abrir o Claude em uma pasta (opcional)

O padrão do demo é **só a interface**: nenhum processo do Claude é iniciado. O botão *Abrir o Claude nesta pasta*, na tela do caso (`#/k/<id>`), pede uma confirmação a cada nova conversa, porque aqui a situação muda:

> O nome e o caminho da pasta e o conteúdo do que o Claude ler **são enviados à Anthropic**, como em qualquer uso do Claude Code.

Para evitar isso, não confirme, ou use uma pasta só com arquivos fictícios. Nessas conversas:

| Ação do Claude | No demo |
|---|---|
| Ler a pasta do caso | Permitido |
| Ler outra pasta da raiz, ou a própria raiz | Cartão pedindo autorização |
| Ler fora da raiz | Negado |
| Edit, Write, MultiEdit, NotebookEdit, em qualquer lugar | Negado |
| Bash e PowerShell | Negados, porque poderiam gravar |
| WebFetch, WebSearch e conectores (`mcp__*`) | Negados |
| Outras ferramentas | Negadas |
| *Abrir no terminal* | Indisponível, porque lá não há cartões |

O modo é sempre *Perguntar antes de alterar*, sem usar a preferência do modo advogado. As negações estão em três camadas: regras do `settings.json`, hooks `PreToolUse` e o servidor dos cartões, que reaplica a política.

## Peças no demo

A [política de redação](arquitetura.md#política-de-redação) vale igual: o Claude busca os dados nos arquivos da pasta e, se faltar dado ou decisão, pergunta antes de redigir. Demonstração não autoriza dado inventado nem lacunas. Os exemplos da tela do app, como Maria Exemplo, não são fonte.

A peça completa sai **só na conversa**. O demo não gera `.docx` nem usa papel timbrado, por decisão de segurança:

- gerar `.docx` pelo Claude exigiria comandos ou conectores, que continuam negados;
- o demo não tem `ESTILO/timbrado`, e o app não lê o modelo do escritório nem grava nas pastas mapeadas;
- sem timbrado, uma saída própria do app só entregaria um `.docx` genérico, com mais código e nenhuma garantia nova.

O próprio WrapAdv também não gera `.docx` no modo advogado. Lá, o arquivo depende de uma skill ou ferramenta do advogado, e os comandos dela passam pelos cartões.

## Limitações

- Testado em Linux, com um Claude Code falso. **Não foi testado em um Windows 11 real, nem com o Claude Code real.** O CI inclui `windows-latest`.
- Sem comandos, o Claude pode não conseguir abrir `.docx` e `.xlsx`. Nesse caso, ele deve dizer qual arquivo ficou sem leitura e perguntar o dado.
- O WrapAdv não controla o Claude Code por dentro. As ferramentas que gravam estão bloqueadas, mas o próprio CLI guarda sessões e caches em `~/.claude`, fora das pastas mapeadas.
- Uma pasta cujo caminho contenha a palavra `bypass` não abre o Claude: o validador do settings recusa e a conversa mostra o erro. A lista de casos continua funcionando.
- Ligar o demo não muda as travas do modo advogado. Fora do demo, a política é a mesma de antes, e o demo só soma restrições.
