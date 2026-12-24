// Runs build/chromium in a hidden Chrome with a throwaway profile, against a
// mock www.icloud.com and mail.google.com. The real pages may be laid out differently.
//   npm run chromium && npm run test:chrome
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import * as openpgp from 'openpgp';

const CHROME = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const PASS = 'test-pass-1';
const HOST_ID = 'gpgmail-ui-host';

const me = await openpgp.generateKey({ type: 'ecc', curve: 'curve25519Legacy', userIDs: [{ name: 'me', email: 'me@example.com' }], passphrase: PASS, format: 'armored' });
const armored = await openpgp.encrypt({
  message: await openpgp.createMessage({ text: 'Secret one <script>window.pwned=1</script>' }),
  encryptionKeys: await openpgp.readKey({ armoredKey: me.publicKey }),
});
const email = `<p>Hi there</p><div>${armored.trim().split(/\r?\n/).join('<br>')}</div><p>Regards</p>`;
const escape = (s) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;');
const pages = {
  // Page -> same-site frame -> srcdoc frame that holds the email.
  '/mail/': '<!doctype html><body>Inbox<iframe src="/app/mail" width=900 height=600></iframe>',
  '/app/mail': `<!doctype html><body>List<iframe srcdoc="${escape(`<!doctype html><body>${email}`)}" width=800 height=500></iframe>`,
  // How the real page did it on 2026-12-23: the email is in a frame from another
  // site, as tall as the email. Here it's far taller than the window.
  '/real': '<!doctype html><body>Inbox<iframe src="/real-app" width=900 height=600></iframe>',
  '/real-app': '<!doctype html><body>List<iframe sandbox="allow-same-origin allow-scripts" src="https://www-mail.icloud-sandbox.com/message" width=800 height=4000></iframe>',
  '/message': `<!doctype html><style>.fold{display:none}</style><body><div class="mail-message-defaults">${email}<div style="height:3000px"></div></div>`,
  '/real-folded': '<!doctype html><body><iframe src="https://www-mail.icloud-sandbox.com/folded" width=800 height=600></iframe>',
  '/folded': `<!doctype html><style>.fold{display:none}</style><body><blockquote class="fold">${email}</blockquote>`,
  '/direct': `<!doctype html><body>${email}`,
  '/plain': '<!doctype html><body>Just a normal email',
};
const CSP = "require-trusted-types-for 'script'; trusted-types 'none'; script-src 'none'; object-src 'none'";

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
    const body = pages[new URL(m.params.request.url).pathname] || '';
    cdp('Fetch.fulfillRequest', { requestId: m.params.requestId, responseCode: 200, responseHeaders: [{ name: 'content-type', value: 'text/html; charset=utf-8' }, { name: 'content-security-policy', value: CSP }], body: Buffer.from(body).toString('base64') }, sessionId);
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
  const { id: ext } = await cdp('Extensions.loadUnpacked', { path: resolve('build/chromium') });
  const options = await open(`chrome-extension://${ext}/options.html`);
  await until('settings', () => options.evaluate("document.getElementById('current').textContent.includes('No key saved')"));
  await options.evaluate(`document.getElementById('key').value=${JSON.stringify(me.privateKey)};document.querySelector('#form button').click()`);
  check('settings page saves a key', await until('save', () => options.evaluate("document.getElementById('current').textContent.includes('me@example.com')")));

  const mail = await open('https://www.icloud.com/mail/', mock);
  await until('button in a frame', async () => (await buttons(mail)).includes(true));
  const shown = await buttons(mail);
  check('runs in all 3 nested frames, with one button', shown.length === 3 && shown.filter(Boolean).length === 1, JSON.stringify(shown));
  await click(mail, 'Decrypt');
  await until('passphrase', async () => (await dialog(mail)).includes('Passphrase needed'));
  await type(mail, 'nope'); await click(mail, 'Unlock');
  check('wrong passphrase is rejected', await until('wrong', async () => (await dialog(mail)).includes('Wrong passphrase')));
  await type(mail, PASS); await click(mail, 'Unlock');
  const inner = "document.querySelector('iframe').contentDocument.querySelector('iframe').contentDocument.body.innerText";
  const text = await until('plaintext', async () => { const t = await mail.evaluate(inner); return t.includes('Secret one') && t; });
  check('decrypts in place and keeps the rest', text.includes('Hi there') && text.includes('Regards') && text.includes('Decrypted with GPG for Gmail'), text);
  check('HTML in a message stays text', text.includes('<script>'), text);
  await until('button hides', async () => !(await buttons(mail)).includes(true));
  check('button goes away when nothing is left to decrypt', true);
  const stored = await options.evaluate("chrome.storage.local.get().then(Object.keys)");
  check('passphrase is not saved', !stored.includes('passphrase'), stored.join());

  const real = await open('https://www.icloud.com/real', mock);
  await until('button in the email frame', async () => (await buttons(real)).includes(true));
  check('real layout: the email is in another site\'s frame', real.frames.length === 1, String(real.frames.length));
  check('real layout: one button', (await buttons(real)).filter(Boolean).length === 1);
  const tops = (await each(real, function () { const b = this.querySelector('.fab.decrypt'); return b.hidden ? null : b.getBoundingClientRect().top; })).filter((t) => t !== null);
  check('button is at the top of a long email', tops[0] >= 0 && tops[0] < 200, String(tops));
  // Lock the key again, so the passphrase box has to open.
  await options.evaluate("chrome.storage.session.clear()");
  await click(real, 'Decrypt');
  await until('real passphrase', async () => (await dialog(real)).includes('Passphrase needed'));
  const dialogTop = Math.max(...(await each(real, function () { return this.querySelector('.dialog')?.getBoundingClientRect().top ?? -1; })));
  check('passphrase box opens beside the button', dialogTop >= 0 && dialogTop < 300, String(dialogTop));
  await type(real, PASS); await click(real, 'Unlock');
  const frameText = async (page) => (await cdp('Runtime.evaluate', { expression: 'document.body.innerText', returnByValue: true }, page.frames[0])).result.value;
  check('real layout: decrypts', await until('real text', async () => (await frameText(real)).includes('Secret one')));

  const folded = await open('https://www.icloud.com/real-folded', mock);
  await until('folded frame', async () => (await buttons(folded)).length === 2);
  check('no button while the message is folded away', !(await buttons(folded)).includes(true));
  await cdp('Runtime.evaluate', { expression: "document.querySelector('.fold').classList.remove('fold')" }, folded.frames[0]);
  await until('unfolded button', async () => (await buttons(folded)).includes(true));
  await click(folded, 'Decrypt');
  check('decrypts after unfolding', await until('unfolded text', async () => (await frameText(folded)).includes('Secret one')));

  const direct = await open('https://www.icloud.com/direct', mock);
  await until('direct button', async () => (await buttons(direct)).includes(true));
  await click(direct, 'Decrypt');
  check('also works without frames, key still unlocked', await until('direct text', async () => (await direct.evaluate('document.body.innerText')).includes('Secret one')));
  const plain = await open('https://www.icloud.com/plain', mock);
  await until('plain loaded', async () => (await buttons(plain)).length === 1);
  check('no button on an ordinary email', !(await buttons(plain)).includes(true));

  const gmail = await open('https://mail.google.com/direct', mock);
  await until('gmail button', async () => (await buttons(gmail)).includes(true));
  await click(gmail, 'Decrypt');
  check('Gmail decrypts with the same key', await until('gmail text', async () => (await gmail.evaluate('document.body.innerText')).includes('Secret one')));
  const gmailPlain = await open('https://mail.google.com/plain', mock);
  check('Gmail still always shows its button', await until('gmail plain', async () => (await buttons(gmailPlain)).includes(true)));
  const gmailFrames = await open('https://mail.google.com/mail/', mock);
  await until('gmail frames', async () => (await gmailFrames.evaluate(inner)).includes('Hi there'));
  await until('gmail frames button', async () => (await buttons(gmailFrames)).length > 0);
  check('Gmail still runs in the main page only', (await buttons(gmailFrames)).length === 1);
} catch (err) { failed++; console.log('FAIL', err.message); }
clearTimeout(timeout);
const gone = new Promise((r) => chrome.once('exit', r));
await cdp('Browser.close').catch(() => {});
await gone;
rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
console.log(failed ? `${failed} failed` : 'ALL PASSED');
process.exit(failed ? 1 : 0);
