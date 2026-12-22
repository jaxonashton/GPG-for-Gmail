import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as openpgp from 'openpgp';
import { unlockKey, decryptArmored, describeKey } from '../src/pgp.js';
import { extractPGP } from '../src/pgp-blocks.js';

const PASS = 'correct horse battery staple';
const { privateKey, publicKey } = await openpgp.generateKey({
  type: 'ecc', curve: 'curve25519Legacy', userIDs: [{ name: 'Test User', email: 'test@example.com' }], passphrase: PASS,
});
const encrypt = async (text) => openpgp.encrypt({
  message: await openpgp.createMessage({ text }),
  encryptionKeys: await openpgp.readKey({ armoredKey: publicKey }),
});

test('decrypts a message with the right passphrase', async () => {
  const key = await unlockKey(privateKey, PASS);
  const armored = await encrypt('hello from 2026');
  assert.equal(await decryptArmored(armored, key), 'hello from 2026');
});

test('asks for a passphrase when none is given', async () => {
  await assert.rejects(unlockKey(privateKey, ''), { code: 'NEED_PASSPHRASE' });
});

test('rejects a wrong passphrase', async () => {
  await assert.rejects(unlockKey(privateKey, 'nope'), { code: 'BAD_PASSPHRASE' });
});

test('reports a message for someone else', async () => {
  const other = await openpgp.generateKey({ type: 'ecc', userIDs: [{ name: 'Other' }] });
  const armored = await openpgp.encrypt({
    message: await openpgp.createMessage({ text: 'secret' }),
    encryptionKeys: await openpgp.readKey({ armoredKey: other.publicKey }),
  });
  await assert.rejects(decryptArmored(armored, await unlockKey(privateKey, PASS)), { code: 'CANNOT_DECRYPT' });
});

test('describes the key', async () => {
  const info = describeKey(await openpgp.readPrivateKey({ armoredKey: privateKey }));
  assert.deepEqual(info.userIDs, ['Test User <test@example.com>']);
  assert.equal(info.protected, true);
  assert.match(info.fingerprint, /^[0-9A-F]{40}$/);
});

test('extracts and repairs blocks the way Gmail renders them', async () => {
  const key = await unlockKey(privateKey, PASS);
  const a = await encrypt('first');
  const b = await encrypt('second\nline two');
  // Gmail-style mangling: indentation, non-breaking spaces, extra blank lines, CRLF.
  const mangle = (s) => s.split('\n').map((l) => '  ' + l + '  ').join('\r\n\r\n');
  const page = `Hi there,\n\n${mangle(a)}\n\nand also\n${mangle(b)}\n-- \nsig`;
  const blocks = extractPGP(page);
  assert.equal(blocks.length, 2);
  assert.equal(await decryptArmored(blocks[0], key), 'first');
  assert.equal(await decryptArmored(blocks[1], key), 'second\nline two');
});

test('handles a missing blank line after the armor header', async () => {
  const key = await unlockKey(privateKey, PASS);
  const armored = (await encrypt('tight')).replace('-----BEGIN PGP MESSAGE-----\n\n', '-----BEGIN PGP MESSAGE-----\n');
  assert.equal(await decryptArmored(extractPGP(armored)[0], key), 'tight');
});

test('finds nothing in plain text', () => {
  assert.deepEqual(extractPGP('just a normal email'), []);
});

// ---- encrypting and signing ----
import { readPublicKeys, pickRecipientKeys, encryptText, signText, describePublicKey } from '../src/pgp.js';

const gen = (name, email) => openpgp.generateKey({
  type: 'ecc', curve: 'curve25519Legacy', userIDs: [{ name, email }], format: 'object',
});

test('readPublicKeys accepts public keys and rejects private ones', async () => {
  const alice = await gen('Alice', 'Alice@Example.com');
  const keys = await readPublicKeys(alice.publicKey.armor());
  assert.deepEqual(describePublicKey(keys[0]).emails, ['alice@example.com']);
  await assert.rejects(readPublicKeys(alice.privateKey.armor()), { code: 'PRIVATE_KEY' });
  await assert.rejects(readPublicKeys('not a key'), { code: 'BAD_KEY' });
});

test('pickRecipientKeys matches case-insensitively and reports missing', async () => {
  const alice = await gen('Alice', 'alice@example.com');
  const bob = await gen('Bob', 'bob@example.com');
  const { keys, missing } = pickRecipientKeys([alice.publicKey, bob.publicKey], ['ALICE@example.com', 'carol@example.com']);
  assert.equal(keys.length, 1);
  assert.deepEqual(missing, ['carol@example.com']);
});

test('encrypt to recipient and self, signed; both can decrypt and signature verifies', async () => {
  const alice = await gen('Alice', 'alice@example.com'); // recipient
  const me = await gen('Me', 'me@example.com');
  const armored = await encryptText('Meet at noon.', { encryptionKeys: [alice.publicKey, me.publicKey], signingKey: me.privateKey });
  assert.match(armored, /BEGIN PGP MESSAGE/);
  for (const reader of [alice, me]) {
    const message = await openpgp.readMessage({ armoredMessage: armored });
    const { data, signatures } = await openpgp.decrypt({
      message, decryptionKeys: reader.privateKey, verificationKeys: me.publicKey,
    });
    assert.equal(data, 'Meet at noon.');
    assert.equal(await signatures[0].verified, true);
  }
});

