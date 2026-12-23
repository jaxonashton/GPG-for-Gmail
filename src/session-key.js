// Chromium and Firefox stop an idle background script after about 30 seconds, which would
// mean typing the passphrase again for nearly every email. There, the unlocked
// key is kept in storage.session: memory only, never written to disk, and out
// of reach of web pages and content scripts. It is dropped after an hour
// without use and when the browser quits.
export const MAX_IDLE_MS = 60 * 60 * 1000;

/** store: storage.session, or undefined to keep nothing (Safari). */
export function sessionKey(store, now = Date.now) {
  return {
    async load() {
      if (!store) return null;
      const { unlocked } = await store.get('unlocked');
      if (!unlocked) return null;
      if (now() - unlocked.usedAt > MAX_IDLE_MS) {
        await store.remove('unlocked');
        return null;
      }
      await store.set({ unlocked: { ...unlocked, usedAt: now() } });
      return unlocked.armoredKey;
    },
    async save(armoredKey) {
      if (store) await store.set({ unlocked: { armoredKey, usedAt: now() } });
    },
    async clear() {
      if (store) await store.remove('unlocked');
    },
  };
}
