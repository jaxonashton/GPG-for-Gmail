// Runs in the extension's background, away from the Gmail page. The private
// key never leaves here: the page sends ciphertext in and gets plaintext back.
import * as openpgp from 'openpgp';
import { api } from './browser-api.js';
import {
  decryptArmored, describeKey, unlockKey,
  readPublicKeys, describePublicKey, keyEmails, pickRecipientKeys, encryptText, signText,
  decryptMessage, encryptBinary,
} from './pgp.js';
import { extractPGP } from './pgp-blocks.js';
import { toBase64, fromBase64 } from './bytes.js';
import { looksLikeMime, parseMime } from './mime.js';
import { checkForUpdate } from './update.js';
import { sessionKey } from './session-key.js';
import { listServices, registerScripts, setService } from './services.js';

let unlockedKey = null; // kept in memory only, dropped when the browser unloads the worker
const session = sessionKey(globalThis.__STORE__ ? api.storage.session : undefined);

async function getSettings() {
  return api.storage.local.get(['privateKey', 'passphrase']);
}

async function getDecryptionKey(passphrase) {
  if (unlockedKey) return unlockedKey;
  const settings = await getSettings();
  if (!settings.privateKey) throw codedError('NO_KEY', 'No private key has been added yet.');
  const kept = await session.load();
  const key = kept
    ? await openpgp.readPrivateKey({ armoredKey: kept })
    : await unlockKey(settings.privateKey, passphrase || settings.passphrase);
  // Only a typed passphrase is worth keeping: otherwise the key unlocks by itself.
  if (!kept && passphrase && !settings.passphrase) await session.save(key.armor());
  // Store builds read the key back each time, so the idle limit always applies.
  if (!globalThis.__STORE__) unlockedKey = key;
  return key;
}

async function forgetUnlockedKey() {
  unlockedKey = null;
  await session.clear();
}

// Public keys used to check signatures: everyone you saved, plus your own.
async function getVerificationKeys() {
  const keys = await loadPublicKeys();
  const own = await getOwnPublicKey();
  if (own) keys.push(own);
  return keys;
}

async function handleDecrypt({ armored, passphrase }) {
  const key = await getDecryptionKey(passphrase);
  if (!globalThis.__PREVIEW__) return { plaintext: await decryptArmored(armored, key) };
  const { data, signature } = await decryptMessage({ armored }, key, await getVerificationKeys());
  return { plaintext: data, signature };
}

// Decrypts a file, or the encrypted.asc attachment of a PGP/MIME email. A
// PGP/MIME payload is parsed into subject, body and attachments; anything else
// comes back as the decrypted file.
async function handleDecryptAny({ data, name = '', passphrase }) {
  const key = await getDecryptionKey(passphrase);
  const bytes = fromBase64(data);
  const head = new TextDecoder().decode(bytes.subarray(0, 4096));
  let input = { binary: bytes };
  if (head.includes('-----BEGIN PGP MESSAGE-----')) {
    const [block] = extractPGP(new TextDecoder().decode(bytes));
    if (!block) throw codedError('BAD_MESSAGE', 'Could not find a complete PGP message in that file.');
    input = { armored: block };
  }
  const res = await decryptMessage(input, key, globalThis.__PREVIEW__ ? await getVerificationKeys() : [], 'binary');
  if (looksLikeMime(res.data, name)) {
    const message = await parseMime(res.data);
    return globalThis.__PREVIEW__ ? { kind: 'mime', message, signature: res.signature } : { kind: 'mime', message };
  }
  // Decrypting other files is a separate feature.
  if (!globalThis.__PREVIEW__) throw codedError('NOT_MIME', 'That file is not an encrypted email. Choose the encrypted.asc file that came with the email.');
  const fallback = name.replace(/\.(pgp|gpg|asc)$/i, '') || 'decrypted-file';
  return { kind: 'file', name: res.filename || fallback, data: toBase64(res.data), signature: res.signature };
}

