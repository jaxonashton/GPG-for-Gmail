// Runs on mail.google.com and www.icloud.com. Adds a floating "Decrypt" button.
// When clicked, it finds PGP messages on the page, asks the background to
// decrypt them, and shows the plaintext in place of the ciphertext.
//
// iCloud shows each email in its own frame, from www-mail.icloud-sandbox.com.
// The button and dialogs stay in the main page, as in Gmail. The frames only
// hand over their PGP messages when asked, and show the results.
//
// The original 2015 version depended on Gmail's internal class names, which
// have changed many times since. This one looks for the PGP markers in the
// page text instead, so it doesn't care how Gmail lays out its HTML.
import { api, send } from './browser-api.js';
import { fromBase64 } from './bytes.js';
import { watchService } from './services.js';
import { extractPGP, BEGIN_MARKER, END_MARKER } from './pgp-blocks.js';

const HOST_ID = 'gpgmail-ui-host';
const DONE_ATTR = 'data-gpgmail-decrypted';
const IS_GMAIL = location.hostname === 'mail.google.com'; // otherwise iCloud
const IS_TOP = window === window.top;

const host = document.createElement('div');
host.id = HOST_ID;
const shadow = host.attachShadow({ mode: 'closed' });
shadow.innerHTML = `
  <style>
    :host { all: initial; }
    .fab { position: fixed; right: 24px; bottom: 24px; z-index: 2147483646;
      font: 600 14px -apple-system, system-ui, sans-serif; color: #fff; background: #1a73e8;
      border: 0; border-radius: 20px; padding: 10px 18px; cursor: pointer;
      box-shadow: 0 2px 8px rgba(0,0,0,.3); }
    .fab:hover { background: #1765cc; }
    .fab.compose { bottom: 72px; }
    .fab[hidden] { display: none; }
    .fab[disabled] { opacity: .6; cursor: progress; }
    .backdrop { position: fixed; inset: 0; background: rgba(0,0,0,.4); z-index: 2147483647;
      display: flex; align-items: center; justify-content: center; }
    .dialog { background: #fff; color: #202124; border-radius: 8px; padding: 20px 24px; width: 380px;
      font: 14px -apple-system, system-ui, sans-serif; box-shadow: 0 8px 28px rgba(0,0,0,.35); }
    .dialog h2 { font-size: 16px; margin: 0 0 8px; }
    .dialog p { margin: 0 0 14px; line-height: 1.4; }
    .dialog input[type=password] { width: 100%; box-sizing: border-box; padding: 8px; font-size: 14px;
      border: 1px solid #bbb; border-radius: 4px; margin-bottom: 10px; }
    .dialog label { display: block; margin-bottom: 14px; }
    .dialog input[type=text], .dialog select { width: 100%; box-sizing: border-box; padding: 8px; font-size: 14px;
      border: 1px solid #bbb; border-radius: 4px; margin: 4px 0 0; background: #fff; color: #202124; }
    .dialog .error { color: #c5221f; }
    .dialog [hidden] { display: none; }
    .dialog.wide { width: 600px; max-width: 90vw; max-height: 80vh; overflow: auto; }
    .dialog .meta { white-space: pre-wrap; color: #5f6368; font-size: 12px; margin: 0 0 8px; }
    .dialog .from-note { color: #5f6368; font-size: 12px; margin: 0 0 12px; }
    .dialog pre.body { white-space: pre-wrap; word-wrap: break-word; background: #f6f8fa; padding: 10px;
      border-radius: 4px; max-height: 40vh; overflow: auto; font: 13px ui-monospace, Menlo, monospace; margin: 0 0 14px; }
    .dialog .att { display: flex; justify-content: space-between; align-items: center; margin: 0 0 6px; }
    .dialog .att button { font: 600 12px -apple-system, system-ui, sans-serif; padding: 4px 10px;
      border-radius: 4px; border: 1px solid #bbb; background: #fff; cursor: pointer; }
    .dialog label.inline { display: flex; gap: 6px; align-items: center; }
    .dialog .sig-ok { color: #1e8e3e; } .dialog .sig-bad { color: #c5221f; }
    .buttons { display: flex; justify-content: flex-end; gap: 8px; }
    .buttons button { font: 600 13px -apple-system, system-ui, sans-serif; padding: 7px 14px;
      border-radius: 4px; border: 1px solid #bbb; background: #fff; cursor: pointer; }
    .buttons button.primary { background: #1a73e8; border-color: #1a73e8; color: #fff; }
  </style>
  <button class="fab compose" type="button" hidden>🔒 Encrypt / Sign</button>
  <button class="fab decrypt" type="button" hidden>🔓 Decrypt</button>
`;
const fab = shadow.querySelector('.fab.decrypt');
const composeFab = shadow.querySelector('.fab.compose');
fab.addEventListener('click', () => {
  fab.disabled = true;
  decryptPage()
    .catch((err) => showMessage('Something went wrong', err.message))
    .finally(() => { fab.disabled = false; });
});
composeFab.addEventListener('click', () => protectCompose().catch((err) => showMessage('Something went wrong', err.message)));

