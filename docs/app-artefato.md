# App artefato do Claude Desktop (opcional, sem travas)

Caminho **opcional**: uma janela do Claude Desktop ("Install as app", beta) que serve de frente para o WrapAdv. O app local (`npm start`, `127.0.0.1:3790`) continua igual, com todas as travas.

> **Atenção.** Neste app **não há trava de sigilo nem de somente leitura do acervo**, por pedido explícito. O Claude Code roda direto na pasta do caso, sem `--settings`, sem `--permission-prompt-tool`, sem hooks e sem o deny do acervo (usa `--permission-mode auto`; nunca bypass). Com acesso total, um erro do Claude pode alterar ou apagar arquivos, inclusive do acervo, e dados de clientes podem sair do computador. As travas do mod assistente-jurídico também não se aplicam aqui.

Arquivos: `artifact/wrapadv-app.html` (o que você instala), gerado a partir de `artifact/template.html` + `artifact/desktop-bridge.js` por `node scripts/build-artifact.js`. Os testes falham se o HTML ficar defasado.

## Passo a passo (Windows; no Mac é igual)

1. **Requisitos:** Claude para Windows ou Mac **6.28899.0 ou posterior**, conta logada e internet. Não existe no Linux, na web nem no celular.
2. **Abrir o artefato:** no Claude Desktop, anexe `artifact/wrapadv-app.html` e peça: "crie um artefato HTML exatamente com este arquivo, sem mudanças".
3. **Instalar:** clique no título do artefato (ou botão direito, ou **Share**) → **Install as app** → **Install**. O botão "Instalar como app" do próprio app só tenta algo se detectar uma função; senão, mostra estes passos.
4. **Permissão:** ao abrir, quando pedir **"Full access to this computer" / "Acesso total a este computador"**, escolha **Allow**. Isso deixa o app "run programs and read, change, or delete your files without asking each time". A Anthropic não revisa o app: só conceda se confiar em quem escreveu o código. O "Allow" vale só para aquela versão; a cada atualização do artefato, o Claude pergunta de novo.
5. **Abrir depois:** Menu Iniciar → pasta **Claude Apps**, ou atalho na Área de Trabalho. No macOS: `~/Applications/Claude Apps`.
6. **Uso:** em Configuração, informe a pasta do WrapAdv (onde está `bin/wrapadv.js`), a pasta do escritório, o acervo (opcional) e o binário do `claude` (opcional). Fica no `localStorage` do app. Com a ponte e o acesso total, o app verifica/inicia o servidor (`node bin/wrapadv.js --no-open`), abre o navegador, navega nas pastas, lê e grava arquivos (inclusive no acervo) e abre o Claude Code numa janela de terminal na pasta escolhida. Sem a ponte, só mostra os comandos para copiar.

## Limitações honestas

- **A API JavaScript para ler disco e rodar programas não foi publicada pela Anthropic.** O app procura, em tempo de execução, nomes vistos em teardown de terceiros e na imprensa (`window.claudeArtifacts`, `window.__claudeDesktop`, `window.claude.use('desktop')`, com `fs.readFile`, `fs.writeFile`, `childProcess.exec`/`spawn`). Nada disso é oficial e pode mudar ou sumir; nesse caso o app mostra "ponte indisponível" e os comandos.
- `window.claude.complete` (API de texto de artefatos) só é usada, se existir, para resumir um arquivo já aberto. Não lê disco nem roda programas.
- Beta; precisa estar online e logado.
- Não fala com a API HTTP do WrapAdv pelo navegador (o servidor local não libera CORS para `claude.ai`, de propósito); a verificação usa `curl`/`Invoke-WebRequest` pela ponte. Se a porta 3790 estiver ocupada, o WrapAdv sobe em outra e o app não a encontra.
- Não é um binário independente: é um launcher numa janela do Claude Desktop.

## Fontes oficiais

- Ajuda: https://support.claude.com/en/articles/18516354-install-an-artifact-as-an-app
- Artigo: https://claude.com/resources/articles/install-as-app
- Artefatos com Claude (`window.claude.complete`): https://claude.com/resources/articles/claude-powered-artifacts