test('encrypting without a signature works', async () => {
  const alice = await gen('Alice', 'alice@example.com');
  const armored = await encryptText('hi', { encryptionKeys: [alice.publicKey] });
  const { data } = await openpgp.decrypt({
    message: await openpgp.readMessage({ armoredMessage: armored }), decryptionKeys: alice.privateKey,
  });
  assert.equal(data, 'hi');
});

test('signText makes a cleartext signature that verifies', async () => {
  const me = await gen('Me', 'me@example.com');
  const signed = await signText('Hello', me.privateKey);
  assert.match(signed, /BEGIN PGP SIGNED MESSAGE/);
  const { signatures } = await openpgp.verify({
    message: await openpgp.readCleartextMessage({ cleartextMessage: signed }), verificationKeys: me.publicKey,
  });
  assert.equal(await signatures[0].verified, true);
});

test('a message our compose box wrote (extra blank line after the header) still decrypts', async () => {
  const alice = await gen('Alice', 'alice@example.com');
  const armored = await encryptText('round trip', { encryptionKeys: [alice.publicKey] });
  const padded = armored.replace('\n\n', '\n\n\n'); // what innerText reports for Gmail's blank-line div
  const [block] = extractPGP(padded);
  const { data } = await openpgp.decrypt({
    message: await openpgp.readMessage({ armoredMessage: block }), decryptionKeys: alice.privateKey,
  });
  assert.equal(data, 'round trip');
});

// ---- files, signatures and PGP/MIME ----
import { decryptMessage, encryptBinary, signatureStatus } from '../src/pgp.js';
import { looksLikeMime, parseMime } from '../src/mime.js';
import { toBase64, fromBase64 } from '../src/bytes.js';

test('base64 helpers round-trip bytes, including large ones', () => {
  const bytes = Uint8Array.from({ length: 100000 }, (_, i) => i % 256);
  assert.deepEqual(fromBase64(toBase64(bytes)), bytes);
});

test('file encrypt/decrypt keeps bytes and filename, and reports the signature', async () => {
  const me = await gen('Me', 'me@example.com');
  const alice = await gen('Alice', 'alice@example.com');
  const bytes = Uint8Array.from({ length: 5000 }, (_, i) => (i * 7) % 256);
  const encrypted = await encryptBinary(bytes, 'photo.jpg', { encryptionKeys: [alice.publicKey], signingKey: me.privateKey });
  const res = await decryptMessage({ binary: encrypted }, alice.privateKey, [me.publicKey], 'binary');
  assert.deepEqual(res.data, bytes);
  assert.equal(res.filename, 'photo.jpg');
  assert.equal(res.signature.status, 'valid');
  assert.match(res.signature.signer, /me@example.com/);
});

test('signature status: none, unknown sender', async () => {
  const me = await gen('Me', 'me@example.com');
  const alice = await gen('Alice', 'alice@example.com');
  const unsigned = await encryptText('x', { encryptionKeys: [alice.publicKey] });
  assert.equal((await decryptMessage({ armored: unsigned }, alice.privateKey)).signature.status, 'none');
  const signed = await encryptText('x', { encryptionKeys: [alice.publicKey], signingKey: me.privateKey });
  assert.equal((await decryptMessage({ armored: signed }, alice.privateKey, [])).signature.status, 'unknown');
  assert.equal((await signatureStatus([])).status, 'none');
});

test('decrypts a PGP/MIME style payload and reads subject, body and attachment', async () => {
  const alice = await gen('Alice', 'alice@example.com');
  const pdf = Buffer.from('%PDF-1.4 fake pdf bytes');
  const mime = [
    'Content-Type: multipart/mixed; boundary="BOUND"',
    'Subject: Secret plans',
    'From: Bob <bob@example.com>',
    'To: Alice <alice@example.com>',
    'Date: Fri, 18 Dec 2026 10:00:00 +0000',
    'MIME-Version: 1.0',
    '',
    '--BOUND',
    'Content-Type: text/plain; charset=utf-8',
    '',
    'Meet at the usual place.',
    '--BOUND',
    'Content-Type: application/pdf; name="plan.pdf"',
    'Content-Disposition: attachment; filename="plan.pdf"',
    'Content-Transfer-Encoding: base64',
    '',
    pdf.toString('base64'),
    '--BOUND--',
    '',
  ].join('\r\n');
  const armored = await encryptText(mime, { encryptionKeys: [alice.publicKey] });
  const { data } = await decryptMessage({ armored }, alice.privateKey, [], 'binary');
  assert.ok(looksLikeMime(data, 'encrypted.asc'));
  const msg = await parseMime(data);
  assert.equal(msg.subject, 'Secret plans');
  assert.equal(msg.from, 'Bob <bob@example.com>');
  assert.match(msg.text, /usual place/);
  assert.equal(msg.attachments.length, 1);
  assert.equal(msg.attachments[0].filename, 'plan.pdf');
  assert.equal(Buffer.from(fromBase64(msg.attachments[0].data)).toString(), pdf.toString());
});

test('looksLikeMime tells MIME from plain files', () => {
  const enc = (s) => new TextEncoder().encode(s);
  assert.ok(looksLikeMime(enc('Content-Type: text/plain\r\n\r\nhi')));
  assert.ok(!looksLikeMime(Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 16])));
  assert.ok(!looksLikeMime(enc('just some notes'), 'notes.txt.pgp'));
});