function mount() {
  if (!document.getElementById(HOST_ID)) document.body.appendChild(host);
}
// Both sites rebuild large parts of the page; put the button back if it is removed.
let isOn = false; // people choose their email services in settings
if (IS_GMAIL) {
  watchService('gmail', (on) => { isOn = on; fab.hidden = !on; });
  mount();
  new MutationObserver(mount).observe(document.body, { childList: true });
} else if (IS_TOP) {
  // www.icloud.com is also Photos, Notes and the rest, and switches between
  // them without loading a new page.
  const update = () => {
    mount();
    fab.hidden = !isOn || !/^\/([a-z]{2}-[a-z]{2}\/)?mail(\/|$)/.test(location.pathname);
  };
  watchService('icloud', (on) => { isOn = on; update(); });
  setInterval(update, 1000);
}

// ---- Writing: encrypt and sign the message being composed ----
//
// Gmail's compose window is a contenteditable box. The button appears while one
// has focus (or had it last). Recipients are read from the address chips when
// they can be found, and the dialog always lets you edit the list, so a Gmail
// layout change never blocks you.
const BODY_SELECTOR = '[contenteditable="true"][role="textbox"]';
const EMAIL_RE = /[A-Za-z0-9._%+'-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
let lastBody = null;

document.addEventListener('focusin', (e) => {
  const body = e.target instanceof Element ? e.target.closest(BODY_SELECTOR) : null;
  if (body && !body.closest(`#${HOST_ID}`)) lastBody = body;
}, true);

if (globalThis.__PREVIEW__ && IS_GMAIL) {
  setInterval(() => {
    if (lastBody && !lastBody.isConnected) lastBody = null;
    composeFab.hidden = !(isOn && lastBody && lastBody.offsetParent !== null);
  }, 800);
} else {
  composeFab.remove();
}

function detectRecipients(body) {
  let el = body.parentElement;
  for (let depth = 0; el && depth < 20; depth++, el = el.parentElement) {
    const found = new Set();
    const nodes = el.querySelectorAll('[email], [data-hovercard-id], input[name="to"], input[name="cc"], input[name="bcc"]');
    for (const node of nodes) {
      for (const value of [node.getAttribute('email'), node.getAttribute('data-hovercard-id'), node.value]) {
        if (value) for (const m of value.matchAll(EMAIL_RE)) found.add(m[0].toLowerCase());
      }
    }
    if (found.size) return [...found];
  }
  return [];
}

// Replaces the whole message with `text`, the way typing would, so Gmail's
// editor notices the change.
function setBodyText(body, text) {
  body.focus();
  const selection = window.getSelection();
  const range = document.createRange();
  range.selectNodeContents(body);
  selection.removeAllRanges();
  selection.addRange(range);
  // One <div> per line, the way Gmail structures its own lines, so no stray
  // blank lines end up inside the armored text.
  const html = text.split('\n').map((line) => {
    const div = document.createElement('div');
    if (line) div.textContent = line;
    else div.appendChild(document.createElement('br'));
    return div.outerHTML;
  }).join('');
  if (!document.execCommand('insertHTML', false, html)) {
    const divs = html ? [...new DOMParser().parseFromString(html, 'text/html').body.children] : [];
    body.replaceChildren(...divs);
    body.dispatchEvent(new InputEvent('input', { bubbles: true }));
  }
}

const MAX_FILE_BYTES = 25 * 1024 * 1024; // Gmail's attachment limit
// Chromium caps messages to the background at 64 MB, and base64 adds a third.
const MAX_CHROMIUM_FILE_BYTES = 45 * 1024 * 1024;
const HIDDEN_SUBJECT = 'Encrypted message';

function findSubjectInput(body) {
  let el = body.parentElement;
  for (let depth = 0; el && depth < 20; depth++, el = el.parentElement) {
    const input = el.querySelector('input[name="subjectbox"]');
    if (input) return input;
  }
  return null;
}

function setSubject(input, value) {
  input.value = value;
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.dispatchEvent(new Event('change', { bubbles: true }));
}

async function showProtectError(error) {
  if (error.code === 'MISSING_KEYS' || error.code === 'NO_KEY') {
    const detail = error.code === 'NO_KEY'
      ? 'Add your private key in GPG for Gmail settings first.'
      : `${error.message}. Add their public keys in GPG for Gmail settings.`;
    if (await confirm('Cannot continue', detail, 'Open settings')) await send({ type: 'openOptions' });
  } else {
    await showMessage('Could not protect the message', error.message);
  }
}

async function protectCompose() {
  const body = lastBody && lastBody.isConnected ? lastBody : null;
  if (!body) {
    await showMessage('No message open', 'Click inside the message you are writing, then try again.');
    return;
  }
  const text = body.innerText.replace(/\u00a0/g, ' ').trim();
  const subjectInput = findSubjectInput(body);
  const subject = subjectInput ? subjectInput.value.trim() : '';
  const hasSubject = Boolean(subject) && subject !== HIDDEN_SUBJECT;
  const choice = await askComposeOptions(detectRecipients(body), hasSubject);
  if (!choice) return;
  if (choice.mode.startsWith('files')) {
    await encryptFiles(choice);
    return;
  }
  if (!text) {
    await showMessage('Nothing to protect', 'Write your message first, then click Encrypt / Sign.');
    return;
  }

  composeFab.disabled = true;
  try {
    // The real subject travels inside the encrypted text; Gmail's own subject
    // line is replaced so it isn't sent in the clear.
    const payload = choice.hideSubject ? `Subject: ${subject}\n\n${text}` : text;
    const state = {};
    const res = await requestWithPassphrase(state, (passphrase) => (choice.mode === 'sign'
      ? { type: 'sign', text: payload, passphrase }
      : { type: 'encrypt', text: payload, recipients: choice.recipients, sign: choice.mode === 'encrypt-sign', passphrase }));
    if (res === null) return;
    if (res.error) {
      await showProtectError(res.error);
      return;
    }
    setBodyText(body, res.armored);
    if (!body.innerText.includes('-----BEGIN PGP')) {
      await showMessage('Could not write to the message', 'Gmail did not accept the text. Try Gmail\u2019s plain text mode (\u22ee menu in the compose window) and click again.');
      return;
    }
    if (choice.hideSubject && subjectInput) setSubject(subjectInput, HIDDEN_SUBJECT);
  } finally {
    composeFab.disabled = false;
  }
}

// Encrypts each chosen file and saves "<name>.pgp" to Downloads, ready to attach.
async function encryptFiles({ mode, recipients, files }) {
  composeFab.disabled = true;
  try {
    const state = {};
    const saved = [];
    const skipped = [];
    for (const file of files) {
      if (file.size > MAX_FILE_BYTES) { skipped.push(`${file.name} (over 25 MB)`); continue; }
      const data = await readBase64(file);
      const res = await requestWithPassphrase(state, (passphrase) => ({
        type: 'encryptFile', name: file.name, data, recipients, sign: mode === 'files-sign', passphrase,
      }));
      if (res === null) return;
      if (res.error) {
        await showProtectError(res.error);
        return;
      }
      saveBytes(res.name, res.data);
      saved.push(res.name);
    }
    const lines = [];
    if (saved.length) lines.push(`Saved to your Downloads folder: ${saved.join(', ')}. Attach these to your email instead of the originals.`);
    if (skipped.length) lines.push(`Skipped: ${skipped.join(', ')}.`);
    await showMessage(saved.length ? 'Files encrypted' : 'Nothing encrypted', lines.join(' '));
  } finally {
    composeFab.disabled = false;
  }
}

function askComposeOptions(detected, hasSubject) {
  return openDialog((dialog, close) => {
    addHeading(dialog, 'Encrypt / Sign', 'Replaces your message with the protected version. Anything already typed in Gmail has been saved as a draft by Gmail.');
    const modeLabel = document.createElement('label');
    modeLabel.textContent = 'Action';
    const mode = document.createElement('select');
    for (const [value, name] of [
      ['encrypt-sign', 'Encrypt and sign'], ['encrypt', 'Encrypt only'], ['sign', 'Sign only'],
      ['files-sign', 'Encrypt files and sign'], ['files', 'Encrypt files only'],
    ]) {
      const option = document.createElement('option');
      option.value = value;
      option.textContent = name;
      mode.appendChild(option);
    }
    modeLabel.appendChild(mode);

    const toLabel = document.createElement('label');
    toLabel.textContent = 'Recipients (email addresses, comma separated)';
    const to = document.createElement('input');
    to.type = 'text';
    to.value = detected.join(', ');
    to.placeholder = 'alice@example.com, bob@example.com';
    toLabel.appendChild(to);

    const subjectLabel = document.createElement('label');
    subjectLabel.className = 'inline';
    const subjectBox = document.createElement('input');
    subjectBox.type = 'checkbox';
    subjectBox.checked = true;
    subjectLabel.append(subjectBox, document.createTextNode(`Hide the subject (move it inside the encrypted text)`));

    const filesLabel = document.createElement('label');
    filesLabel.textContent = 'Files to encrypt (saved as .pgp files for you to attach)';
    const fileInput = document.createElement('input');
    fileInput.type = 'file';
    fileInput.multiple = true;
    filesLabel.appendChild(fileInput);

    const problem = document.createElement('p');
    problem.className = 'error';

    const update = () => {
      const isFiles = mode.value.startsWith('files');
      toLabel.hidden = mode.value === 'sign';
      subjectLabel.hidden = !(hasSubject && mode.value.startsWith('encrypt'));
      filesLabel.hidden = !isFiles;
    };
    mode.addEventListener('change', update);
    update();
    dialog.append(modeLabel, toLabel, subjectLabel, filesLabel, problem);

    const go = () => {
      const recipients = (to.value.match(EMAIL_RE) || []).map((e) => e.toLowerCase());
      if (mode.value !== 'sign' && recipients.length === 0) {
        problem.textContent = 'Add at least one recipient email address.';
        return;
      }
      if (mode.value.startsWith('files') && fileInput.files.length === 0) {
        problem.textContent = 'Choose at least one file.';
        return;
      }
      close({
        mode: mode.value,
        recipients,
        hideSubject: hasSubject && mode.value.startsWith('encrypt') && subjectBox.checked,
        files: [...fileInput.files],
      });
    };
    to.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
    addButtons(dialog, [['Cancel', false, () => close(null)], ['Apply', true, go]]);
  });
}

// The smallest elements that each contain a whole PGP message.
function findEncryptedElements() {
  // Quick exit: most pages and frames have no PGP text at all.
  if (!document.body.textContent.includes(BEGIN_MARKER)) return [];
  const all = document.body.querySelectorAll('div, pre, td, blockquote, span, p');
  const hits = [];
  for (const el of all) {
    if (el.closest(`#${HOST_ID}, [${DONE_ATTR}], [contenteditable="true"]`)) continue;
    const text = el.textContent;
    if (!text.includes(BEGIN_MARKER) || !text.includes(END_MARKER)) continue;
    // iCloud folds quoted text away. It has no line breaks to read until it's shown.
    if (!IS_GMAIL && el.getClientRects().length === 0) continue;
    hits.push(el);
  }
  // Drop any element that has a smaller hit inside it.
  return hits.filter((el) => !hits.some((other) => other !== el && el.contains(other)));
}

async function decryptPage() {
  const elements = findEncryptedElements();
  const attachments = globalThis.__MIME__ ? findMimeAttachments() : [];
  frameQueue.length = 0;
  const inFrames = !IS_GMAIL && (await send({ type: 'askFrames' })).found;
  const seeMore = IS_GMAIL ? '' : ' If part of the email is folded away, click See More first.';
  if (!globalThis.__MIME__ && elements.length === 0 && !inFrames) {
    await showMessage('Nothing to decrypt', `Open an email that contains a PGP message, then click Decrypt.${seeMore}`);
    return;
  }
  const state = { showsMime: globalThis.__MIME__ && !IS_GMAIL && showsMimeAttachment() };
  if (elements.length === 0 && attachments.length === 0 && !inFrames && !state.showsMime) {
    const choose = await confirm('Nothing to decrypt',
      `No PGP message found on this page.${seeMore} If the email came with an attachment called encrypted.asc${globalThis.__PREVIEW__ ? ' or a .pgp file' : ''}, download it and choose it here.`,
      'Choose file\u2026');
    if (choose) await decryptFileFlow(state);
    return;
  }
  for (const el of elements) {
    const results = await decryptBlocks(extractPGP(el.innerText), state);
    if (!results) return;
    render(el, results);
  }
  if (inFrames && !(await decryptFrames(state))) return;
  for (const attachment of attachments) {
    if (!(await decryptAttachment(attachment, state))) return;
  }
  // iCloud doesn't put an attachment's address on the page, so people download it.
  if (globalThis.__MIME__ && state.showsMime) {
    const choose = await confirm('One more step',
      'This email is sealed inside its encrypted.asc attachment. Click encrypted.asc in the email to download it, then choose the downloaded file here.',
      'Choose file\u2026');
    if (choose) await decryptFileFlow(state);
  }
}

// Returns null if the user cancelled or has no key yet.
async function decryptBlocks(blocks, state) {
  const results = [];
  for (const armored of blocks) {
    const res = await requestWithPassphrase(state, (passphrase) => ({ type: 'decrypt', armored, passphrase }));
    if (res === null) return null;
    if (res.error && res.error.code === 'NO_KEY') {
      if (await confirm('No key yet', 'Add your private key in GPG for Gmail settings first.', 'Open settings')) {
        await send({ type: 'openOptions' });
      }
      return null;
    }
    results.push(res);
  }
  return results;
}

// ---- Emails in frames (iCloud) ----
//
// The main page asks, every frame that has PGP messages answers through the
// background, and the main page sends each one its results. Extension messages
// carry all of it, so the web page can't see or fake any of it.
const frameQueue = []; // main page: answers not decrypted yet
let frameElements = []; // frame: the elements its last answer was about

async function decryptFrames(state) {
  // The first frame's answer can arrive just after we hear that there is one,
  // and a conversation can have several.
  await new Promise((resolve) => setTimeout(resolve, 200));
  for (let next = frameQueue.shift(); next; next = frameQueue.shift()) {
    if (next.mime) state.showsMime = true;
    if (next.messages.length === 0) continue;
    const results = [];
    for (const blocks of next.messages) {
      const res = await decryptBlocks(blocks, state);
      if (!res) return false;
      results.push(res);
    }
    await send({ type: 'frameResults', frameId: next.frameId, results });
  }
  return true;
}

if (!IS_GMAIL) {
  api.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (sender.id !== api.runtime.id) return;
    if (IS_TOP) {
      if (message.type === 'frameMessages') frameQueue.push(message);
    } else if (message.type === 'findMessages') {
      frameElements = findEncryptedElements();
      const mime = globalThis.__MIME__ && showsMimeAttachment();
      if (frameElements.length === 0 && !mime) return; // stay silent, so another frame's answer counts
      send({ type: 'frameMessages', messages: frameElements.map((el) => extractPGP(el.innerText)), mime });
      sendResponse(true);
    } else if (message.type === 'showResults') {
      frameElements.forEach((el, i) => { if (el.isConnected && message.results[i]) render(el, message.results[i]); });
      frameElements = [];
    }
  });
}

