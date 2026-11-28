# Integrações: assistente jurídico, DataJud e Jusbrasil

Este guia é para o advogado. Ele explica o que cada integração faz, o que você precisa ter e onde colar cada chave. Tudo é opcional: o WrapAdv funciona sem nenhuma delas.

## 1. Assistente jurídico (skills, estilo, memória e checagem de jurisprudência)

O [assistente jurídico](https://github.com/guifleischfresser/assistente-juridico-claude) é instalado à parte, no Claude Code do seu computador. Quando ele está instalado, o WrapAdv liga os dois sozinho, sem nenhuma configuração.

**Uma estrutura de pastas só.** Os casos continuam do jeito do WrapAdv: `<área>/<cliente>/<caso>/`, e a fase (consulta, ativo, suspenso, arquivado) fica no `caso.json`. O assistente entende essa estrutura e não cria mais `CASOS/` nem `PECAS/`. Casos novos, adoção de pastas e mudança de fase continuam sendo feitos na tela do WrapAdv.

Escolhemos a estrutura do WrapAdv porque é ele que cria os casos, grava o `caso.json` e aplica as travas de segurança. Mudar o assistente para essa estrutura foi a única forma de não abrir mão de nenhuma trava.

**O que passa a funcionar nas conversas de cada caso:**

- **Skills do assistente:** nova peça, revisar, advogado do diabo, prazos, handoff e as demais.
- **Seu estilo de escrita:** diga "aprenda o meu estilo". O assistente lê as peças que você colocar em `ESTILO/amostras/`, que continua somente leitura, e grava o perfil em `ESTILO/perfil-de-escrita.md`. O WrapAdv manda esse perfil em toda conversa.
- **Memória de preferências:** o assistente guarda como você gosta de trabalhar em `MEMORIA/`, na raiz do escritório.
- **Checagem de jurisprudência:** o assistente confere se os precedentes citados existem e continuam valendo.

**Travas de segurança.** Todas as travas do WrapAdv continuam valendo. Há uma mudança:

- Antes, gravar em `MEMORIA/` e no `ESTILO/perfil-de-escrita.md` sempre abria um cartão.
- Agora, com o assistente instalado, essas gravações seguem o modo do caso, como as peças. No modo "Perguntar antes de alterar" o cartão continua aparecendo.
- Esses dois lugares valem para todos os casos. Por isso o WrapAdv **nega** qualquer gravação neles que contenha CPF, CNPJ ou número de processo. Dados do cliente ficam só na pasta do caso.

Comandos de computador (Bash), como os scripts do assistente, continuam pedindo cartão.

## 2. DataJud (CNJ): movimentações dos processos, gratuito

O DataJud é a base pública do CNJ com os dados e as movimentações dos processos dos tribunais.

**O que você precisa:** a chave pública da API. O CNJ publica essa chave na página **Acesso** da wiki do DataJud (`datajud-wiki.cnj.jus.br`, seção API Pública). Não é preciso cadastro. O CNJ troca a chave de tempos em tempos, por isso ela não vem pronta no WrapAdv.

**Como configurar:**

1. Abra a wiki do DataJud, vá em API Pública → Acesso e copie a chave (o texto que vem depois de `APIKey`).
2. No WrapAdv, abra **Configurações → Integrações → DataJud**, cole a chave e clique em **Salvar**.
3. Clique em **Testar**. Se aparecer "A chave funciona", está pronto.

**Como usar:** na tela de um caso com número de processo, escolha "DataJud (CNJ)" e clique em **Buscar movimentações**. O WrapAdv descobre o tribunal pelo próprio número CNJ e grava o arquivo `MOVIMENTACOES.md` na pasta do caso. O Claude lê esse arquivo nas conversas do caso.

**Avisos:**

- A base do DataJud pode estar atrasada em relação ao sistema do tribunal. Confira no tribunal antes de contar um prazo.
- O STF não está no DataJud.
- Se a consulta passar a dar "O DataJud recusou a chave", o CNJ trocou a chave: copie a nova na wiki e cole de novo.

## 3. Jusbrasil Soluções: só com contrato

A API do Jusbrasil é paga. Ela só funciona com um **contrato do seu escritório** com o Jusbrasil Soluções que tenha o módulo de consulta de processos habilitado. Sem contrato, use o DataJud.

**O que você precisa:** o token da API, que o Jusbrasil entrega com o contrato. A documentação oficial fica em `api.jusbrasil.com.br/docs`.

**Como configurar:** em **Configurações → Integrações → Jusbrasil**, cole o token e clique em **Salvar**. A documentação do Jusbrasil não traz uma consulta de teste gratuita, então o WrapAdv não tem botão "Testar" para o Jusbrasil. A primeira busca já mostra se o token funciona.

**Como usar:** na tela do caso, escolha "Jusbrasil (contrato)" e clique em **Buscar movimentações**. Cada busca conta no limite do seu contrato. A documentação fala em 5.000 consultas por dia e 120 por minuto.

**Mensagens que você pode ver:**

- **"O Jusbrasil recusou o token":** o token está errado ou foi trocado.
- **"o seu contrato não tem o módulo":** o token vale, mas o módulo de processos não foi contratado.
- **"Limite de consultas":** espere e tente de novo.

## Onde ficam as chaves e o que sai do seu computador

**Onde ficam as chaves.**

- Elas ficam em `~/.wrapadv/integracoes.json`, com acesso só para o seu usuário. O Claude não tem acesso a essa pasta, e ela nunca vai para as pastas do escritório nem para o GitHub.
- A tela mostra só os 4 últimos caracteres de cada chave.

**Alternativa por variáveis de ambiente.** Se preferir não guardar as chaves em arquivo, use estas variáveis antes de abrir o WrapAdv. Elas têm prioridade sobre o arquivo.

- `WRAPADV_DATAJUD_KEY`
- `WRAPADV_JUSBRASIL_TOKEN`
- `WRAPADV_JUSBRASIL_BASE` (opcional: só se o Jusbrasil indicar outro endereço no próprio domínio deles)

**O que sai do seu computador.**

- A consulta só acontece quando você clica no botão, e só o número do processo vai para o DataJud ou para o Jusbrasil.
- O Claude não faz essas consultas sozinho, porque o WrapAdv nega buscas na web com número de processo.
- O arquivo gravado no caso tem só dados processuais: classe, órgão e movimentações. Partes, CPF/CNPJ e anexos ficam de fora.
- O log do WrapAdv registra qual fonte foi consultada e para qual caso, nunca a chave.
