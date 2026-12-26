// Normal builds only decrypt. Unfinished features must not answer.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as openpgp from 'openpgp';

const { privateKey, publicKey } = await openpgp.generateKey({ type: 'ecc', curve: 'curve25519Legacy', userIDs: [{ email: 'me@example.com' }], format: 'armored' });
let listener;
globalThis.browser = {
  runtime: {
    id: 'test',
    onMessage: { addListener: (fn) => { listener = fn; } },
    onInstalled: { addListener: () => {} },
  },
  storage: { local: { get: async () => ({ privateKey }) } },
};
await import('../src/background.js');

test('unfinished features are off', () => {
  for (const type of ['encrypt', 'encryptFile', 'decryptAny', 'sign', 'listPublicKeys', 'addPublicKeys', 'removePublicKey']) {
    assert.equal(listener({ type }, { id: 'test' }, () => {}), false, type);
  }
});

test('decrypting still works, with no signature result', async () => {
  const armored = await openpgp.encrypt({
    message: await openpgp.createMessage({ text: 'hello' }),
    encryptionKeys: await openpgp.readKey({ armoredKey: publicKey }),
  });
  const res = await new Promise((resolve) => listener({ type: 'decrypt', armored }, { id: 'test' }, resolve));
  assert.deepEqual(res, { plaintext: 'hello' });
});

test('only the main page can reach the email frames, and only in its own tab', async () => {
  const sent = [];
  globalThis.browser.tabs = { sendMessage: async (...args) => { sent.push(args); return true; } };
  const from = (message, frameId) => new Promise((resolve) => listener(message, { id: 'test', frameId, tab: { id: 7 } }, resolve));
  assert.equal((await from({ type: 'askFrames' }, 3)).error.code, 'NOT_ALLOWED');
  assert.equal((await from({ type: 'frameResults', frameId: 4, results: [] }, 3)).error.code, 'NOT_ALLOWED');
  assert.deepEqual(sent, []);
  assert.deepEqual(await from({ type: 'askFrames' }, 0), { found: true });
  await from({ type: 'frameMessages', messages: [['x']], frameId: 99 }, 3);
  await from({ type: 'frameResults', frameId: 3, results: [] }, 0);
  assert.deepEqual(sent, [
    [7, { type: 'findMessages' }],
    [7, { type: 'frameMessages', frameId: 3, messages: [['x']] }, { frameId: 0 }],
    [7, { type: 'showResults', results: [] }, { frameId: 3 }],
  ]);
});