// ---- PGP/MIME and encrypted files ----

// Gmail stores each attachment's download link on its chip as
// "type:filename:url". PGP/MIME emails carry the whole message as encrypted.asc.
function findMimeAttachments() {
  const seen = new Set();
  const found = [];
  for (const el of document.querySelectorAll('[download_url]')) {
    const m = /^([^:]+):([^:]+):(https:\/\/mail\.google\.com\/.+)$/.exec(el.getAttribute('download_url') || '');
    if (m && /^encrypted\.asc$/i.test(m[2]) && !seen.has(m[3])) {
      seen.add(m[3]);
      found.push({ name: m[2], url: m[3] });
    }
  }
  return found.length ? found : findMimeLinks();
}

// That attribute is there for dragging files out of the browser, which only
// Chromium supports. Without it, use the link that opens the attachment.
function findMimeLinks() {
  const found = new Map();
  const idOf = (a) => new URL(a.href).searchParams.get('attid');
  for (const link of document.querySelectorAll('a[href*="view=att"]')) {
    const url = new URL(link.href);
    const id = idOf(link);
    if (url.origin !== 'https://mail.google.com' || !id) continue;
    // The name can be beside the link. Look around it, but not as far as the next attachment.
    for (let el = link; el && el !== document.body; el = el.parentElement) {
      if ([...el.querySelectorAll('a[href*="view=att"]')].some((other) => idOf(other) !== id)) break;
      if (!/encrypted\.asc/i.test(el.textContent)) continue; // the page's words can run together
      url.searchParams.set('disp', 'attd'); // the file itself, not a preview
      found.set(`${url.searchParams.get('permmsgid') || url.searchParams.get('th')} ${id}`, { name: 'encrypted.asc', url: url.href });
      break;
    }
  }
  return [...found.values()];
}

