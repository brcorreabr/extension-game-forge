// Game Forge Helper — content script
//
// 1) Forja: lê "Mochila X/Y" nas abas da página do personagem. Quando o espaço
//    livre fica <= limite (padrão 10%), abre a aba Forja, garante
//    "Só o que já dá para forjar", ajusta "Incluir itens Épicos" conforme a
//    opção da conta, clica em "Fundir tudo", confirma e fecha as modais. Se o
//    espaço continuar baixo, avisa por notificação do navegador.
// 2) Gemas: a cada N minutos (padrão 15), abre "Gemas e Sigilos" → "Gemas",
//    ajusta "Incluir gemas Supremas" conforme a opção da conta, clica em
//    "Upar todas as gemas", confirma e fecha as modais.
// 3) Reciclar: a cada N minutos (padrão 30), abre "Alquimia" → "Reciclar" e,
//    para cada peça e raridade marcada, destrói os itens com nível abaixo do
//    limite (padrão 240). Favoritos, equipados e itens com gemas nunca entram.
//    Na forja, uma faixa de nível ("300+", "300-", "200-300") troca o Fundir
//    tudo por forjas manuais só com itens dentro da faixa (nunca as arriscadas).
// 4) Vender: a cada N minutos (padrão 5), vende da Mochila (todos os baús) os
//    itens das raridades marcadas dentro da faixa de nível.
// 5) Aprimorar: a cada N minutos, no tipo escolhido, sobe o PRIMEIRO item da
//    lista destruindo os itens das raridades e faixa de nível escolhidas.
// 6) Desempenho: desliga por CSS os efeitos visuais do site que pesam na rolagem.

