// Safari exposes the promise-based `browser` namespace; fall back to `chrome`.
export const api = globalThis.browser || globalThis.chrome;

// Set by scripts/build.mjs. True only in the Chrome/Edge/Brave build.
export const isChromium = typeof __CHROMIUM__ !== 'undefined' && __CHROMIUM__;

// Unfinished features (encrypting, signing, files, PGP/MIME, public keys and
// signature checks) are off unless built with GPGMAIL_PREVIEW=1.
export const isPreview = typeof __PREVIEW__ !== 'undefined' && __PREVIEW__;

export function send(message) {
  return api.runtime.sendMessage(message);
}