async function handleSaveKey({ privateKey, passphrase, rememberPassphrase }) {
  const key = await openpgp.readPrivateKey({ armoredKey: privateKey });
  if (passphrase) await unlockKey(privateKey, passphrase); // throws if it's wrong
  await forgetUnlockedKey();
  await api.storage.local.set({ privateKey: key.armor() });
  if (rememberPassphrase && passphrase) await api.storage.local.set({ passphrase });
  else await api.storage.local.remove('passphrase');
  return { key: describeKey(key), passphraseSaved: Boolean(rememberPassphrase && passphrase) };
}

async function handleGetKeyInfo() {
  const settings = await getSettings();
  if (!settings.privateKey) return { key: null };
  const key = await openpgp.readPrivateKey({ armoredKey: settings.privateKey });
  return { key: describeKey(key), passphraseSaved: Boolean(settings.passphrase) };
}

async function handleRemoveKey() {
  await forgetUnlockedKey();
  await api.storage.local.remove(['privateKey', 'passphrase']);
  return { key: null };
}

async function loadPublicKeys() {
  const { publicKeys = [] } = await api.storage.local.get('publicKeys');
  const keys = [];
  for (const armoredKeys of publicKeys) keys.push(...await openpgp.readKeys({ armoredKeys }));
  return keys;
}

async function handleListPublicKeys() {
  return { keys: (await loadPublicKeys()).map(describePublicKey) };
}

async function handleAddPublicKeys({ armored }) {
  const incoming = await readPublicKeys(armored);
  const existing = await loadPublicKeys();
  const have = new Set(existing.map((k) => k.getFingerprint()));
  const stored = existing.map((k) => k.armor());
  let added = 0;
  for (const key of incoming) {
    if (have.has(key.getFingerprint())) continue;
    have.add(key.getFingerprint());
    stored.push(key.armor());
    added++;
  }
  await api.storage.local.set({ publicKeys: stored });
  return { ...(await handleListPublicKeys()), added };
}

async function handleRemovePublicKey({ fingerprint }) {
  const kept = (await loadPublicKeys()).filter((k) => k.getFingerprint().toUpperCase() !== fingerprint);
  await api.storage.local.set({ publicKeys: kept.map((k) => k.armor()) });
  return handleListPublicKeys();
}

// Your own public key is derived from the saved private key; it is always an
// encryption recipient so you can read your own sent copy.
async function getOwnPublicKey() {
  const { privateKey } = await getSettings();
  if (!privateKey) return null;
  return (await openpgp.readPrivateKey({ armoredKey: privateKey })).toPublic();
}

// Finds the keys for a list of addresses, plus your own key.
async function resolveEncryptionKeys(recipients) {
  const emails = [...new Set((recipients || []).map((e) => String(e).trim().toLowerCase()).filter(Boolean))];
  if (emails.length === 0) throw codedError('NO_RECIPIENTS', 'Add at least one recipient.');
  const own = await getOwnPublicKey();
  const ownEmails = own ? keyEmails(own) : [];
  const { keys, missing } = pickRecipientKeys(await loadPublicKeys(), emails.filter((e) => !ownEmails.includes(e)));
  if (missing.length) {
    const err = codedError('MISSING_KEYS', `No public key saved for: ${missing.join(', ')}`);
    err.missing = missing;
    throw err;
  }
  if (own) keys.push(own);
  if (keys.length === 0) throw codedError('NO_RECIPIENTS', 'Add at least one recipient.');
  return keys;
}

async function handleEncrypt({ text, recipients, sign, passphrase }) {
  const encryptionKeys = await resolveEncryptionKeys(recipients);
  const signingKey = sign ? await getDecryptionKey(passphrase) : null;
  return { armored: await encryptText(text, { encryptionKeys, signingKey }) };
}

