// A build with only PGP/MIME reading on: it opens emails, and nothing else.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as openpgp from 'openpgp';

const { privateKey, publicKey } = await openpgp.generateKey({ type: 'ecc', curve: 'curve25519Legacy', userIDs: [{ email: 'me@example.com' }], format: 'armored' });
globalThis.__MIME__ = true;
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

const decryptAny = async (text, name) => {
  const armored = await openpgp.encrypt({
    message: await openpgp.createMessage({ text }),
    encryptionKeys: await openpgp.readKey({ armoredKey: publicKey }),
    signingKeys: await openpgp.readPrivateKey({ armoredKey: privateKey }),
  });
  return new Promise((resolve) => listener({ type: 'decryptAny', data: Buffer.from(armored).toString('base64'), name }, { id: 'test' }, resolve));
};
const EMAIL = 'Content-Type: text/plain\r\nSubject: Hidden\r\nFrom: bob@example.com\r\n\r\nBody\r\n';

test('reads an email, without a signature result', async () => {
  const res = await decryptAny(EMAIL, 'encrypted.asc');
  assert.equal(res.kind, 'mime');
  assert.equal(res.message.subject, 'Hidden');
  assert.equal('signature' in res, false);
});

test('reads a copy the browser renamed', async () => {
  assert.equal((await decryptAny(EMAIL, 'encrypted (1).asc')).message.subject, 'Hidden');
});

test('turns away files that are not emails', async () => {
  assert.equal((await decryptAny('just some notes', 'notes.txt.pgp')).error.code, 'NOT_MIME');
});

test('the other unfinished features stay off', () => {
  for (const type of ['encrypt', 'encryptFile', 'sign', 'listPublicKeys', 'addPublicKeys', 'removePublicKey']) {
    assert.equal(listener({ type }, { id: 'test' }, () => {}), false, type);
  }
});
