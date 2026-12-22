// Service worker:
// - registra o content script no site do jogo escolhido no popup (siteOrigin);
// - mostra notificações do navegador pedidas pelo content script.

const SCRIPT_ID = 'game-forge-content';

async function registerContentScript() {
  const { siteOrigin } = await chrome.storage.local.get('siteOrigin');
  const existing = await chrome.scripting.getRegisteredContentScripts({ ids: [SCRIPT_ID] });
  if (existing.length) await chrome.scripting.unregisterContentScripts({ ids: [SCRIPT_ID] });
  if (!siteOrigin) return;

  const pattern = `${siteOrigin}/*`;
  if (!(await chrome.permissions.contains({ origins: [pattern] }))) return;

  await chrome.scripting.registerContentScripts([
    {
      id: SCRIPT_ID,
      matches: [pattern],
      js: ['content.js'],
      runAt: 'document_idle',
      persistAcrossSessions: true,
    },
  ]);
}

chrome.runtime.onInstalled.addListener(registerContentScript);
chrome.runtime.onStartup.addListener(registerContentScript);
chrome.permissions.onAdded.addListener(registerContentScript);
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && changes.siteOrigin) registerContentScript();
});

chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
  if (!msg) return;
  if (msg.type === 'notify') {
    chrome.notifications.create({
      type: 'basic',
      iconUrl: 'icon.png',
      title: msg.title || 'Game Forge Helper',
      message: msg.message || '',
      priority: 2,
    });
  } else if (msg.type === 'setSite') {
    // Chamado pelo popup depois que o usuário concedeu a permissão do site.
    (async () => {
      await chrome.storage.local.set({ siteOrigin: msg.origin });
      await registerContentScript();
      // Injeta já na aba aberta, sem precisar recarregar.
      await chrome.scripting.executeScript({ target: { tabId: msg.tabId }, files: ['content.js'] }).catch(() => {});
      reply({ ok: true });
    })();
    return true;
  }
});
