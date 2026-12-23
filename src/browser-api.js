// Safari exposes the promise-based `browser` namespace; fall back to `chrome`.
export const api = globalThis.browser || globalThis.chrome;

export function send(message) {
  return api.runtime.sendMessage(message);
}
