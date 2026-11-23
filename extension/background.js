// Toolbar icon opens the side panel; context menu opens the full app.
chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});

chrome.runtime.onInstalled.addListener(({ reason }) => {
  if (reason === 'install') chrome.tabs.create({ url: chrome.runtime.getURL('app.html#welcome') });
  chrome.contextMenus.create({ id: 'schema-bulk', title: 'Open Schema Studio (bulk audit)', contexts: ['action'] });
  chrome.contextMenus.create({ id: 'schema-validate', title: 'Validate schema on this page', contexts: ['page'] });
});

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId === 'schema-bulk') chrome.tabs.create({ url: chrome.runtime.getURL('app.html#bulk') });
  if (info.menuItemId === 'schema-validate' && tab?.windowId != null) chrome.sidePanel.open({ windowId: tab.windowId });
});
