// O popup mostra e altera só a conta logada na aba ativa.
// Tudo fica em chrome.storage.local com a chave "<nome>:<login>".
// O site do jogo não fica fixo no código: é escolhido aqui ("Usar o site desta aba").
const DEFAULTS = {
  enabled: true,
  freeThresholdPct: 10,
  intervalSec: 15,
  cooldownSec: 120,
  includeEpics: false,
  gemsEnabled: true,
  gemsIntervalMin: 15,
  includeSupremes: false,
  recycleEnabled: false,
  recycleMaxLevel: 250,
  recycleIntervalMin: 30,
  recycleComum: true,
  recycleIncomum: true,
  recycleRaro: true,
  recycleEpico: false,
  recycleLendario: false,
  recycleImortal: false,
};
const $ = (id) => document.getElementById(id);
let account = null;
let tab = null;
const K = (name) => `${name}:${account}`;

function show(section) {
  $('setup').hidden = section !== 'setup';
  $('main').hidden = section !== 'main';
}
const msg = (t) => ($('msg').textContent = t || '');

function originOf(url) {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' ? u.origin : null;
  } catch (_) {
    return null;
  }
}

// ---------- configuração do site ----------

$('useSite').addEventListener('click', async () => {
  const origin = tab && originOf(tab.url);
  if (!origin) return msg('Abra o site do jogo (https) nesta aba.');
  // Salva antes de pedir a permissão: se o popup fechar durante o pedido,
  // o background registra o script assim que a permissão for concedida.
  await chrome.storage.local.set({ siteOrigin: origin });
  const granted = await chrome.permissions.request({ origins: [`${origin}/*`] });
  if (!granted) {
    await chrome.storage.local.remove('siteOrigin');
    return msg('Permissão negada.');
  }
  chrome.runtime.sendMessage({ type: 'setSite', origin, tabId: tab.id }, () => {
    msg('Site configurado. Se nada aparecer, recarregue a página do jogo.');
    setTimeout(init, 1500);
  });
});

$('changeSite').addEventListener('click', async () => {
  const { siteOrigin } = await chrome.storage.local.get('siteOrigin');
  if (siteOrigin) await chrome.permissions.remove({ origins: [`${siteOrigin}/*`] }).catch(() => {});
  await chrome.storage.local.remove('siteOrigin');
  account = null;
  init();
});

// ---------- configuração por conta ----------

function showStatus() {
  if (!account) return;
  chrome.storage.local.get([K('status'), K('gemsStatus'), K('recycleStatus'), K('recyclePreview')], (s) => {
    const fmt = (st) => `${new Date(st.at).toLocaleTimeString()} — ${st.text}`;
    $('status').textContent = s[K('status')] ? fmt(s[K('status')]) : '';
    $('gemsStatus').textContent = s[K('gemsStatus')] ? fmt(s[K('gemsStatus')]) : '';
    $('recycleStatus').textContent = s[K('recycleStatus')] ? fmt(s[K('recycleStatus')]) : '';
    // Lista da última simulação (o que seria reciclado)
    const prev = s[K('recyclePreview')];
    const list = $('recyclePreview');
    list.textContent = '';
    for (const line of (prev && prev.items) || []) {
      const li = document.createElement('li');
      li.textContent = line;
      list.appendChild(li);
    }
    list.hidden = !list.children.length;
  });
}

async function loadConfig() {
  const got = await chrome.storage.local.get(K('cfg'));
  const cfg = { ...DEFAULTS, ...(got[K('cfg')] || {}) };
  for (const k of Object.keys(DEFAULTS)) {
    const el = $(k);
    if (el.type === 'checkbox') el.checked = cfg[k];
    else el.value = cfg[k];
  }
}

for (const k of Object.keys(DEFAULTS)) {
  $(k).addEventListener('change', async () => {
    if (!account) return;
    const el = $(k);
    const got = await chrome.storage.local.get(K('cfg'));
    const cfg = { ...DEFAULTS, ...(got[K('cfg')] || {}) };
    cfg[k] = el.type === 'checkbox' ? el.checked : Number(el.value);
    chrome.storage.local.set({ [K('cfg')]: cfg });
  });
}

chrome.storage.onChanged.addListener((_c, area) => area === 'local' && showStatus());

function bindRun(btnId, type, outId) {
  $(btnId).addEventListener('click', () => {
    if (!tab) return;
    chrome.tabs.sendMessage(tab.id, { type }, (r) => {
      if (chrome.runtime.lastError || !r) $(outId).textContent = 'Recarregue a página do jogo.';
      else if (!r.ok) $(outId).textContent = r.error;
    });
  });
}
bindRun('runNow', 'runNow', 'status');
bindRun('runGemsNow', 'runGemsNow', 'gemsStatus');
bindRun('recycleSimulate', 'recyclePreview', 'recycleStatus');

// Reciclar é irreversível: pede confirmação no próprio popup.
$('runRecycleNow').addEventListener('click', () => {
  if (!tab) return;
  const ok = confirm(
    `Reciclar agora todos os itens com nível abaixo de ${$('recycleMaxLevel').value} das raridades marcadas? Não dá para desfazer.`
  );
  if (!ok) return;
  chrome.tabs.sendMessage(tab.id, { type: 'runRecycleNow' }, (r) => {
    if (chrome.runtime.lastError || !r) $('recycleStatus').textContent = 'Recarregue a página do jogo.';
    else if (!r.ok) $('recycleStatus').textContent = r.error;
  });
});

// ---------- inicialização ----------

async function init() {
  msg('');
  [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const { siteOrigin } = await chrome.storage.local.get('siteOrigin');
  $('changeSite').hidden = !siteOrigin;

  if (!siteOrigin) {
    show('setup');
    const o = tab && originOf(tab.url);
    $('setupInfo').textContent = o
      ? `Abra a página do personagem do jogo nesta aba e clique abaixo para usar ${o}.`
      : 'Abra a página do personagem do jogo nesta aba e clique abaixo.';
    return;
  }

  show('main');
  if (!tab || originOf(tab.url) !== siteOrigin) {
    $('main').hidden = true;
    return msg(`Abra o jogo (${siteOrigin}) nesta aba.`);
  }

  chrome.tabs.sendMessage(tab.id, { type: 'getState' }, async (r) => {
    if (chrome.runtime.lastError || !r) {
      $('main').hidden = true;
      return msg('Recarregue a página do jogo.');
    }
    if (!r.account) {
      $('main').hidden = true;
      return msg('Conta ainda não detectada nesta aba.');
    }
    account = r.account;
    $('account').textContent = `Conta: ${account}`;
    $('bag').textContent = r.bag
      ? `Mochila: ${r.bag.used}/${r.bag.cap} (${r.bag.freePct.toFixed(0)}% livre)`
      : 'Abra a página do personagem.';
    await loadConfig();
    showStatus();
  });
}

init();
