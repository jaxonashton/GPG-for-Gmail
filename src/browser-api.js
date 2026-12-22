// Safari exposes the promise-based `browser` namespace; fall back to `chrome`.
export const api = globalThis.browser || globalThis.chrome;

// Set by scripts/build.mjs. True only in the Chrome/Edge/Brave build.
export const isChromium = typeof __CHROMIUM__ !== 'undefined' && __CHROMIUM__;

export function send(message) {
  return api.runtime.sendMessage(message);
}