// iCloud only shows an attachment's name, as text.
function showsMimeAttachment() {
  if (!/encrypted\.asc/i.test(document.body.textContent)) return false;
  return [...document.body.querySelectorAll('*')].some((el) => /^\s*encrypted\.asc\s*$/i.test(el.textContent)
    && !el.closest(`#${HOST_ID}, script, style`) && el.getClientRects().length > 0);
}

async function decryptAttachment(attachment, state) {
  let data;
  try {
    const res = await fetch(attachment.url, { credentials: 'include' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    data = await readBase64(await res.blob()); // Firefox won't let us read res.arrayBuffer()
  } catch (err) {
    const choose = await confirm('Could not fetch the attachment',
      `GPG for Gmail could not download ${attachment.name} from Gmail by itself (${err.message}). Download it yourself and choose the file instead.`,
      'Choose file\u2026');
    if (choose) await decryptFileFlow(state);
    return true;
  }
  return decryptData(data, attachment.name, state);
}

async function decryptFileFlow(state) {
  const file = await askForFile();
  if (!file) return;
  if (globalThis.__STORE__ && file.size > MAX_CHROMIUM_FILE_BYTES) {
    await showMessage('File too large', 'This browser can only decrypt files up to 45 MB.');
    return;
  }
  await decryptData(await readBase64(file), file.name, state);
}

// Returns false only if the user cancelled the passphrase prompt.
async function decryptData(data, name, state) {
  const res = await requestWithPassphrase(state, (passphrase) => ({ type: 'decryptAny', data, name, passphrase }));
  if (res === null) return false;
  if (res.error) {
    if (res.error.code === 'NO_KEY') {
      if (await confirm('No key yet', 'Add your private key in GPG for Gmail settings first.', 'Open settings')) {
        await send({ type: 'openOptions' });
      }
    } else {
      await showMessage('Could not decrypt', res.error.message);
    }
    return true;
  }
  if (res.kind === 'mime') {
    await showDecryptedMessage(res);
  } else {
    saveBytes(res.name, res.data);
    await showMessage('File decrypted', `Saved ${res.name} to your Downloads folder.${signatureNote(res.signature)}`);
  }
  return true;
}

// Sends a request, asking for the passphrase (and again if it was wrong) as needed.
// `state.passphrase` is remembered between calls. Returns null if cancelled.
async function requestWithPassphrase(state, build) {
  let res = await send(build(state.passphrase));
  while (res.error && (res.error.code === 'NEED_PASSPHRASE' || res.error.code === 'BAD_PASSPHRASE')) {
    state.passphrase = await askPassphrase(res.error.code === 'BAD_PASSPHRASE');
    if (state.passphrase === null) { state.passphrase = undefined; return null; }
    res = await send(build(state.passphrase));
  }
  return res;
}

function readBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1] || '');
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

