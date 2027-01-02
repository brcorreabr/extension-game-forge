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
  recycleMaxLevel: 240,
  recycleIntervalMin: 30,
  recycleComum: true,
  recycleIncomum: true,
  recycleRaro: true,
  recycleEpico: false,
  recycleLendario: false,
  recycleImortal: false,
  forgeLevel: '',
  sellEnabled: false,
  sellIntervalMin: 5,
  sellLevel: '300-',
  sellRarities: [0, 1, 2],
  enhanceEnabled: false,
  enhanceIntervalMin: 15,
  enhancePieces: ['Arma'],
  enhanceLevel: '250+',
  enhanceRarities: [0, 1, 2],
  perfNoFixedBg: true,
  perfNoNavBlur: true,
  perfNoItemGlow: false,
};
// Mesma ordem das classes "rbg-N" do jogo (ver content.js)
const RARITY_NAMES = ['Comum', 'Incomum', 'Raro', 'Épico', 'Lendário', 'Evento', 'Imortal', 'Arcano', 'Celestial'];
// Listas de caixas: chave da config → opções. Raridades guardam o índice; tipos, o nome.
const RARITY_OPTS = RARITY_NAMES.map((name, i) => ({ name, value: i }));
const LIST_OPTIONS = {
  sellRarities: RARITY_OPTS,
  enhanceRarities: RARITY_OPTS,
  enhancePieces: ['Arma', 'Elmo', 'Armadura', 'Anel'].map((name) => ({ name, value: name })),
};
const ARRAY_KEYS = Object.keys(LIST_OPTIONS);
const $ = (id) => document.getElementById(id);

// Caixas de Vender e Aprimorar: id "<chave>-<posição>"
for (const box of document.querySelectorAll('[data-options]')) {
  const key = box.dataset.options;
  LIST_OPTIONS[key].forEach(({ name }, i) => {
    const label = document.createElement('label');
    label.textContent = name + ' ';
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.id = `${key}-${i}`;
    label.appendChild(input);
    box.appendChild(label);
  });
}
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
  const statuses = ['status', 'gemsStatus', 'recycleStatus', 'sellStatus', 'enhanceStatus'];
  const previews = ['recyclePreview', 'sellPreview', 'enhancePreview'];
  chrome.storage.local.get([...statuses, ...previews].map(K), (s) => {
    const fmt = (st) => `${new Date(st.at).toLocaleTimeString()} — ${st.text}`;
    for (const k of statuses) $(k).textContent = s[K(k)] ? fmt(s[K(k)]) : '';
    // Lista da última simulação de cada rotina
    for (const k of previews) {
      const prev = s[K(k)];
      const list = $(k);
      list.textContent = '';
      for (const line of (prev && prev.items) || []) {
        const li = document.createElement('li');
        li.textContent = line;
        list.appendChild(li);
      }
      list.hidden = !list.children.length;
    }
  });
}

async function loadConfig() {
  const got = await chrome.storage.local.get(K('cfg'));
  const cfg = { ...DEFAULTS, ...(got[K('cfg')] || {}) };
  for (const k of Object.keys(DEFAULTS)) {
    if (ARRAY_KEYS.includes(k)) {
      LIST_OPTIONS[k].forEach(({ value }, i) => ($(`${k}-${i}`).checked = (cfg[k] || []).includes(value)));
      continue;
    }
    const el = $(k);
    if (el.type === 'checkbox') el.checked = cfg[k];
    else el.value = cfg[k];
  }
}

async function saveKey(k, value) {
  if (!account) return;
  const got = await chrome.storage.local.get(K('cfg'));
  const cfg = { ...DEFAULTS, ...(got[K('cfg')] || {}) };
  cfg[k] = value;
  chrome.storage.local.set({ [K('cfg')]: cfg });
}

for (const k of Object.keys(DEFAULTS)) {
  if (ARRAY_KEYS.includes(k)) {
    LIST_OPTIONS[k].forEach((_, i) =>
      $(`${k}-${i}`).addEventListener('change', () =>
        saveKey(k, LIST_OPTIONS[k].filter((_, j) => $(`${k}-${j}`).checked).map((o) => o.value))
      )
    );
    continue;
  }
  $(k).addEventListener('change', () => {
    const el = $(k);
    const value = el.type === 'checkbox' ? el.checked : el.type === 'number' ? Number(el.value) : el.value.trim();
    saveKey(k, value);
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

bindRun('sellSimulate', 'sellPreview', 'sellStatus');
bindRun('enhanceSimulate', 'enhancePreview', 'enhanceStatus');

// Ações irreversíveis: pedem confirmação no próprio popup.
function bindConfirmRun(btnId, type, outId, question) {
  $(btnId).addEventListener('click', () => {
    if (!tab || !confirm(question())) return;
    chrome.tabs.sendMessage(tab.id, { type }, (r) => {
      if (chrome.runtime.lastError || !r) $(outId).textContent = 'Recarregue a página do jogo.';
      else if (!r.ok) $(outId).textContent = r.error;
    });
  });
}
const lvl = (id) => $(id).value.trim() || 'qualquer';
bindConfirmRun(
  'runRecycleNow',
  'runRecycleNow',
  'recycleStatus',
  () => `Reciclar agora todos os itens com nível abaixo de ${$('recycleMaxLevel').value} das raridades marcadas? Não dá para desfazer.`
);
bindConfirmRun(
  'runSellNow',
  'runSellNow',
  'sellStatus',
  () => `Vender agora os itens de nível ${lvl('sellLevel')} das raridades marcadas? Não dá para desfazer.`
);
bindConfirmRun(
  'runEnhanceNow',
  'runEnhanceNow',
  'enhanceStatus',
  () =>
    `Aprimorar o PRIMEIRO item de ${LIST_OPTIONS.enhancePieces.filter((_, i) => $(`enhancePieces-${i}`).checked).map((o) => o.name).join(', ') || 'nenhum tipo'} destruindo até 30 itens de nível ${lvl('enhanceLevel')} das raridades marcadas? Não dá para desfazer.`
);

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
