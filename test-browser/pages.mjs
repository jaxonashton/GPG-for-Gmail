// Mock iCloud and Gmail pages, shared by the Chrome and Firefox tests.
import * as openpgp from 'openpgp';

export const PASS = 'test-pass-1';
export const HOST_ID = 'gpgmail-ui-host';

export const me = await openpgp.generateKey({ type: 'ecc', curve: 'curve25519Legacy', userIDs: [{ name: 'me', email: 'me@example.com' }], passphrase: PASS, format: 'armored' });
const armored = await openpgp.encrypt({
  message: await openpgp.createMessage({ text: 'Secret one <script>window.pwned=1</script>' }),
  encryptionKeys: await openpgp.readKey({ armoredKey: me.publicKey }),
});
// A PGP/MIME email: everything is inside the encrypted.asc attachment.
export const EVIL = '<!doctype html><script>window.pwned=1</script>Attached page';
export const sealed = await openpgp.encrypt({
  message: await openpgp.createMessage({ text: [
    'Subject: Hidden subject', 'From: Bob <bob@example.com>', 'To: me@example.com', 'Content-Type: multipart/mixed; boundary="B"', '',
    '--B', 'Content-Type: text/plain; charset=utf-8', '', 'Sealed text',
    '--B', 'Content-Type: text/html; name="page.html"', 'Content-Disposition: attachment; filename="page.html"', 'Content-Transfer-Encoding: base64', '', Buffer.from(EVIL).toString('base64'),
    '--B--', ''].join('\r\n') }),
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
  '/real-app': '<!doctype html><body>List<iframe sandbox="allow-same-origin allow-scripts" src="https://www-mail.icloud-sandbox.com/message" width=800 height=4000></iframe><iframe sandbox="allow-same-origin allow-scripts" src="https://www-mail.icloud-sandbox.com/message?2" width=800 height=4000></iframe>',
  '/message': `<!doctype html><style>.fold{display:none}</style><body><div class="mail-message-defaults">${email}<div style="height:3000px"></div></div>`,
  '/real-folded': '<!doctype html><body><iframe src="https://www-mail.icloud-sandbox.com/folded" width=800 height=600></iframe>',
  '/folded': `<!doctype html><style>.fold{display:none}</style><body><blockquote class="fold">${email}</blockquote>`,
  '/photos/': '<!doctype html><body>Photos',
  '/direct': `<!doctype html><body>${email}`,
  // Gmail puts each attachment's address on the page. iCloud only shows its name.
  '/mime': '<!doctype html><body>Mail<div download_url="application/octet-stream:encrypted.asc:https://mail.google.com/sealed">encrypted.asc</div>',
  '/mime-elsewhere': '<!doctype html><body>Mail<div download_url="application/octet-stream:encrypted.asc:https://mail.google.com/sealed-elsewhere">encrypted.asc</div>',
  // Without the address attribute there are only links: two for each attachment.
  '/mime-links': `<!doctype html><body>Mail<div>${['version.asc', 'encrypted.asc'].map((name, i) => {
    const link = `<a href="https://mail.google.com/${i ? 'sealed' : 'plain'}?ui=2&amp;attid=0.${i + 1}&amp;permmsgid=msg-1&amp;view=att&amp;disp=safe">`;
    return `<span>${link}<img></a><div>${link}Preview</a><span>${name}</span></div></span>`;
  }).join('')}</div>`,
  '/sealed': sealed,
  '/real-mime': '<!doctype html><body>Inbox<iframe src="/real-mime-app" width=900 height=600></iframe>',
  '/real-mime-app': '<!doctype html><body>List<iframe sandbox="allow-same-origin allow-scripts" src="https://www-mail.icloud-sandbox.com/mime-message" width=800 height=400></iframe>',
  '/mime-message': '<!doctype html><body><p>...</p><div><img><div>version.asc</div><div>12 bytes</div></div><div><img><div>encrypted.asc</div><div>2 KB</div></div>',
  '/plain': '<!doctype html><body>Just a normal email',
};
export const CSP = "require-trusted-types-for 'script'; trusted-types 'none'; script-src 'none'; object-src 'none'";

// Gmail may pass a download on to another Google address, which only answers
// requests that come from Gmail's own page.
export const redirectFor = (pathname) => (pathname === '/sealed-elsewhere' ? 'https://mail-attachment.googleusercontent.com/sealed' : null);
export const corsFor = (host, origin) => (host === 'mail-attachment.googleusercontent.com' && origin === 'https://mail.google.com'
  ? { 'access-control-allow-origin': origin, 'access-control-allow-credentials': 'true' } : {});

export const pageFor = (pathname) => pages[pathname] || pages[pathname.replace('/mail/', '/')] || '';