async function handleEncryptFile({ name, data, recipients, sign, passphrase }) {
  const encryptionKeys = await resolveEncryptionKeys(recipients);
  const signingKey = sign ? await getDecryptionKey(passphrase) : null;
  const encrypted = await encryptBinary(fromBase64(data), name, { encryptionKeys, signingKey });
  return { name: `${name}.pgp`, data: toBase64(encrypted) };
}

async function handleSign({ text, passphrase }) {
  return { armored: await signText(text, await getDecryptionKey(passphrase)) };
}

// iCloud Mail shows emails in frames, while the button is in the main page
// (frame 0). These pass messages between the two, within the same tab.
const fromMainPage = (sender) => {
  if (!sender.tab || sender.frameId !== 0) throw codedError('NOT_ALLOWED', 'Only the main page can do that.');
};

async function handleAskFrames(message, sender) {
  fromMainPage(sender);
  // Resolves with the first frame that answers. With none, browsers differ.
  const found = await api.tabs.sendMessage(sender.tab.id, { type: 'findMessages' }).catch(() => false);
  return { found: found === true };
}

async function handleFrameMessages({ messages, mime }, sender) {
  if (!sender.tab || !sender.frameId) return {};
  await api.tabs.sendMessage(sender.tab.id, { type: 'frameMessages', frameId: sender.frameId, messages, ...(mime && { mime: true }) }, { frameId: 0 }).catch(() => {});
  return {};
}

async function handleFrameResults({ frameId, results }, sender) {
  fromMainPage(sender);
  // The email may have been closed in the meantime.
  await api.tabs.sendMessage(sender.tab.id, { type: 'showResults', results }, { frameId }).catch(() => {});
  return {};
}

const handlers = {
  decrypt: handleDecrypt,
  askFrames: handleAskFrames,
  frameMessages: handleFrameMessages,
  frameResults: handleFrameResults,
  ...(globalThis.__MIME__ && { decryptAny: handleDecryptAny }),
  ...(globalThis.__PREVIEW__ && {
    encrypt: handleEncrypt,
    encryptFile: handleEncryptFile,
    sign: handleSign,
    listPublicKeys: handleListPublicKeys,
    addPublicKeys: handleAddPublicKeys,
    removePublicKey: handleRemovePublicKey,
  }),
  saveKey: handleSaveKey,
  getKeyInfo: handleGetKeyInfo,
  removeKey: handleRemoveKey,
  forgetPassphrase: async () => { await forgetUnlockedKey(); return {}; },
  // Store builds (Chromium and Firefox) are updated by the store, so they never contact GitHub.
  ...(!globalThis.__STORE__ && {
    checkUpdate: () => checkForUpdate({
      store: api.storage.local,
      fetchFn: (...args) => fetch(...args),
      currentVersion: api.runtime.getManifest().version,
    }),
  }),
  getServices: async () => ({ services: await listServices() }),
  setService: async ({ id, on }) => { await setService(id, on); return {}; },
  openOptions: async () => { await api.runtime.openOptionsPage(); return {}; },
};

api.runtime.onMessage.addListener((message, sender, sendResponse) => {
  // Only accept messages from this extension's own pages and content scripts.
  if (sender.id && sender.id !== api.runtime.id) return false;
  const handler = handlers[message && message.type];
  if (!handler) return false;
  handler(message, sender)
    .then(sendResponse)
    .catch((err) => sendResponse({ error: { code: err.code || 'FAILED', message: err.message, missing: err.missing } }));
  return true; // keep the channel open for the async reply
});

function codedError(code, message) {
  const err = new Error(message);
  err.code = code;
  return err;
}

// Open a welcome page the first time the extension is installed (not on updates).
api.runtime.onInstalled.addListener((details) => {
  registerScripts(); // an update clears them
  if (details.reason === 'install') {
    api.tabs.create({ url: api.runtime.getURL('welcome.html') });
  }
});

// Only the Chromium and Firefox builds have a toolbar button.
if (api.action) api.action.onClicked.addListener(() => api.runtime.openOptionsPage());
