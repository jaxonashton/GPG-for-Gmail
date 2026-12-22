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