// Saves bytes to the Downloads folder. The file must never open as a page: its
// address belongs to the email site, so a web page sent as an attachment could
// act as that site. Hence no real file type, and a link that is never added to
// the document, where the site could catch the click and open it (Gmail opened
// attachments in a tab until this was changed).
function saveBytes(name, base64) {
  const url = URL.createObjectURL(new Blob([fromBase64(base64)], { type: 'application/octet-stream' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

function signatureNote(sig) {
  if (!sig) return '';
  if (sig.status === 'valid') return ` Signed by ${sig.signer || 'a key you have saved'}.`;
  if (sig.status === 'unknown') return ' Signed, but the sender\u2019s public key is not in your settings, so it could not be checked.';
  if (sig.status === 'invalid') return ' WARNING: the signature is invalid.';
  return '';
}

function htmlToText(html) {
  const doc = new DOMParser().parseFromString(html, 'text/html'); // inert: nothing runs or loads
  doc.querySelectorAll('script, style').forEach((n) => n.remove());
  return doc.body.textContent.replace(/\n{3,}/g, '\n\n').trim();
}

function showDecryptedMessage({ message, signature }) {
  return openDialog((dialog, close) => {
    dialog.classList.add('wide');
    const h = document.createElement('h2');
    h.textContent = message.subject || '(no subject)';
    dialog.appendChild(h);
    const meta = document.createElement('p');
    meta.className = 'meta';
    meta.textContent = [
      message.from && `From: ${message.from}`,
      message.to.length && `To: ${message.to.join(', ')}`,
      message.cc.length && `Cc: ${message.cc.join(', ')}`,
      message.date && `Date: ${message.date}`,
    ].filter(Boolean).join('\n');
    dialog.appendChild(meta);
    if (message.from) {
      const p = document.createElement('p');
      p.className = 'from-note';
      p.textContent = 'Whoever wrote this email also wrote the From line above, so it doesn\u2019t prove who sent it.';
      dialog.appendChild(p);
    }
    const note = signatureNote(signature).trim();
    if (note) {
      const p = document.createElement('p');
      p.className = signature.status === 'valid' ? 'sig-ok' : 'sig-bad';
      p.textContent = note;
      dialog.appendChild(p);
    }
    const body = document.createElement('pre');
    body.className = 'body';
    // Always plain text: a message can't run scripts or load images here.
    body.textContent = message.text || (message.html ? htmlToText(message.html) : '') || '(empty message)';
    dialog.appendChild(body);
    for (const att of message.attachments) {
      const row = document.createElement('div');
      row.className = 'att';
      const label = document.createElement('span');
      label.textContent = `${att.filename} (${Math.ceil(fromBase64(att.data).length / 1024)} KB)`;
      const save = document.createElement('button');
      save.type = 'button';
      save.textContent = 'Save';
      save.addEventListener('click', () => saveBytes(att.filename, att.data));
      row.append(label, save);
      dialog.appendChild(row);
    }
    addButtons(dialog, [['Close', true, () => close(true)]]);
  });
}

function askForFile() {
  return openDialog((dialog, close) => {
    addHeading(dialog, 'Decrypt a file',
      globalThis.__PREVIEW__
        ? 'Choose an encrypted file (.pgp, .gpg or .asc), such as the encrypted.asc attachment of a PGP/MIME email.'
        : 'Choose the encrypted.asc file you downloaded from the email.');
    const input = document.createElement('input');
    input.type = 'file';
    input.style.marginBottom = '14px';
    dialog.appendChild(input);
    addButtons(dialog, [['Cancel', false, () => close(null)], ['Decrypt', true, () => { if (input.files[0]) close(input.files[0]); }]]);
  });
}

// Swaps each PGP block for its result, leaving the rest of the email (greeting,
// signature, quoted text) where it was.
function render(el, results) {
  const ranges = findBlockRanges(el);
  if (ranges.length !== results.length) {
    // Couldn't line the blocks up with the page text; show all results instead.
    el.replaceChildren(...results.map(resultBox));
    return;
  }
  for (let i = ranges.length - 1; i >= 0; i--) {
    ranges[i].deleteContents();
    ranges[i].insertNode(resultBox(results[i]));
  }
}

// DOM ranges covering "-----BEGIN PGP MESSAGE-----" through
// "-----END PGP MESSAGE-----", even when Gmail splits a block across many
// text nodes and elements.
function findBlockRanges(el) {
  const nodes = [];
  let text = '';
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    nodes.push({ node: n, start: text.length });
    text += n.data;
  }
  const locate = (offset) => {
    let i = nodes.length - 1;
    while (i > 0 && nodes[i].start > offset) i--;
    return [nodes[i].node, offset - nodes[i].start];
  };
  const ranges = [];
  let from = 0;
  for (;;) {
    const begin = text.indexOf(BEGIN_MARKER, from);
    if (begin === -1) break;
    const end = text.indexOf(END_MARKER, begin);
    if (end === -1) break;
    from = end + END_MARKER.length;
    const range = document.createRange();
    range.setStart(...locate(begin));
    // locate() on the last character, then step past it, so the end stays in
    // the same text node as the marker.
    const [endNode, endOffset] = locate(from - 1);
    range.setEnd(endNode, endOffset + 1);
    ranges.push(range);
  }
  return ranges;
}

// Plaintext is shown as text, never as HTML, so a message can't inject
// scripts or markup into Gmail.
function resultBox(res) {
  const box = document.createElement('div');
  box.setAttribute(DONE_ATTR, '');
  box.style.cssText = 'border-left:3px solid ' + (res.error ? '#c5221f' : '#1e8e3e') + ';padding:4px 0 4px 12px;margin:4px 0;';
  const label = document.createElement('div');
  label.style.cssText = 'font:600 12px system-ui,sans-serif;margin-bottom:6px;color:' + (res.error ? '#c5221f' : '#1e8e3e');
  label.textContent = res.error ? `Could not decrypt: ${res.error.message}` : `Decrypted with GPG for Gmail${res.signature ? `.${signatureNote(res.signature)}` : ''}`;
  box.appendChild(label);
  if (!res.error) {
    const pre = document.createElement('pre');
    pre.style.cssText = 'white-space:pre-wrap;word-wrap:break-word;font:inherit;margin:0;';
    pre.textContent = res.plaintext;
    box.appendChild(pre);
  }
  return box;
}

function openDialog(buildBody) {
  return new Promise((resolve) => {
    const backdrop = document.createElement('div');
    backdrop.className = 'backdrop';
    const dialog = document.createElement('div');
    dialog.className = 'dialog';
    backdrop.appendChild(dialog);
    const close = (value) => { backdrop.remove(); resolve(value); };
    buildBody(dialog, close);
    backdrop.addEventListener('click', (e) => { if (e.target === backdrop) close(null); });
    backdrop.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(null); });
    shadow.appendChild(backdrop);
    (dialog.querySelector('input') || dialog.querySelector('button.primary')).focus();
  });
}

function addHeading(dialog, title, body) {
  const h = document.createElement('h2');
  h.textContent = title;
  const p = document.createElement('p');
  p.textContent = body;
  dialog.append(h, p);
}

function addButtons(dialog, buttons) {
  const row = document.createElement('div');
  row.className = 'buttons';
  for (const [text, primary, onClick] of buttons) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = text;
    if (primary) b.className = 'primary';
    b.addEventListener('click', onClick);
    row.appendChild(b);
  }
  dialog.appendChild(row);
}

function showMessage(title, body) {
  return openDialog((dialog, close) => {
    addHeading(dialog, title, body);
    addButtons(dialog, [['OK', true, () => close(true)]]);
  });
}

function confirm(title, body, okText) {
  return openDialog((dialog, close) => {
    addHeading(dialog, title, body);
    addButtons(dialog, [['Cancel', false, () => close(false)], [okText, true, () => close(true)]]);
  }).then(Boolean);
}

function askPassphrase(wasWrong) {
  return openDialog((dialog, close) => {
    addHeading(dialog, wasWrong ? 'Wrong passphrase' : 'Passphrase needed',
      wasWrong ? 'That passphrase did not unlock your key. Try again.' : 'Enter the passphrase for your private key.');
    const input = document.createElement('input');
    input.type = 'password';
    input.autocomplete = 'off';
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') close(input.value); });
    dialog.appendChild(input);
    addButtons(dialog, [['Cancel', false, () => close(null)], ['Unlock', true, () => close(input.value)]]);
  });
}
