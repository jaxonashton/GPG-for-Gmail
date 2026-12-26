// Runs build/chromium in a hidden Chrome with a throwaway profile, against a
// mock www.icloud.com and mail.google.com. The real pages may be laid out differently.
//   npm run chromium && npm run test:chrome
//   npm run chromium:mime && MIME=1 npm run test:chrome   (with PGP/MIME reading on)
import { spawn } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { CSP, EVIL, HOST_ID, PASS, corsFor, me, pageFor, redirectFor, sealed } from './pages.mjs';

const CHROME = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

const MIME = process.env.MIME === '1';
const BUILD = `build/chromium${MIME ? '-mime' : ''}`;

const profile = mkdtempSync(join(tmpdir(), 'gpgmail-'));
const chrome = spawn(CHROME, ['--headless=new', '--no-first-run', `--user-data-dir=${profile}`, '--remote-debugging-pipe', '--enable-unsafe-extension-debugging', '--use-mock-keychain', 'about:blank'], { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] });
let id = 0; let buffer = '';
const waiting = new Map(); const listeners = [];
chrome.stdio[4].on('data', (d) => {
  buffer += d;
  for (let i; (i = buffer.indexOf('\0')) >= 0;) {
    const m = JSON.parse(buffer.slice(0, i)); buffer = buffer.slice(i + 1);
    if (!m.id) { listeners.forEach((f) => f(m)); continue; }
    const [ok, fail, method] = waiting.get(m.id); waiting.delete(m.id);
    if (m.error) fail(new Error(`${method}: ${m.error.message}`)); else ok(m.result);
  }
});
const cdp = (method, params = {}, sessionId) => new Promise((ok, fail) => {
  waiting.set(++id, [ok, fail, method]);
  chrome.stdio[3].write(`${JSON.stringify({ id, method, params, sessionId })}\0`);
});
const until = async (name, f) => {
  for (let i = 0; i < 50; i++) { const v = await f().catch(() => null); if (v) return v; await new Promise((r) => setTimeout(r, 150)); }
  throw new Error(`timed out: ${name}`);
};
let failed = 0;
const check = (name, ok, detail = '') => { if (!ok) failed++; console.log(ok ? 'PASS' : 'FAIL', name, ok ? '' : detail); };
const timeout = setTimeout(() => { console.log('FAIL overall timeout'); chrome.kill(); process.exit(1); }, 50000);