(() => {
  // Pode ser injetado de novo (registro + executeScript): roda uma vez por página.
  if (window.__gameForgeLoaded) return;
  window.__gameForgeLoaded = true;

  const DEFAULTS = {
    enabled: true,
    freeThresholdPct: 10, // forja quando espaço livre <= este %
    intervalSec: 15,      // intervalo entre verificações da mochila
    cooldownSec: 120,     // espera mínima entre duas fusões
    includeEpics: false,  // fundir Épicos pode falhar e perder itens e ouro
    gemsEnabled: true,
    gemsIntervalMin: 15,  // intervalo do "Upar todas as gemas"
    includeSupremes: false, // forjar Supremas pode falhar e perder gemas e ouro
    recycleEnabled: false,  // destruir itens é irreversível: vem desligado
    recycleMaxLevel: 240,   // recicla itens com nível MENOR que este
    recycleIntervalMin: 30, // intervalo da reciclagem
    // Raridades que podem ser recicladas (as demais nunca são tocadas)
    recycleComum: true,
    recycleIncomum: true,
    recycleRaro: true,
    recycleEpico: false,
    recycleLendario: false,
    recycleImortal: false,
    // Forja: faixa de nível dos itens usados ("300+", "300-", "200-300"; vazio = Fundir tudo normal)
    forgeLevel: '',
    // Vender
    sellEnabled: false,     // vender é irreversível: vem desligado
    sellIntervalMin: 5,
    sellLevel: '300-',
    sellRarities: [0, 1, 2], // índices de RARITY_NAMES
    // Aprimorar
    enhanceEnabled: false,  // destrói itens: vem desligado
    enhanceIntervalMin: 15,
    enhancePieces: ['Arma'],
    enhanceLevel: '250+',
    enhanceRarities: [0, 1, 2],
    // Desempenho (só visual)
    perfNoFixedBg: true,     // fundo fixo: redesenha a tela toda a cada quadro da rolagem
    perfNoNavBlur: true,     // desfoque da barra do topo
    perfNoItemGlow: false,   // brilho pulsante de itens e gemas
  };

  // Cor da raridade no jogo: classe "rbg-N" do item → nome
  const ENHANCE_PIECES = ['Arma', 'Elmo', 'Armadura', 'Anel'];
  const RARITY_NAMES = ['Comum', 'Incomum', 'Raro', 'Épico', 'Lendário', 'Evento', 'Imortal', 'Arcano', 'Celestial'];

  // "300+" → nível ≥ 300; "300-" → nível ≤ 300; "200-300" → entre; vazio → qualquer.
  function parseLevelRange(s) {
    const t = String(s || '').replace(/\s+/g, '');
    if (!t) return { min: -Infinity, max: Infinity, any: true };
    let m;
    if ((m = t.match(/^(\d+)\+$/))) return { min: +m[1], max: Infinity };
    if ((m = t.match(/^(\d+)-$/))) return { min: -Infinity, max: +m[1] };
    if ((m = t.match(/^(\d+)-(\d+)$/))) return { min: Math.min(+m[1], +m[2]), max: Math.max(+m[1], +m[2]) };
    if ((m = t.match(/^(\d+)$/))) return { min: +m[1], max: +m[1] };
    return null; // inválido
  }
  const inRange = (r, lv) => Number.isFinite(lv) && lv >= r.min && lv <= r.max;
  const rangeLabel = (s) => (String(s || '').trim() ? `nível ${String(s).trim()}` : 'qualquer nível');

  function itemRarity(it) {
    const m = it.className.match(/\brbg-(\d+)\b/);
    return m ? +m[1] : -1;
  }
  function boxLevel(it) {
    const lv = it.querySelector('.lv');
    const n = lv ? parseInt(lv.textContent.replace(/\D/g, ''), 10) : NaN;
    return Number.isFinite(n) ? n : NaN;
  }
  // Favoritos e itens com gemas nunca são vendidos nem destruídos.
  const isProtected = (it) => !!it.querySelector('.fav-mark, .gem-mark');

  // Raridade exibida no jogo → chave da config. Raridade fora desta lista nunca é reciclada.
  const RECYCLE_RARITIES = {
    comum: 'recycleComum',
    incomum: 'recycleIncomum',
    raro: 'recycleRaro',
    epico: 'recycleEpico',
    lendario: 'recycleLendario',
    imortal: 'recycleImortal',
  };
  const RECYCLE_PIECES = ['Arma', 'Elmo', 'Armadura', 'Anel'];

  let cfg = { ...DEFAULTS };
  let running = false; // trava compartilhada: só uma rotina por vez
  let lastRunAt = 0;
  let notifiedLowSpace = false;
  let lastGemsRunAt = 0; // persistido por conta em chrome.storage.local
  let lastRecycleRunAt = 0; // persistido por conta em chrome.storage.local
  let lastSellRunAt = 0;
  let lastEnhanceRunAt = 0;
  let timer = null;
  let account = null; // login da conta desta aba

  // Tudo que é guardado fica separado por conta: "<chave>:<login>".
  const K = (name) => `${name}:${account}`;

  // Conta logada nesta aba: o jogo guarda em localStorage "og.me.cache".
  function detectAccount() {
    try {
      const c = JSON.parse(localStorage.getItem('og.me.cache') || 'null');
      const u = c && c.me && c.me.user;
      if (u && (u.login || u.id)) return String(u.login || u.id).toLowerCase();
    } catch (_) {}
    const h1 = document.querySelector('.sheet-head h1');
    const name = h1 && h1.firstChild && h1.firstChild.textContent.trim();
    return name ? name.toLowerCase() : null;
  }

  const log = (...a) => console.log('[Game Forge]', ...a);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const norm = (s) => (s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

  async function waitFor(fn, timeout = 5000, step = 150) {
    const end = Date.now() + timeout;
    while (Date.now() < end) {
      const v = fn();
      if (v) return v;
      await sleep(step);
    }
    return null;
  }

  function setStatus(text, key = 'status') {
    chrome.storage.local.set({ [K(key)]: { text, at: Date.now() } });
    log(`[${account}] ${text}`);
  }

  function notify(title, message) {
    chrome.runtime.sendMessage({ type: 'notify', title: `${title} (${account})`, message });
  }

  // ---------- helpers de página ----------

  function mainTabs() {
    return [...document.querySelectorAll('.tabs.main-tabs > button')];
  }

  function findTab(name) {
    return mainTabs().find((b) => norm(b.textContent).startsWith(norm(name)));
  }

  function readBag() {
    const tab = findTab('Mochila');
    if (!tab) return null;
    const m = tab.textContent.match(/(\d+)\s*\/\s*(\d+)/);
    if (!m) return null;
    const used = +m[1];
    const cap = +m[2];
    if (!cap) return null;
    return { used, cap, freePct: ((cap - used) / cap) * 100 };
  }

  function openDialogs() {
    return [...document.querySelectorAll('[role="dialog"]')].filter((d) => d.isConnected);
  }

  function dialogLabel(d) {
    return norm(d.getAttribute('aria-label') || '');
  }

  function buttonByText(root, ...texts) {
    const wanted = texts.map(norm);
    return [...root.querySelectorAll('button')].find((b) => {
      const t = norm(b.textContent);
      return wanted.some((w) => t === w || t.startsWith(w));
    });
  }

  async function closeAllDialogs() {
    for (let i = 0; i < 5; i++) {
      const dlg = openDialogs()[0];
      if (!dlg) return;
      const btn =
        dlg.querySelector('.modal-head button[aria-label="Fechar"]') ||
        buttonByText(dlg, 'Fechar', 'OK', 'Ok', 'Concluir', 'Entendi');
      if (btn) btn.click();
      else document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      await sleep(400);
    }
  }

  // Abre a modal de configuração pela engrenagem e deixa o toggle cujo texto
  // contém `optionText` ligado ou desligado, conforme `wanted`. Se não conseguir,
  // lança erro para a rotina parar antes de fundir com a opção errada.
  async function setToggleInConfig(gear, labelStart, optionText, wanted) {
    gear.click();
    const dlg = await waitFor(() => openDialogs().find((d) => dialogLabel(d).startsWith(norm(labelStart))));
    if (!dlg) throw new Error(`Modal "${labelStart}" não abriu`);
    const findInput = () => {
      const label = [...dlg.querySelectorAll('label')].find((l) => norm(l.textContent).includes(norm(optionText)));
      return label && label.querySelector('input[type="checkbox"]');
    };
    const input = findInput();
    if (!input) throw new Error(`Opção "${optionText}" não encontrada`);
    if (input.checked !== wanted) {
      input.click();
      await sleep(300);
    }
    const current = findInput(); // o jogo pode recriar o elemento após o clique
    const ok = !!current && current.checked === wanted;
    await closeAllDialogs();
    if (!ok) throw new Error(`Não consegui ${wanted ? 'ativar' : 'desativar'} "${optionText}"`);
  }

  async function withLock(fn) {
    if (running) return false;
    running = true;
    try {
      await closeAllDialogs();
      await fn();
    } finally {
      running = false;
    }
    return true;
  }

  // ---------- 1) Forja ----------

  async function ensureForgeReadyOnly() {
    const input = await waitFor(() => document.querySelector('.forge-bar .forge-only input[type="checkbox"]'));
    if (!input) throw new Error('Checkbox "Só o que já dá para forjar" não encontrado');
    if (!input.checked) {
      input.click();
      await sleep(400);
    }
    if (!input.checked) throw new Error('Não consegui ativar "Só o que já dá para forjar"');
  }

  async function clickFuseAll() {
    const btn = document.querySelector('.fuse-all-wrap .fuse-all');
    if (!btn) throw new Error('Botão "Fundir tudo" não encontrado');
    if (btn.disabled) {
      setStatus('Fundir tudo indisponível (nada para fundir)');
      return false;
    }
    btn.click();

    const isResult = (d) => dialogLabel(d).startsWith('resultado do fundir tudo');

    // Modal "Fundir tudo (VIP)": com Épicos ativados mostra o ÚLTIMO AVISO e o
    // botão "Entendo o risco, fundir tudo!". Confirmamos.
    const confirmDlg = await waitFor(() => openDialogs().find((d) => !isResult(d)), 4000);
    if (confirmDlg) {
      if (norm(confirmDlg.innerText).includes('nao ha itens suficientes')) {
        await closeAllDialogs();
        setStatus('Nada para fundir no momento');
        return false;
      }
      const confirm = [...confirmDlg.querySelectorAll('button:not([disabled])')].find((b) => {
        const t = norm(b.textContent);
        return /fundir tudo|fundir|confirmar|continuar/.test(t) && !/fechar|cancelar|voltar/.test(t);
      });
      if (!confirm) {
        await closeAllDialogs();
        setStatus('Fundir tudo não pediu confirmação: ' + confirmDlg.innerText.slice(0, 120));
        return false;
      }
      confirm.click();
    }

    // Espera a modal "Resultado do Fundir tudo" e fecha.
    const result = await waitFor(() => openDialogs().find(isResult), 30000, 300);
    if (result) {
      const summary = (result.querySelector('.modal-body') || result).innerText.split('\n').find((l) => /fus/i.test(l));
      if (summary) log(summary.trim());
      await sleep(800);
    }
    await closeAllDialogs();
    return !!result;
  }

  // Forja manual com filtro de nível. Abre cada grupo da aba Forja, garante que
  // todos os itens escolhidos estão na faixa (troca os que não estão) e clica em
  // "Forjar". Forjas arriscadas ("Forjar (arriscado)", com roleta) nunca são feitas.
  async function forgeByLevel() {
    const range = parseLevelRange(cfg.forgeLevel);
    if (!range) throw new Error(`Faixa de nível inválida na forja: "${cfg.forgeLevel}"`);
    const skipped = new Set(); // grupos que não dão para forjar nesta rodada
    let forged = 0;

    const groupKey = (g) => norm(g.querySelector('h3').textContent).replace(/·\s*\d+\/\d+.*$/, '').trim();
    const forgeDialog = () => openDialogs().find((d) => dialogLabel(d) === 'forja');
    const chosen = (d) =>
      [...d.querySelectorAll('button.ibox')].filter((b) => /item selecionado|clique para trocar/i.test(b.title));

    for (let guard = 0; guard < 60; guard++) {
      const group = [...document.querySelectorAll('.forge-group')].find((g) => {
        if (skipped.has(groupKey(g))) return false;
        const need = +((g.querySelector('h3').textContent.match(/\d+\s*\/\s*(\d+)/) || [])[1] || 0);
        const ok = [...g.querySelectorAll('button.ibox')].filter((b) => !isProtected(b) && inRange(range, boxLevel(b)));
        return need > 0 && ok.length >= need;
      });
      if (!group) break;
      const key = groupKey(group);
      const matching = [...group.querySelectorAll('button.ibox')]
        .filter((b) => !isProtected(b) && inRange(range, boxLevel(b)))
        .sort((a, b) => boxLevel(a) - boxLevel(b));
      matching[0].click();
      const dlg = await waitFor(forgeDialog, 4000);
      if (!dlg) throw new Error('A janela da Forja não abriu');

      // Troca os itens fora da faixa por itens dentro dela.
      let ok = true;
      for (let s = 0; s < 6; s++) {
        const bad = chosen(dlg).find((b) => !inRange(range, boxLevel(b)));
        if (!bad) break;
        bad.click(); // abre "Escolha o item N" com os demais itens
        await sleep(500);
        const used = new Set(chosen(dlg));
        const pick = [...dlg.querySelectorAll('button.ibox')].find(
          (b) => !used.has(b) && !/pergaminho/i.test(b.title) && !isProtected(b) && inRange(range, boxLevel(b))
        );
        if (!pick) {
          ok = false;
          break;
        }
        pick.click();
        await sleep(500);
      }
      const all = chosen(dlg);
      ok = ok && all.length > 0 && all.every((b) => inRange(range, boxLevel(b)));
      const forgeBtn = [...dlg.querySelectorAll('button:not([disabled])')].find((b) => norm(b.textContent) === 'forjar');
      if (!ok || !forgeBtn) {
        // Fora da faixa, ou forja arriscada: não mexe neste grupo.
        skipped.add(key);
        await closeAllDialogs();
        log(`forja pulada: ${key} (${!ok ? 'itens fora da faixa' : 'forja arriscada'})`);
        continue;
      }
      const levels = all.map(boxLevel).join(', ');
      forgeBtn.click();
      await waitFor(() => !dlg.isConnected || !norm(dlg.innerText).includes('serao consumidos'), 15000, 300);
      await sleep(800);
      await closeAllDialogs();
      forged++;
      log(`forjado: ${key} com níveis ${levels}`);
      await sleep(600);
    }
    if (!forged) setStatus(`Nada para forjar com ${rangeLabel(cfg.forgeLevel)}`);
    return forged;
  }

  async function runForge(before) {
    lastRunAt = Date.now();
    try {
      setStatus(`Mochila ${before.used}/${before.cap} — abrindo a Forja`);
      const forgeTab = findTab('Forja');
      if (!forgeTab) throw new Error('Aba Forja não encontrada');
      forgeTab.click();
      await waitFor(() => document.querySelector('.forge-bar'));

      await ensureForgeReadyOnly();
      let fused;
      if (String(cfg.forgeLevel || '').trim()) {
        // Com faixa de nível: forja grupo por grupo só com itens dentro da faixa.
        fused = (await forgeByLevel()) > 0;
      } else {
        const gear = document.querySelector('.fuse-all-wrap .fa-gear');
        if (!gear) throw new Error('Botão de configuração do Fundir tudo não encontrado');
        await setToggleInConfig(gear, 'Fundir tudo: configuração', 'Incluir itens Épicos', cfg.includeEpics);
        fused = await clickFuseAll();
      }

      await sleep(1500);
      const after = readBag();
      if (!after) throw new Error('Não consegui ler a mochila após a fusão');
      setStatus(`${fused ? 'Fundido' : 'Sem fusão'}: mochila ${before.used}/${before.cap} → ${after.used}/${after.cap}`);

      if (after.freePct < cfg.freeThresholdPct) {
        notifiedLowSpace = true;
        notify(
          'Mochila quase cheia',
          `Depois de forjar a mochila está em ${after.used}/${after.cap} (${after.freePct.toFixed(0)}% livre).`
        );
      }
    } catch (e) {
      setStatus('Erro: ' + e.message);
      notify('Game Forge: erro', e.message);
      await closeAllDialogs().catch(() => {});
    }
  }

  // ---------- 2) Gemas ----------

  async function runGems() {
    lastGemsRunAt = Date.now();
    chrome.storage.local.set({ [K('lastGemsRunAt')]: lastGemsRunAt });
    try {
      setStatus('Gemas: abrindo "Gemas e Sigilos"', 'gemsStatus');
      const gemsTab = findTab('Gemas e Sigilos');
      if (!gemsTab) throw new Error('Aba "Gemas e Sigilos" não encontrada');
      const gemCount = () => ((findTab('Gemas e Sigilos') || gemsTab).textContent.match(/(\d+)\s*$/) || [])[1];
      const before = gemCount();
      gemsTab.click();

      // Sub-aba "Gemas" (ao lado de "Sigilos")
      const subTab = await waitFor(() =>
        [...document.querySelectorAll('.tabs:not(.main-tabs) > button')].find((b) => norm(b.textContent).startsWith('gemas'))
      );
      if (!subTab) throw new Error('Sub-aba "Gemas" não encontrada');
      subTab.click();

      const gear = await waitFor(() => document.querySelector('.gem-gear'));
      if (!gear) throw new Error('Configuração do "Upar todas" não encontrada');
      await setToggleInConfig(gear, 'Upar todas as gemas: configuração', 'Incluir gemas Supremas', cfg.includeSupremes);

      const upBtn = await waitFor(() =>
        [...gear.parentElement.querySelectorAll('button')].find((b) => norm(b.textContent).startsWith('upar todas as gemas'))
      );
      if (!upBtn) throw new Error('Botão "Upar todas as gemas" não encontrado');
      if (upBtn.disabled) {
        setStatus('Gemas: nada para upar', 'gemsStatus');
        return;
      }
      upBtn.click();

      // Modal "Upar todas as gemas": "N combinação(ões)... Custo total" → Confirmar
      const dlg = await waitFor(() => openDialogs().find((d) => dialogLabel(d).startsWith('upar todas as gemas')), 4000);
      if (!dlg) throw new Error('Modal de confirmação do "Upar todas" não abriu');
      // A modal abre com "Calculando..." e o Confirmar desabilitado; espera o cálculo.
      await waitFor(() => !norm(dlg.innerText).includes('calculando'), 15000, 200);
      await sleep(300);
      const summary = dlg.innerText.split('\n').find((l) => /combina/i.test(l)) || '';
      const confirm = [...dlg.querySelectorAll('button:not([disabled])')].find((b) => {
        const t = norm(b.textContent);
        return /confirmar|upar|continuar/.test(t) && !/fechar|cancelar|voltar/.test(t);
      });
      if (!confirm) {
        await closeAllDialogs();
        setStatus('Gemas: nada para upar' + (summary ? ` (${summary.trim()})` : ''), 'gemsStatus');
        return;
      }
      confirm.click();

      // A modal fecha sozinha ao terminar (não há tela de resultado).
      // Por segurança, fecha qualquer coisa que tenha sobrado.
      await waitFor(() => !dlg.isConnected || openDialogs().some((d) => d !== dlg), 30000, 300);
      await sleep(1500);
      await closeAllDialogs();
      const combos = (summary.match(/(\d+)\s*combina/i) || [])[1];
      setStatus(
        `Gemas upadas${combos ? `: ${combos} combinação(ões)` : ''}${before ? ` — gemas ${before} → ${gemCount()}` : ''}`,
        'gemsStatus'
      );
    } catch (e) {
      setStatus('Gemas — erro: ' + e.message, 'gemsStatus');
      notify('Game Forge: erro nas gemas', e.message);
      await closeAllDialogs().catch(() => {});
    }
  }

  // ---------- 3) Reciclar ----------

  // Nível do item: o título traz "Nome · nv 85 — clique para destruir"; senão, o selo .lv.
  function itemLevel(it) {
    const m = (it.title || '').match(/\bnv\.?\s*(\d+)/i);
    if (m) return +m[1];
    const lv = it.querySelector('.lv');
    return lv && /^\d+$/.test(lv.textContent.trim()) ? +lv.textContent.trim() : NaN;
  }

  // Itens da grade atual que podem ser reciclados. O jogo já esconde favoritos,
  // equipados e itens com gemas desta grade; checamos de novo por segurança.
  function recycleCandidates() {
    return [...document.querySelectorAll('.alx-grid button.ibox')].filter((it) => {
      if (it.disabled || it.querySelector('.fav-mark, .gem-mark')) return false;
      const lv = itemLevel(it);
      return Number.isFinite(lv) && lv < cfg.recycleMaxLevel;
    });
  }

  function alxPicks() {
    return [...document.querySelectorAll('button.alx-pick')];
  }

  // Se o jogo pedir confirmação (opção "Confirmar ao destruir Raro ou melhor"), confirma.
  async function confirmDestroyIfAsked() {
    const dlg = await waitFor(() => openDialogs()[0], 600, 100);
    if (!dlg) return;
    const btn = [...dlg.querySelectorAll('button:not([disabled])')].find((b) => {
      const t = norm(b.textContent);
      return /destruir|reciclar|confirmar|sim/.test(t) && !/fechar|cancelar|voltar|nao/.test(t);
    });
    if (btn) btn.click();
    else await closeAllDialogs();
    await sleep(300);
  }

  // dryRun: só lista o que seria reciclado, sem clicar em nenhum item.
  async function runRecycle({ dryRun = false } = {}) {
    if (!dryRun) {
      lastRecycleRunAt = Date.now();
      chrome.storage.local.set({ [K('lastRecycleRunAt')]: lastRecycleRunAt });
    }
    const plan = [];
    let destroyed = 0;
    try {
      setStatus(`${dryRun ? 'Simulação' : 'Reciclar'}: abrindo Alquimia`, 'recycleStatus');
      const alxTab = findTab('Alquimia');
      if (!alxTab) throw new Error('Aba "Alquimia" não encontrada');
      alxTab.click();
      const modeBtn = await waitFor(() =>
        [...document.querySelectorAll('.alx-modes > button')].find((b) => norm(b.textContent) === 'reciclar')
      );
      if (!modeBtn) throw new Error('Modo "Reciclar" da Alquimia não encontrado');
      modeBtn.click();
      await sleep(500);

      for (const piece of RECYCLE_PIECES) {
        const pieceBtn = await waitFor(() => alxPicks().find((b) => b.title === piece));
        if (!pieceBtn) throw new Error(`Peça "${piece}" não encontrada na Alquimia`);
        pieceBtn.click();
        await sleep(400);

        const rarityNames = alxPicks()
          .filter((b) => !RECYCLE_PIECES.includes(b.title) && !b.disabled)
          .map((b) => (norm(b.textContent).match(/^[a-z]+/) || [])[0])
          .filter((r) => r && cfg[RECYCLE_RARITIES[r]]);

        for (const rarity of rarityNames) {
          const rarityBtn = () =>
            alxPicks().find((b) => !RECYCLE_PIECES.includes(b.title) && (norm(b.textContent).match(/^[a-z]+/) || [])[0] === rarity);
          const rb = rarityBtn();
          if (!rb || rb.disabled) continue;
          rb.click();
          await sleep(400);

          if (dryRun) {
            for (const it of recycleCandidates()) plan.push(`${piece} · ${rarity} · ${it.title.split(' — ')[0]}`);
            continue;
          }

          // Destrói um por vez; a grade é recriada a cada clique, então busca de novo.
          for (let guard = 0; guard < 300; guard++) {
            const it = recycleCandidates()[0];
            if (!it) break;
            const label = it.title.split(' — ')[0];
            const countBefore = document.querySelectorAll('.alx-grid button.ibox').length;
            it.click();
            await confirmDestroyIfAsked();
            const gone = await waitFor(
              () => !it.isConnected || document.querySelectorAll('.alx-grid button.ibox').length < countBefore,
              4000,
              150
            );
            if (!gone) throw new Error(`O item "${label}" não foi destruído`);
            destroyed++;
            plan.push(`${piece} · ${rarity} · ${label}`);
            await sleep(250);
            // Se a raridade sumiu da seleção após destruir, reseleciona.
            if (!document.querySelector('.alx-grid')) {
              const again = rarityBtn();
              if (!again || again.disabled) break;
              again.click();
              await sleep(400);
            }
          }
        }
      }

      await closeAllDialogs();
      if (dryRun) chrome.storage.local.set({ [K('recyclePreview')]: { at: Date.now(), items: plan } });
      setStatus(
        dryRun
          ? `Simulação: ${plan.length} item(ns) seriam reciclados (nível < ${cfg.recycleMaxLevel})`
          : `Reciclados ${destroyed} item(ns) com nível < ${cfg.recycleMaxLevel}`,
        'recycleStatus'
      );
    } catch (e) {
      setStatus(`Reciclar — erro (${destroyed} reciclados antes): ${e.message}`, 'recycleStatus');
      notify('Game Forge: erro ao reciclar', e.message);
      await closeAllDialogs().catch(() => {});
    }
    return plan;
  }

  // Confirma a modal que o jogo abrir depois de um botão destrutivo (vender/aprimorar).
  async function confirmDialogIfAsked(re, timeout = 1500) {
    const dlg = await waitFor(() => openDialogs()[0], timeout, 100);
    if (!dlg) return false;
    await waitFor(() => !norm(dlg.innerText).includes('calculando'), 10000, 200);
    const btn = [...dlg.querySelectorAll('button:not([disabled])')].find((b) => {
      const t = norm(b.textContent);
      return re.test(t) && !/fechar|cancelar|voltar|^nao/.test(t);
    });
    if (!btn) {
      const txt = dlg.innerText.slice(0, 120);
      await closeAllDialogs();
      throw new Error('Confirmação inesperada: ' + txt);
    }
    btn.click();
    await sleep(800);
    return true;
  }

  // ---------- 4) Vender ----------

  // dryRun: só lista o que seria vendido, sem marcar nada.
  async function runSell({ dryRun = false } = {}) {
    if (!dryRun) {
      lastSellRunAt = Date.now();
      chrome.storage.local.set({ [K('lastSellRunAt')]: lastSellRunAt });
    }
    const plan = [];
    let sold = 0;
    let gold = 0;
    try {
      const range = parseLevelRange(cfg.sellLevel);
      if (!range) throw new Error(`Faixa de nível inválida: "${cfg.sellLevel}"`);
      const rarities = new Set(cfg.sellRarities || []);
      if (!rarities.size) throw new Error('Nenhuma raridade marcada para vender');
      setStatus(`${dryRun ? 'Simulação' : 'Vender'}: abrindo a Mochila`, 'sellStatus');
      const bagTab = findTab('Mochila');
      if (!bagTab) throw new Error('Aba "Mochila" não encontrada');
      bagTab.click();
      await sleep(600);
      const area = () => document.querySelector('.tabs.main-tabs').parentElement;
      const btn = (text) => [...area().querySelectorAll('button')].find((b) => norm(b.textContent).startsWith(norm(text)));
      const chests = () => [...document.querySelectorAll('button.chest-tab:not(.buy)')];
      const wanted = () =>
        [...area().querySelectorAll('button.ibox')].filter(
          (it) => !isProtected(it) && rarities.has(itemRarity(it)) && inRange(range, boxLevel(it))
        );

      const nChests = chests().length || 1;
      for (let c = 0; c < nChests; c++) {
        const chest = chests()[c];
        if (chest) {
          if (/\b0\s*\/\s*\d+/.test(chest.textContent)) continue; // baú vazio
          chest.click();
          await sleep(600);
        }
        const chestName = chest ? chest.textContent.replace(/\d+\s*\/\s*\d+/, '').trim() : 'Mochila';
        if (dryRun) {
          for (const it of wanted()) plan.push(`${chestName} · ${RARITY_NAMES[itemRarity(it)] || '?'} · ${it.title} nv ${boxLevel(it)}`);
          continue;
        }
        const items = wanted();
        if (!items.length) continue;
        const sel = btn('Selecionar');
        if (!sel) throw new Error('Botão "Selecionar" não encontrado');
        sel.click();
        await sleep(500);
        // A grade pode ser recriada: marca pelo índice, buscando de novo a cada clique.
        for (let guard = 0; guard < 300; guard++) {
          const it = wanted().find((b) => !b.classList.contains('sel'));
          if (!it) break;
          plan.push(`${chestName} · ${RARITY_NAMES[itemRarity(it)] || '?'} · ${it.title} nv ${boxLevel(it)}`);
          it.click();
          await sleep(120);
        }
        const sellBtn = await waitFor(() => {
          const b = btn('Vender (');
          return b && !b.disabled ? b : null;
        }, 3000);
        if (!sellBtn) throw new Error('Botão "Vender" não ficou disponível');
        const n = +((sellBtn.textContent.match(/\((\d+)\)/) || [])[1] || 0);
        const g = +((sellBtn.textContent.match(/([\d.]+)\s*g/i) || [])[1] || '0').replace(/\./g, '');
        sellBtn.click();
        await confirmDialogIfAsked(/vender|confirmar|sim/);
        await waitFor(() => !btn('Vender (') || /\(0\)/.test(btn('Vender (').textContent), 8000, 200);
        await closeAllDialogs();
        const cancel = btn('Cancelar');
        if (cancel) cancel.click();
        sold += n;
        gold += g;
        await sleep(500);
      }
      if (dryRun) chrome.storage.local.set({ [K('sellPreview')]: { at: Date.now(), items: plan } });
      setStatus(
        dryRun
          ? `Simulação: ${plan.length} item(ns) seriam vendidos (${rangeLabel(cfg.sellLevel)})`
          : `Vendidos ${sold} item(ns)${gold ? ` por ${gold.toLocaleString('pt-BR')}g` : ''} (${rangeLabel(cfg.sellLevel)})`,
        'sellStatus'
      );
    } catch (e) {
      setStatus(`Vender — erro (${sold} vendidos antes): ${e.message}`, 'sellStatus');
      notify('Game Forge: erro ao vender', e.message);
      await closeAllDialogs().catch(() => {});
    }
    return plan;
  }

  // ---------- 5) Aprimorar ----------

  // Para cada tipo marcado, o item que sobe de nível é SEMPRE o primeiro da lista
  // "1. Item que sobe de nível". Os destruídos (até 30) são os da lista 2 com
  // raridade e nível escolhidos.
  async function runEnhance({ dryRun = false } = {}) {
    if (!dryRun) {
      lastEnhanceRunAt = Date.now();
      chrome.storage.local.set({ [K('lastEnhanceRunAt')]: lastEnhanceRunAt });
    }
    const preview = [];
    const done = [];
    try {
      const range = parseLevelRange(cfg.enhanceLevel);
      if (!range) throw new Error(`Faixa de nível inválida: "${cfg.enhanceLevel}"`);
      const rarities = new Set(cfg.enhanceRarities || []);
      if (!rarities.size) throw new Error('Nenhuma raridade marcada para aprimorar');
      const pieces = (cfg.enhancePieces || []).filter((p) => ENHANCE_PIECES.includes(p));
      if (!pieces.length) throw new Error('Nenhum tipo marcado para aprimorar');
      setStatus(`${dryRun ? 'Simulação' : 'Aprimorar'}: abrindo a aba Aprimorar`, 'enhanceStatus');
      const tab = findTab('Aprimorar');
      if (!tab) throw new Error('Aba "Aprimorar" não encontrada');
      tab.click();
      await sleep(600);
      for (const piece of pieces) {
        const r = await enhanceOne(piece, range, rarities, dryRun);
        if (dryRun) preview.push(...r.lines);
        done.push(r.summary);
      }
      if (dryRun) chrome.storage.local.set({ [K('enhancePreview')]: { at: Date.now(), items: preview } });
      setStatus(`${dryRun ? 'Simulação: ' : ''}${done.join(' · ')}`, 'enhanceStatus');
    } catch (e) {
      setStatus(`Aprimorar — erro${done.length ? ` (feito: ${done.join(' · ')})` : ''}: ${e.message}`, 'enhanceStatus');
      notify('Game Forge: erro ao aprimorar', e.message);
      await closeAllDialogs().catch(() => {});
    }
    return preview;
  }

  async function enhanceOne(pieceName, range, rarities, dryRun) {
    const area = () => document.querySelector('.tabs.main-tabs').parentElement;
    // Botões da área, sem as abas principais (a aba também se chama "Aprimorar").
    const areaButtons = () => [...area().querySelectorAll('button')].filter((b) => !b.closest('.main-tabs'));
    const piece = await waitFor(() =>
      [...area().querySelectorAll('.tabs:not(.main-tabs) > button')].find((b) => norm(b.textContent) === norm(pieceName))
    );
    if (!piece) throw new Error(`Tipo "${pieceName}" não encontrado no Aprimorar`);
    piece.click();
    await sleep(700);
    const cols = () => {
      const pk = area().querySelector('.tm-pick');
      return pk ? [...pk.children] : [];
    };
    const target = await waitFor(() => cols()[0] && cols()[0].querySelector('button.ibox'), 3000);
    if (!target) return { lines: [], summary: `${pieceName}: nenhum item` };
    const targetName = `${target.title} nv ${boxLevel(target)}`;
    if (!target.classList.contains('sel')) target.click();
    await sleep(700);

    const wanted = () =>
      [...(cols()[1] ? cols()[1].querySelectorAll('button.ibox') : [])].filter(
        (it) => !isProtected(it) && rarities.has(itemRarity(it)) && inRange(range, boxLevel(it))
      );
    const clearBtn = areaButtons().find((b) => norm(b.textContent) === 'limpar');
    if (clearBtn) {
      clearBtn.click();
      await sleep(300);
    }
    const label = (it) => `${RARITY_NAMES[itemRarity(it)] || '?'} · ${it.title} nv ${boxLevel(it)}`;
    const plan = [];
    if (dryRun) {
      for (const it of wanted().slice(0, 30)) plan.push(label(it)); // não marca nada
      return {
        lines: [`${pieceName} — sobe: ${targetName}`, ...plan.map((l) => `${pieceName} · ${l}`)],
        summary: `${pieceName}: ${targetName} receberia ${plan.length} item(ns)`,
      };
    }
    for (let guard = 0; guard < 30; guard++) {
      const it = wanted().find((b) => !b.classList.contains('sel'));
      if (!it) break;
      plan.push(label(it));
      it.click();
      await sleep(150);
    }
    if (!plan.length) return { lines: [], summary: `${pieceName}: nada para destruir` };

    const calc = areaButtons().find((b) => norm(b.textContent) === 'calcular');
    if (!calc) throw new Error('Botão "Calcular" não encontrado');
    calc.click();
    // Depois de Calcular aparece o botão vermelho "Aprimorar..."
    const go = await waitFor(
      () => areaButtons().find((b) => !b.disabled && /^aprimorar/.test(norm(b.textContent))),
      8000
    );
    if (!go) throw new Error('Botão "Aprimorar..." não apareceu depois de Calcular');
    const lvBefore = boxLevel(target);
    go.click();
    await confirmDialogIfAsked(/aprimorar|destruir|confirmar|sim|continuar/, 3000);
    // Ao terminar, o jogo mostra por cima "<item> recebeu experiência" com um
    // botão "Fechar" (não é um [role=dialog]). Espera essa tela e fecha.
    const nearText = (el) => {
      // Sobe alguns níveis até achar o bloco com a mensagem do resultado.
      for (let p = el.parentElement, i = 0; p && i < 6; p = p.parentElement, i++) {
        const t = norm(p.innerText || '');
        if (t.length > 20) return t;
      }
      return '';
    };
    const resultClose = () =>
      [...document.querySelectorAll('button')].find(
        (b) =>
          norm(b.textContent) === 'fechar' &&
          b.offsetParent !== null &&
          /recebeu experiencia|subiu/.test(nearText(b))
      );
    const doneBtn = await waitFor(() => resultClose(), 15000, 300);
    if (doneBtn) {
      await sleep(600);
      doneBtn.click();
      await sleep(500);
      const again = resultClose(); // caso a tela tenha sido recriada
      if (again) again.click();
    }
    await closeAllDialogs();
    if (!doneBtn) throw new Error(`${pieceName}: o jogo não mostrou o resultado do aprimorar`);
    const t2 = cols()[0] && cols()[0].querySelector('button.ibox');
    const lvAfter = t2 ? boxLevel(t2) : NaN;
    return {
      lines: [],
      summary:
        `${pieceName}: ${targetName}${Number.isFinite(lvAfter) ? ` → nv ${lvAfter}` : ''} com ${plan.length} item(ns)` +
        (lvAfter === lvBefore ? ' (ganhou XP)' : ''),
    };
  }

  // ---------- agendamento ----------

  async function tick() {
    if (running || !account) return;
    // A conta da aba mudou (logout/login com outra conta): recarrega o estado dela.
    const acc = detectAccount();
    if (acc && acc !== account) return loadAccount(acc);
    const bag = readBag();
    if (!bag) return; // não está na página do personagem

    // 1) Forja
    if (cfg.enabled) {
      if (bag.freePct > cfg.freeThresholdPct) {
        notifiedLowSpace = false; // espaço voltou ao normal
      } else if (Date.now() - lastRunAt >= cfg.cooldownSec * 1000 && !notifiedLowSpace) {
        await withLock(() => runForge(bag));
        return;
      }
    }

    // 2) Gemas
    if (cfg.gemsEnabled && Date.now() - lastGemsRunAt >= Math.max(1, cfg.gemsIntervalMin) * 60000) {
      await withLock(runGems);
      return;
    }

    // 3) Reciclar
    if (cfg.recycleEnabled && Date.now() - lastRecycleRunAt >= Math.max(1, cfg.recycleIntervalMin) * 60000) {
      await withLock(() => runRecycle());
      return;
    }

    // 4) Vender
    if (cfg.sellEnabled && Date.now() - lastSellRunAt >= Math.max(1, cfg.sellIntervalMin) * 60000) {
      await withLock(() => runSell());
      return;
    }

    // 5) Aprimorar
    if (cfg.enhanceEnabled && Date.now() - lastEnhanceRunAt >= Math.max(1, cfg.enhanceIntervalMin) * 60000) {
      await withLock(() => runEnhance());
    }
  }

  // ---------- desempenho ----------

  // Só as animações decorativas de itens e gemas: as das janelas (forja, roleta,
  // aprimorar) ficam, porque o jogo pode esperar que elas terminem.
  const PERF_CSS = {
    perfNoFixedBg: 'body { background-attachment: scroll !important; }',
    perfNoNavBlur: '.nav { backdrop-filter: none !important; }',
    perfNoItemGlow: `
      .ibox[class*="rbg-"], .iframe[class*="rbg-"], [class*="rbg-"] .iframe,
      .ibox[class*="rbg-"]::before, .ibox[class*="rbg-"]::after,
      .iframe[class*="rbg-"]::before, .iframe[class*="rbg-"]::after,
      .gem, .gem-cv { animation: none !important; }`,
  };

  function applyPerf() {
    let style = document.getElementById('game-forge-perf');
    if (!style) {
      style = document.createElement('style');
      style.id = 'game-forge-perf';
      document.head.appendChild(style);
    }
    style.textContent = Object.keys(PERF_CSS).filter((k) => cfg[k]).map((k) => PERF_CSS[k]).join('\n');
  }

  function schedule() {
    clearInterval(timer);
    timer = setInterval(tick, Math.max(5, cfg.intervalSec) * 1000);
  }

  // Carrega config e estado da conta. Na primeira vez de uma conta, parte dos
  // padrões (ou da config antiga global, de antes da separação por conta).
  async function loadAccount(acc) {
    account = acc;
    lastRunAt = 0;
    notifiedLowSpace = false;
    const local = await chrome.storage.local.get([
      K('cfg'),
      K('lastGemsRunAt'),
      K('lastRecycleRunAt'),
      K('lastSellRunAt'),
      K('lastEnhanceRunAt'),
    ]);
    let accCfg = local[K('cfg')];
    if (!accCfg) {
      const legacy = await chrome.storage.sync.get(DEFAULTS).catch(() => DEFAULTS);
      accCfg = { ...DEFAULTS, ...legacy };
      await chrome.storage.local.set({ [K('cfg')]: accCfg });
    }
    cfg = { ...DEFAULTS, ...accCfg };
    lastGemsRunAt = local[K('lastGemsRunAt')] || 0;
    lastRecycleRunAt = local[K('lastRecycleRunAt')] || 0;
    lastSellRunAt = local[K('lastSellRunAt')] || 0;
    lastEnhanceRunAt = local[K('lastEnhanceRunAt')] || 0;
    log(`conta detectada: ${account}`);
    applyPerf();
    schedule();
  }

  (async () => {
    const acc = await waitFor(detectAccount, 60000, 1000);
    if (!acc) return log('conta não detectada; extensão inativa nesta aba');
    await loadAccount(acc);
    tick();
  })();

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local' || !account || !changes[K('cfg')]) return;
    cfg = { ...DEFAULTS, ...changes[K('cfg')].newValue };
    applyPerf();
    schedule();
  });

  // Mensagens do popup
  chrome.runtime.onMessage.addListener((msg, _s, reply) => {
    if (!msg) return;
    const runners = {
      runNow: (bag) => runForge(bag),
      runGemsNow: () => runGems(),
      runRecycleNow: () => runRecycle(),
      recyclePreview: () => runRecycle({ dryRun: true }),
      runSellNow: () => runSell(),
      sellPreview: () => runSell({ dryRun: true }),
      runEnhanceNow: () => runEnhance(),
      enhancePreview: () => runEnhance({ dryRun: true }),
    };
    if (runners[msg.type]) {
      if (!account) return reply({ ok: false, error: 'Conta ainda não detectada nesta aba.' });
      const bag = readBag();
      if (!bag) return reply({ ok: false, error: 'Abra a página do personagem (aba com a Mochila).' });
      if (running) return reply({ ok: false, error: 'Já está rodando.' });
      withLock(() => runners[msg.type](bag));
      reply({ ok: true });
    } else if (msg.type === 'getState') {
      reply({ account, bag: readBag() });
    }
  });
})();
