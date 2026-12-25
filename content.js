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
  };

  let cfg = { ...DEFAULTS };
  let running = false; // trava compartilhada: só uma rotina por vez
  let lastRunAt = 0;
  let notifiedLowSpace = false;
  let lastGemsRunAt = 0; // persistido por conta em chrome.storage.local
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

  async function runForge(before) {
    lastRunAt = Date.now();
    try {
      setStatus(`Mochila ${before.used}/${before.cap} — abrindo a Forja`);
      const forgeTab = findTab('Forja');
      if (!forgeTab) throw new Error('Aba Forja não encontrada');
      forgeTab.click();
      await waitFor(() => document.querySelector('.forge-bar'));

      await ensureForgeReadyOnly();
      const gear = document.querySelector('.fuse-all-wrap .fa-gear');
      if (!gear) throw new Error('Botão de configuração do Fundir tudo não encontrado');
      await setToggleInConfig(gear, 'Fundir tudo: configuração', 'Incluir itens Épicos', cfg.includeEpics);
      const fused = await clickFuseAll();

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
    }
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
    const local = await chrome.storage.local.get([K('cfg'), K('lastGemsRunAt')]);
    let accCfg = local[K('cfg')];
    if (!accCfg) {
      const legacy = await chrome.storage.sync.get(DEFAULTS).catch(() => DEFAULTS);
      accCfg = { ...DEFAULTS, ...legacy };
      await chrome.storage.local.set({ [K('cfg')]: accCfg });
    }
    cfg = { ...DEFAULTS, ...accCfg };
    lastGemsRunAt = local[K('lastGemsRunAt')] || 0;
    log(`conta detectada: ${account}`);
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
    schedule();
  });

  // Mensagens do popup
  chrome.runtime.onMessage.addListener((msg, _s, reply) => {
    if (!msg) return;
    if (msg.type === 'runNow' || msg.type === 'runGemsNow') {
      if (!account) return reply({ ok: false, error: 'Conta ainda não detectada nesta aba.' });
      const bag = readBag();
      if (!bag) return reply({ ok: false, error: 'Abra a página do personagem (aba com a Mochila).' });
      if (running) return reply({ ok: false, error: 'Já está rodando.' });
      withLock(() => (msg.type === 'runNow' ? runForge(bag) : runGems()));
      reply({ ok: true });
    } else if (msg.type === 'getState') {
      reply({ account, bag: readBag() });
    }
  });
})();