async function open(url, setup) {
  const { targetId } = await cdp('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await cdp('Target.attachToTarget', { targetId, flatten: true });
  await cdp('Page.enable', {}, sessionId);
  if (setup) await setup(sessionId);
  await cdp('Page.navigate', { url }, sessionId);
  const evaluate = async (expression) => {
    const r = await cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, sessionId);
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description);
    return r.result.value;
  };
  return { sessionId, evaluate, frames: frames.get(sessionId) || [] };
}
// Frames from another site run in their own process, with their own session.
const frames = new Map();
const mock = async (sessionId) => {
  frames.set(sessionId, []);
  listeners.push((m) => {
    if (m.method !== 'Target.attachedToTarget' || m.sessionId !== sessionId) return;
    const child = m.params.sessionId;
    frames.get(sessionId).push(child);
    intercept(child).catch(() => {}).then(() => cdp('Runtime.runIfWaitingForDebugger', {}, child)).catch(() => {});
  });
  await cdp('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: true, flatten: true }, sessionId);
  await intercept(sessionId);
};
const intercept = async (sessionId) => {
  listeners.push((m) => {
    if (m.method !== 'Fetch.requestPaused' || m.sessionId !== sessionId) return;
    const { pathname, host } = new URL(m.params.request.url);
    const elsewhere = redirectFor(pathname);
    if (elsewhere) { cdp('Fetch.fulfillRequest', { requestId: m.params.requestId, responseCode: 302, responseHeaders: [{ name: 'location', value: elsewhere }] }, sessionId); return; }
    const cors = Object.entries(corsFor(host, m.params.request.headers.Origin)).map(([name, value]) => ({ name, value }));
    const body = pageFor(pathname);
    cdp('Fetch.fulfillRequest', { requestId: m.params.requestId, responseCode: 200, responseHeaders: [{ name: 'content-type', value: 'text/html; charset=utf-8' }, { name: 'content-security-policy', value: CSP }, ...cors], body: Buffer.from(body).toString('base64') }, sessionId);
  });
  await cdp('Fetch.enable', { patterns: [{ urlPattern: '*' }] }, sessionId);
};
// Every frame's closed shadow root, reached through the debugger.
async function roots(page) {
  const found = [];
  for (const sessionId of [page.sessionId, ...page.frames]) {
    const { root } = await cdp('DOM.getDocument', { depth: -1, pierce: true }, sessionId);
    (function walk(n) {
      if (n.attributes?.includes(HOST_ID)) found.push(...(n.shadowRoots || []).map((s) => ({ sessionId, nodeId: s.nodeId })));
      if (n.contentDocument) walk(n.contentDocument);
      (n.children || []).forEach(walk);
    }(root));
  }
  return found;
}
async function each(page, fn, ...args) {
  const out = [];
  for (const node of await roots(page)) {
    const { object } = await cdp('DOM.resolveNode', { nodeId: node.nodeId }, node.sessionId);
    const r = await cdp('Runtime.callFunctionOn', { objectId: object.objectId, functionDeclaration: fn.toString(), arguments: args.map((value) => ({ value })), returnByValue: true }, node.sessionId);
    out.push(r.result.value);
  }
  return out;
}
const buttons = async (page) => (await each(page, function () { return !this.querySelector('.fab').hidden; }));
const click = (page, text) => each(page, function (t) { [...this.querySelectorAll('button')].filter((b) => b.textContent.includes(t) && !b.hidden).pop()?.click(); }, text);
const dialog = async (page) => (await each(page, function () { return this.querySelector('.dialog')?.textContent || ''; })).join('');
const type = (page, text) => each(page, function (t) { const i = this.querySelector('input[type=password]'); if (i) i.value = t; }, text);

try {
  // Nothing can click Chrome's permission prompt here, so this copy already has
  // the access that people grant when they turn a service on.
  const copy = join(profile, 'extension-under-test');
  cpSync(BUILD, copy, { recursive: true });
  const manifest = JSON.parse(readFileSync(join(copy, 'manifest.json'), 'utf8'));
  manifest.host_permissions = manifest.optional_host_permissions;
  delete manifest.optional_host_permissions;
  writeFileSync(join(copy, 'manifest.json'), JSON.stringify(manifest));
  const { id: ext } = await cdp('Extensions.loadUnpacked', { path: copy });
  const options = await open(`chrome-extension://${ext}/options.html`);
  await until('settings', () => options.evaluate("document.getElementById('current').textContent.includes('No key saved')"));
  await options.evaluate(`document.getElementById('key').value=${JSON.stringify(me.privateKey)};document.querySelector('#form button').click()`);
  check('settings page saves a key', await until('save', () => options.evaluate("document.getElementById('current').textContent.includes('me@example.com')")));

  // Chrome turns an extension off after an update that adds to this list.
  const built = readFileSync(`${BUILD}/manifest.json`, 'utf8');
  const warnings = await options.evaluate(`chrome.management.getPermissionWarningsByManifest(${JSON.stringify(built)})`);
  check('installing or updating only asks for Gmail', warnings.length === 1 && warnings[0].includes('mail.google.com'), JSON.stringify(warnings));
  const ticked = () => options.evaluate("[...document.querySelectorAll('#services input')].map((b) => `${b.name}:${b.checked}`).join()");
  check('Gmail starts on and iCloud Mail off', (await until('services', ticked)) === 'gmail:true,icloud:false', await ticked());
  const tick = (name) => cdp('Runtime.evaluate', { expression: `document.querySelector('#services input[name=${name}]').click()`, userGesture: true }, options.sessionId);
  const status = (words) => until(words, () => options.evaluate(`document.getElementById('services-status').textContent.includes(${JSON.stringify(words)})`));
  const early = await open('https://www.icloud.com/mail/', mock);
  await until('early page', async () => (await early.evaluate('document.body.innerText')).includes('Inbox'));
  await new Promise((r) => setTimeout(r, 500));
  check('nothing runs on iCloud until it is turned on', (await roots(early)).length === 0);
  await tick('icloud');
  check('iCloud Mail can be turned on beside Gmail', await status('iCloud Mail is on') && (await ticked()) === 'gmail:true,icloud:true', await ticked());

  const mail = await open('https://www.icloud.com/mail/', mock);
  await until('button', async () => (await buttons(mail)).includes(true));
  const shown = await buttons(mail);
  check('one button, in the main page, with emails in nested frames', shown.length === 1 && shown[0], JSON.stringify(shown));
  await until('nested email', async () => (await mail.evaluate("document.querySelector('iframe').contentDocument.querySelector('iframe').contentDocument.body.innerText")).includes('Hi there'));
  await new Promise((r) => setTimeout(r, 500)); // let the frames' scripts start
  await click(mail, 'Decrypt');
  await until('passphrase', async () => (await dialog(mail)).includes('Passphrase needed'));
  await type(mail, 'nope'); await click(mail, 'Unlock');
  check('wrong passphrase is rejected', await until('wrong', async () => (await dialog(mail)).includes('Wrong passphrase')));
  await type(mail, PASS); await click(mail, 'Unlock');
  const inner = "document.querySelector('iframe').contentDocument.querySelector('iframe').contentDocument.body.innerText";
  const text = await until('plaintext', async () => { const t = await mail.evaluate(inner); return t.includes('Secret one') && t; });
  check('decrypts in place and keeps the rest', text.includes('Hi there') && text.includes('Regards') && text.includes('Decrypted with GPG for Gmail'), text);
  check('HTML in a message stays text', text.includes('<script>'), text);
  await click(mail, 'Decrypt');
  check('says so when nothing is left to decrypt', await until('nothing', async () => (await dialog(mail)).includes('Nothing to decrypt')));
  const stored = await options.evaluate("chrome.storage.local.get().then(Object.keys)");
  check('passphrase is not saved', !stored.includes('passphrase'), stored.join());

  const frameText = async (page, i = 0) => (await cdp('Runtime.evaluate', { expression: 'document.body.innerText', returnByValue: true }, page.frames[i])).result.value;
  const ready = async (page, count) => {
    await until('email frames', async () => page.frames.length === count && (await Promise.all(page.frames.map((f, i) => frameText(page, i)))).every((t) => t !== ''));
    await new Promise((r) => setTimeout(r, 500));
  };
  const place = "const b = this.querySelector('.fab.decrypt').getBoundingClientRect(); return [innerWidth - b.right, innerHeight - b.bottom].join();";
  const corner = async (page) => (await each(page, new Function(place))).join(';');

  const real = await open('https://www.icloud.com/mail/real', mock);
  await ready(real, 2);
  check('real layout: one button for a conversation of two emails', (await buttons(real)).length === 1);
  const icloudCorner = await corner(real);
  check('button is in the lower right corner', icloudCorner === '24,24', icloudCorner);
  // Lock the key again, so the passphrase box has to open.
  await options.evaluate("chrome.storage.session.clear()");
  await click(real, 'Decrypt');
  await until('real passphrase', async () => (await dialog(real)).includes('Passphrase needed'));
  await type(real, PASS); await click(real, 'Unlock');
  check('real layout: decrypts both, asking once', await until('real text', async () => (await frameText(real, 0)).includes('Secret one') && (await frameText(real, 1)).includes('Secret one')));
  check('no box left open', (await dialog(real)) === '');

  const folded = await open('https://www.icloud.com/mail/real-folded', mock);
  await until('folded frame', async () => folded.frames.length === 1);
  await new Promise((r) => setTimeout(r, 700));
  await click(folded, 'Decrypt');
  check('explains See More when the message is folded away', await until('see more', async () => (await dialog(folded)).includes('See More')));
  await click(folded, MIME ? 'Cancel' : 'OK');
  await cdp('Runtime.evaluate', { expression: "document.querySelector('.fold').classList.remove('fold')" }, folded.frames[0]);
  await click(folded, 'Decrypt');
  check('decrypts after unfolding', await until('unfolded text', async () => (await frameText(folded)).includes('Secret one')));

  const photos = await open('https://www.icloud.com/photos/', mock);
  await until('photos loaded', async () => (await buttons(photos)).length === 1);
  check('no button in other iCloud apps', !(await buttons(photos)).includes(true));
  await photos.evaluate("history.pushState({}, '', '/mail/')");
  check('button appears on switching to Mail', await until('switch', async () => (await buttons(photos)).includes(true)));

  const direct = await open('https://www.icloud.com/mail/direct', mock);
  await until('direct button', async () => (await buttons(direct)).includes(true));
  await click(direct, 'Decrypt');
  check('also works without frames, key still unlocked', await until('direct text', async () => (await direct.evaluate('document.body.innerText')).includes('Secret one')));
  const plain = await open('https://www.icloud.com/mail/plain', mock);
  check('button shows on an ordinary email, as in Gmail', await until('plain', async () => (await buttons(plain)).includes(true)));

  const gmail = await open('https://mail.google.com/direct', mock);
  await until('gmail button', async () => (await buttons(gmail)).includes(true));
  await click(gmail, 'Decrypt');
  check('Gmail decrypts with the same key', await until('gmail text', async () => (await gmail.evaluate('document.body.innerText')).includes('Secret one')));
  const gmailPlain = await open('https://mail.google.com/plain', mock);
  check('Gmail still always shows its button', await until('gmail plain', async () => (await buttons(gmailPlain)).includes(true)));
  check('Gmail and iCloud put the button in the same place', (await corner(gmailPlain)) === icloudCorner);
  const gmailFrames = await open('https://mail.google.com/mail/', mock);
  await until('gmail frames', async () => (await gmailFrames.evaluate(inner)).includes('Hi there'));
  await until('gmail frames button', async () => (await buttons(gmailFrames)).length > 0);
  check('Gmail still runs in the main page only', (await buttons(gmailFrames)).length === 1);

  const gmailMime = await open('https://mail.google.com/mime', mock);
  await until('mime button', async () => (await buttons(gmailMime)).includes(true));
  await click(gmailMime, 'Decrypt');
  if (!MIME) {
    check('PGP/MIME reading is off', await until('mime off', async () => (await dialog(gmailMime)).includes('Open an email that contains a PGP message')));
  } else {
    const opened = async (page) => { const t = await dialog(page); return t.includes('Hidden subject') && t; };
    const shownEmail = await until('mime email', () => opened(gmailMime));
    check('Gmail: opens a PGP/MIME email in one click', shownEmail.includes('Sealed text') && shownEmail.includes('page.html'), shownEmail);
    check('says the From line proves nothing', shownEmail.includes('prove who sent it'), shownEmail);

    // Gmail opens links itself, in a tab. This page tries the same with Save.
    const downloads = join(profile, 'downloads');
    mkdirSync(downloads);
    await cdp('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: downloads });
    await gmailMime.evaluate(`document.addEventListener('click', (e) => { const a = e.target.closest && e.target.closest('a[href]'); if (a) { e.preventDefault(); window.caught = a.href; } }, true)`);
    const tabs = async () => (await cdp('Target.getTargets')).targetInfos.filter((t) => t.type === 'page').length;
    const before = await tabs();
    await click(gmailMime, 'Save');
    const saved = await until('download', async () => readdirSync(downloads).includes('page.html') && readFileSync(join(downloads, 'page.html'), 'utf8')).catch(() => '');
    check('Save downloads the file as it was', saved === EVIL, saved);
    check('the page cannot catch Save, and no tab opens', !(await gmailMime.evaluate('window.caught || ""')) && (await tabs()) === before);

    const gmailElsewhere = await open('https://mail.google.com/mime-elsewhere', mock);
    await until('elsewhere button', async () => (await buttons(gmailElsewhere)).includes(true));
    await click(gmailElsewhere, 'Decrypt');
    const elsewhere = await until('elsewhere', async () => { const t = await dialog(gmailElsewhere); return /Hidden subject|Could not fetch/.test(t) && t; });
    check('Gmail: follows a download to another Google address', elsewhere.includes('Sealed text'), elsewhere);

    const gmailLinks = await open('https://mail.google.com/mime-links', mock);
    await until('links button', async () => (await buttons(gmailLinks)).includes(true));
    await click(gmailLinks, 'Decrypt');
    const linked = await until('linked', async () => { const t = await dialog(gmailLinks); return /Hidden subject|Could not|Nothing/.test(t) && t; });
    check('Gmail: finds the attachment by its link', linked.includes('Sealed text'), linked);

    const file = join(profile, 'encrypted (1).asc');
    writeFileSync(file, sealed);
    const icloudMime = await open('https://www.icloud.com/mail/real-mime', mock);
    await ready(icloudMime, 1);
    await click(icloudMime, 'Decrypt');
    check('iCloud: spots encrypted.asc and says what to do', await until('steps', async () => (await dialog(icloudMime)).includes('Click encrypted.asc in the email')));
    await click(icloudMime, 'Choose file');
    const input = await until('file box', async () => {
      const [root] = await roots(icloudMime);
      return (await cdp('DOM.querySelector', { nodeId: root.nodeId, selector: 'input[type=file]' }, root.sessionId)).nodeId;
    });
    await cdp('DOM.setFileInputFiles', { files: [file], nodeId: input }, icloudMime.sessionId);
    await each(icloudMime, function () { this.querySelector('.dialog .primary').click(); });
    check('iCloud: opens the chosen file', (await until('chosen email', () => opened(icloudMime))).includes('Sealed text'));
  }

  await tick('gmail');
  check('turning Gmail off hides its button at once', await status('Gmail is off') && await until('gmail off', async () => !(await buttons(gmailPlain)).includes(true)));
  check('iCloud Mail stays on', (await buttons(plain)).includes(true));
  await tick('gmail');
  check('and on again', await until('gmail on', async () => (await buttons(gmailPlain)).includes(true)));
  await tick('icloud');
  await status('iCloud Mail is off');
  const later = await open('https://www.icloud.com/mail/', mock);
  await until('later page', async () => (await later.evaluate('document.body.innerText')).includes('Inbox'));
  await new Promise((r) => setTimeout(r, 500));
  check('nothing runs on iCloud after turning it off', (await roots(later)).length === 0);
  for (const name of process.env.SHOTS ? ['welcome', 'options'] : []) {
    const page = await open(`chrome-extension://${ext}/${name}.html`);
    await until(name, () => page.evaluate("document.querySelectorAll('#services input').length > 0"));
    const { data } = await cdp('Page.captureScreenshot', { format: 'png' }, page.sessionId);
    writeFileSync(join(process.env.SHOTS, `${name}.png`), data, 'base64');
  }
} catch (err) { failed++; console.log('FAIL', err.message); }
clearTimeout(timeout);
const gone = new Promise((r) => chrome.once('exit', r));
await cdp('Browser.close').catch(() => {});
await gone;
rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
console.log(failed ? `${failed} failed` : 'ALL PASSED');
process.exit(failed ? 1 : 0);
