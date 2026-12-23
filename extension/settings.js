// Persisted user settings (chrome.storage.sync).
export const DEFAULTS = { concurrency: 4, delayMs: 250, respectRobots: true, renderJs: true, maxUrls: 250 };
export async function getSettings() {
  try { return { ...DEFAULTS, ...(await chrome.storage.sync.get(DEFAULTS)) }; } catch { return { ...DEFAULTS }; }
}
export async function saveSettings(s) { await chrome.storage.sync.set(s); }
