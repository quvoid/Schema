// Full-page app: installs the local backend and extension helpers, then loads the React UI.
import { installBackend, loadVocab, activeTab } from './backend.js';
import { getSettings, saveSettings } from './settings.js';
import { showFatal } from './ui-errors.js';

installBackend();
globalThis.schemaExt = {
  tabUrl: async () => (await activeTab())?.url || '',
  getSettings,
  saveSettings,
  openApp: () => chrome.tabs.create({ url: chrome.runtime.getURL('app.html#bulk') }),
};
try { await loadVocab(); } catch (e) { showFatal(`Couldn't load the schema.org vocabulary: ${e.message}`); }
await import('./assets/app.js');
