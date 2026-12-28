# Game Forge Helper

Extensão de navegador (Chrome/Edge, Manifest V3) que automatiza tarefas repetitivas da tela de personagem de um jogo de navegador: fusão de itens quando a mochila enche, upgrade periódico de gemas e reciclagem de itens de nível baixo.

## Funcionalidades

### Forja automática
- A cada N segundos lê a ocupação da **Mochila** (ex.: `56/100`) na página do personagem.
- Quando o espaço livre fica **≤ limite** (padrão 10%), abre a aba **Forja**, garante que
  **"Só o que já dá para forjar"** esteja ativado, ajusta **"Incluir itens Épicos"**
  (em ⚙ Configurar o Fundir tudo) conforme a opção da conta, clica em **Fundir tudo**, confirma o aviso e fecha as modais.
- Se depois de fundir o espaço livre continuar abaixo do limite, envia uma **notificação do navegador**.

### Upar gemas
- A cada N minutos (padrão 15), abre **Gemas e Sigilos → Gemas**, ajusta
  **"Incluir gemas Supremas"** (em ⚙ Configurar o Upar todas) conforme a opção da conta, clica em
  **Upar todas as gemas** e confirma.

### Reciclar itens de nível baixo
- A cada N minutos (padrão 30), abre **Alquimia → Reciclar** e, para cada peça
  (Arma, Elmo, Armadura, Anel) e cada **raridade marcada no popup**, destrói os itens
  com nível **abaixo do limite** (padrão 250), um por um. Se o jogo pedir confirmação
  ("Confirmar ao destruir Raro ou melhor"), a extensão confirma.
- Favoritos, equipados e itens com gemas nunca entram (o próprio jogo os esconde dessa lista,
  e a extensão confere de novo).
- **Simular (só lista)** mostra no popup quais itens seriam reciclados, sem destruir nada.

> ⚠️ Reciclar destrói o item e não tem como desfazer. A rotina vem **desligada**, e por padrão
> só Comum, Incomum e Raro estão marcados.

### Várias contas
Cada aba é tratada pela conta logada nela: configuração, status e timers ficam separados por conta.

> ⚠️ Fundir Épicos e forjar Supremas tem chance de falha no jogo (perda dos itens/gemas e do ouro).
> As duas opções vêm **desligadas**. A extensão só aceita esse risco, automaticamente, nas contas
> em que você as ligar no popup. Com a opção desligada, ela também é desmarcada no jogo antes de cada rotina.

## Instalação

1. Baixe ou clone este repositório.
2. Abra `chrome://extensions` (ou `edge://extensions`) e ative o **Modo do desenvolvedor**.
3. Clique em **Carregar sem compactação** e selecione a pasta do projeto.
4. Abra a página do personagem do jogo, clique no ícone da extensão e em
   **Usar o site desta aba**. Aceite a permissão para o site.
   (O site não fica fixo no código; para mudar, use **Trocar site do jogo** no popup.)

## Configuração

Clique no ícone da extensão com a aba do jogo ativa:

| Opção | Padrão |
| --- | --- |
| Forja: ativado | sim |
| Forjar quando livre ≤ (%) | 10 |
| Verificar a cada (s) | 15 |
| Espera entre fusões (s) | 120 |
| Incluir itens Épicos | não |
| Gemas: ativado | sim |
| Upar todas a cada (min) | 15 |
| Incluir gemas Supremas | não |
| Reciclar: ativado | não |
| Reciclar nível abaixo de | 250 |
| Reciclar a cada (min) | 30 |
| Raridades recicladas | Comum, Incomum, Raro |

Os botões **Forjar agora**, **Upar gemas agora** e **Reciclar agora** executam a rotina na hora
(o último pede confirmação). **Simular (só lista)** não destrói nada.

## Arquivos

- `manifest.json` — definição da extensão
- `content.js` — lógica que roda na página do jogo
- `background.js` — registro do script no site escolhido e notificações
- `popup.html` / `popup.js` — escolha do site e configuração por conta
