// Mock iCloud and Gmail pages, shared by the Chrome and Firefox tests.
import * as openpgp from 'openpgp';

export const PASS = 'test-pass-1';
export const HOST_ID = 'gpgmail-ui-host';

export const me = await openpgp.generateKey({ type: 'ecc', curve: 'curve25519Legacy', userIDs: [{ name: 'me', email: 'me@example.com' }], passphrase: PASS, format: 'armored' });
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
  '/real-app': '<!doctype html><body>List<iframe sandbox="allow-same-origin allow-scripts" src="https://www-mail.icloud-sandbox.com/message" width=800 height=4000></iframe><iframe sandbox="allow-same-origin allow-scripts" src="https://www-mail.icloud-sandbox.com/message?2" width=800 height=4000></iframe>',
  '/message': `<!doctype html><style>.fold{display:none}</style><body><div class="mail-message-defaults">${email}<div style="height:3000px"></div></div>`,
  '/real-folded': '<!doctype html><body><iframe src="https://www-mail.icloud-sandbox.com/folded" width=800 height=600></iframe>',
  '/folded': `<!doctype html><style>.fold{display:none}</style><body><blockquote class="fold">${email}</blockquote>`,
  '/photos/': '<!doctype html><body>Photos',
  '/direct': `<!doctype html><body>${email}`,
  '/plain': '<!doctype html><body>Just a normal email',
};
export const CSP = "require-trusted-types-for 'script'; trusted-types 'none'; script-src 'none'; object-src 'none'";

export const pageFor = (pathname) => pages[pathname] || pages[pathname.replace('/mail/', '/')] || '';
