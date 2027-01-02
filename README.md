# <img src="icon.png" width="32" alt=""> Game Forge Helper

Extensão de navegador (Chrome/Edge, Manifest V3) que automatiza tarefas repetitivas da tela de personagem de um jogo de navegador: fusão de itens quando a mochila enche, upgrade periódico de gemas, reciclagem, venda e aprimoramento de itens por raridade e nível.

## Telas

O popup da extensão, com os valores padrão e uma conta de exemplo:

| Forja e gemas | Reciclar | Vender | Aprimorar |
| :---: | :---: | :---: | :---: |
| <img src="imagens/popup-forja-gemas.png" width="260" alt="Popup: opções de Forja e Gemas"> | <img src="imagens/popup-reciclar.png" width="260" alt="Popup: opções de Reciclar"> | <img src="imagens/popup-vender.png" width="260" alt="Popup: opções de Vender"> | <img src="imagens/popup-aprimorar.png" width="260" alt="Popup: opções de Aprimorar"> |

## Funcionalidades

### Forja automática
- A cada N segundos lê a ocupação da **Mochila** (ex.: `56/100`) na página do personagem.
- Quando o espaço livre fica **≤ limite** (padrão 10%), abre a aba **Forja**, garante que
  **"Só o que já dá para forjar"** esteja ativado, ajusta **"Incluir itens Épicos"**
  (em ⚙ Configurar o Fundir tudo) conforme a opção da conta, clica em **Fundir tudo**, confirma o aviso e fecha as modais.
- Se depois de fundir o espaço livre continuar abaixo do limite, envia uma **notificação do navegador**.
- **Nível dos itens forjados** (opcional): com uma faixa definida, em vez do Fundir tudo a extensão
  forja grupo a grupo usando só itens dentro da faixa (troca na janela da Forja os que estiverem fora).
  Forjas arriscadas, com roleta (**Forjar (arriscado)**), são sempre puladas.

**Faixas de nível** (usadas na forja, na venda e no aprimorar): `300+` = nível 300 ou mais,
`300-` = até 300, `200-300` = entre 200 e 300, vazio = qualquer nível.

### Upar gemas
- A cada N minutos (padrão 15), abre **Gemas e Sigilos → Gemas**, ajusta
  **"Incluir gemas Supremas"** (em ⚙ Configurar o Upar todas) conforme a opção da conta, clica em
  **Upar todas as gemas** e confirma.

### Reciclar itens de nível baixo
- A cada N minutos (padrão 30), abre **Alquimia → Reciclar** e, para cada peça
  (Arma, Elmo, Armadura, Anel) e cada **raridade marcada no popup**, destrói os itens
  com nível **abaixo do limite** (padrão 240), um por um. Se o jogo pedir confirmação
  ("Confirmar ao destruir Raro ou melhor"), a extensão confirma.
- Favoritos, equipados e itens com gemas nunca entram (o próprio jogo os esconde dessa lista,
  e a extensão confere de novo).
- **Simular (só lista)** mostra no popup quais itens seriam reciclados, sem destruir nada.

> ⚠️ Reciclar destrói o item e não tem como desfazer. A rotina vem **desligada**, e por padrão
> só Comum, Incomum e Raro estão marcados.

### Vender
- A cada N minutos (padrão 5), abre a **Mochila**, passa por todos os baús e, no modo **Selecionar**,
  marca os itens das **raridades marcadas** dentro da **faixa de nível** (padrão `300-`) e clica em **Vender**.
- Favoritos e itens com gemas nunca são vendidos. **Simular (só lista)** mostra o que seria vendido.

### Aprimorar
- A cada N minutos (padrão 15), abre **Aprimorar**, para cada tipo marcado (Arma, Elmo, Armadura e/ou Anel),
  seleciona **o primeiro item** da lista "Item que sobe de nível" e marca para destruir até 30 itens
  das raridades e faixa de nível escolhidas (padrão `250+`; vazio = qualquer nível). Depois clica em **Calcular** e **Aprimorar**.
- ⚠️ O jogo não deixa escolher o item de outro jeito: o aprimorado é **sempre o primeiro da lista**.

> ⚠️ Vender e Aprimorar não têm como desfazer. As duas rotinas vêm **desligadas**.

### Desempenho
- Desliga, por CSS, efeitos do site que pesam na rolagem e podem travar vídeos abertos em outra aba:
  o **fundo fixo** (o que mais pesa), o **desfoque da barra do topo** e o **brilho pulsante dos itens e gemas**.
- Só muda o visual e vale na hora, sem recarregar. As animações das janelas do jogo não são tocadas.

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

   <img src="imagens/popup-site.png" width="260" alt="Popup no primeiro uso, com o botão Usar o site desta aba">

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
| Reciclar nível abaixo de | 240 |
| Reciclar a cada (min) | 30 |
| Raridades recicladas | Comum, Incomum, Raro |
| Nível dos itens forjados | vazio (Fundir tudo) |
| Vender: ativado | não |
| Vender: nível dos itens | 300- |
| Vender a cada (min) | 5 |
| Vender: raridades | Comum, Incomum, Raro |
| Aprimorar: ativado | não |
| Aprimorar: tipos | Arma |
| Aprimorar: nível dos destruídos | 250+ |
| Aprimorar a cada (min) | 15 |
| Aprimorar: raridades destruídas | Comum, Incomum, Raro |
| Desempenho: soltar o fundo fixo | sim |
| Desempenho: tirar o desfoque da barra do topo | sim |
| Desempenho: parar o brilho dos itens e gemas | não |

Os botões **… agora** executam a rotina na hora (Reciclar, Vender e Aprimorar pedem confirmação).
**Simular (só lista)** não vende nem destrói nada.

## Arquivos

- `manifest.json` — definição da extensão
- `content.js` — lógica que roda na página do jogo
- `background.js` — registro do script no site escolhido e notificações
- `popup.html` / `popup.js` — escolha do site e configuração por conta
- `icon.png` — ícone da extensão
- `imagens/` — capturas do popup usadas neste README
