# Game Forge Helper

Extensão de navegador (Chrome/Edge, Manifest V3) que automatiza tarefas repetitivas da tela de personagem de um jogo de navegador: fusão de itens quando a mochila enche e upgrade periódico de gemas.

## Funcionalidades

### Forja automática
- A cada N segundos lê a ocupação da **Mochila** (ex.: `56/100`) na página do personagem.
- Quando o espaço livre fica **≤ limite** (padrão 10%), abre a aba **Forja**, garante que
  **"Só o que já dá para forjar"** e **"Incluir itens Épicos"** (em ⚙ Configurar o Fundir tudo)
  estejam ativados, clica em **Fundir tudo**, confirma o aviso e fecha as modais.
- Se depois de fundir o espaço livre continuar abaixo do limite, envia uma **notificação do navegador**.

### Upar gemas
- A cada N minutos (padrão 15), abre **Gemas e Sigilos → Gemas**, garante
  **"Incluir gemas Supremas"** (em ⚙ Configurar o Upar todas), clica em
  **Upar todas as gemas** e confirma.

### Várias contas
Cada aba é tratada pela conta logada nela: configuração, status e timers ficam separados por conta.

> ⚠️ Fundir Épicos e forjar Supremas tem chance de falha no jogo (perda dos itens/gemas e do ouro).
> A extensão aceita esse risco automaticamente quando essas opções estão ligadas.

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
| Gemas: ativado | sim |
| Upar todas a cada (min) | 15 |

Os botões **Forjar agora** e **Upar gemas agora** executam a rotina na hora.

## Arquivos

- `manifest.json` — definição da extensão
- `content.js` — lógica que roda na página do jogo
- `background.js` — registro do script no site escolhido e notificações
- `popup.html` / `popup.js` — escolha do site e configuração por conta
