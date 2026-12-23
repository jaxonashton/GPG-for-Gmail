// Checks GitHub for a newer release. Only asks for the public "latest release"
// info; nothing about the user is sent. Pure helpers live here so they can be tested.
export const RELEASES_API = 'https://api.github.com/repos/jaxonashton/GPG-for-Gmail/releases/latest';
export const CHECK_INTERVAL_MS = 24 * 60 * 60 * 1000;

// "v2.1.0" -> [2, 1, 0]; returns null if it isn't a plain dotted version.
export function parseVersion(text) {
  const m = /^v?(\d+(?:\.\d+){0,2})$/.exec(String(text || '').trim());
  return m ? m[1].split('.').map(Number) : null;
}

export function isNewer(latest, current) {
  const a = parseVersion(latest);
  const b = parseVersion(current);
  if (!a || !b) return false;
  for (let i = 0; i < 3; i++) {
    const d = (a[i] || 0) - (b[i] || 0);
    if (d) return d > 0;
  }
  return false;
}

// Only ever link to this repo's releases page, whatever the API returns.
export function safeReleaseUrl(url) {
  const prefix = 'https://github.com/jaxonashton/GPG-for-Gmail/';
  return typeof url === 'string' && url.startsWith(prefix) ? url : prefix + 'releases/latest';
}

// store: { get(keys), set(obj) } (storage.local); fetchFn: fetch.
export async function checkForUpdate({ store, fetchFn, currentVersion, now = Date.now(), force = false }) {
  const saved = await store.get(['updateCheckedAt', 'updateInfo']);
  const fresh = saved.updateCheckedAt && now - saved.updateCheckedAt < CHECK_INTERVAL_MS;
  let info = saved.updateInfo || null;
  if (!force && fresh) return summarize(info, currentVersion);
  try {
    const res = await fetchFn(RELEASES_API, { headers: { Accept: 'application/vnd.github+json' } });
    if (res.ok) {
      const body = await res.json();
      info = { version: String(body.tag_name || ''), url: safeReleaseUrl(body.html_url) };
    }
  } catch {
    // Offline or rate-limited: keep what we had and try again tomorrow.
  }
  await store.set({ updateCheckedAt: now, updateInfo: info });
  return summarize(info, currentVersion);
}

function summarize(info, currentVersion) {
  if (info && isNewer(info.version, currentVersion)) {
    return { available: true, version: info.version.replace(/^v/, ''), url: info.url };
  }
  return { available: false };
}
