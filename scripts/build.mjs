// Bundles src/ for Safari (into extension/dist/), Chromium browsers or Firefox.
//
//   node scripts/build.mjs             Safari
//   node scripts/build.mjs --watch     Safari, rebuilding on every change
//   node scripts/build.mjs --chromium  Chrome, Edge, Brave...: build/chromium/ and a zip
//   node scripts/build.mjs --firefox   Firefox and its relatives: build/firefox/ and a zip
//
// Set GPGMAIL_PREVIEW=1 to turn on unfinished features, for testing only.
// GPGMAIL_MIME=1 turns on just one of them, reading PGP/MIME emails.
import * as esbuild from 'esbuild';
import { execFileSync } from 'node:child_process';
import { cpSync, readFileSync, rmSync, writeFileSync } from 'node:fs';

const browser = ['chromium', 'firefox'].find((name) => process.argv.includes(`--${name}`)) || 'safari';
const store = browser !== 'safari'; // published in an extension store
const preview = process.env.GPGMAIL_PREVIEW === '1';
const mime = preview || process.env.GPGMAIL_MIME === '1';
const testing = preview || mime;
const STORE_DIR = `build/${browser}${preview ? '-preview' : mime ? '-mime' : ''}`;

const options = {
  entryPoints: {
    background: 'src/background.js',
    content: 'src/content.js',
    options: 'src/options.js',
    banner: 'src/banner.js',
    'services-form': 'src/services-form.js',
  },
  outdir: store ? `${STORE_DIR}/dist` : 'extension/dist',
  bundle: true,
  format: 'iife',
  target: { safari: 'safari16', chromium: 'chrome120', firefox: 'firefox140' }[browser],
  // Read these directly where they're used, not through a shared constant, or
  // esbuild can't leave the switched-off code out of the store packages.
  // __PREVIEW__ covers encrypting, signing, files, public keys and signature
  // checks. __MIME__ covers reading PGP/MIME emails, and is on in previews too.
  define: { 'globalThis.__STORE__': String(store), 'globalThis.__PREVIEW__': String(preview), 'globalThis.__MIME__': String(mime) },
  minify: false,
  minifySyntax: store, // drops switched-off code from the store package
  legalComments: 'linked',
  logLevel: 'info',
};

if (store) {
  await buildForStore();
} else if (process.argv.includes('--watch')) {
  const ctx = await esbuild.context(options);
  await ctx.watch();
} else {
  await esbuild.build(options);
}

async function buildForStore() {
  rmSync(STORE_DIR, { recursive: true, force: true });
  cpSync('extension', STORE_DIR, { recursive: true, filter: (path) => path !== 'extension/dist' });

  const manifest = JSON.parse(readFileSync('extension/manifest.json', 'utf8'));
  if (browser === 'chromium') {
    manifest.minimum_chrome_version = '120';
  } else {
    // Firefox runs the same file as an event page, not a service worker.
    manifest.background = { scripts: [manifest.background.service_worker] };
    manifest.browser_specific_settings = {
      gecko: {
        id: 'gpg-for-gmail@jaxonashton.github.io', // permanent once published
        strict_min_version: '140.0', // first version that reads the line below
        data_collection_permissions: { required: ['none'] },
      },
    };
  }
  // Only Gmail is part of the install. The browser asks about the others when
  // they're turned on, and src/services.js runs the content script there.
  const [gmail, ...others] = manifest.content_scripts;
  manifest.content_scripts = [gmail];
  manifest.optional_host_permissions = others.flatMap((script) => script.matches);
  manifest.permissions.push('scripting');
  // Google allows "for Gmail" with the trademark sign, but not names built from its marks.
  manifest.name = 'GPG for Gmail\u2122';
  manifest.description = 'Decrypt PGP-encrypted messages in Gmail\u2122 and iCloud Mail. Your private key stays on your computer.';
  delete manifest.host_permissions; // only used by Safari's update check
  manifest.action = { default_title: 'GPG for Gmail settings' }; // toolbar button, opens settings
  if (testing) manifest.name = `GPG for Gmail\u2122 (${preview ? 'test build' : 'PGP/MIME test build'})`;
  writeFileSync(`${STORE_DIR}/manifest.json`, `${JSON.stringify(manifest, null, 2)}\n`);

  // The pages are written for Safari on a Mac. Swap the parts that differ.
  reword('welcome.html', [[
    'In <strong>Safari → Settings → Extensions</strong>, tick <strong>GPGmail</strong>. Then open your email, click the padlock in Safari\'s toolbar and choose <strong>Always Allow on This Website</strong>. Do this for each email service, then reload its tab.',
    'If your email is already open, reload its tab.',
  ]]);
  reword('options.html', [
    ['  <p class="hint">No Decrypt button? Safari also has to allow each site. Open your email, click the padlock in Safari\'s toolbar, choose <strong>Always Allow on This Website</strong>, then reload the tab.</p>\n', ''],
    ['keeps it in memory until Safari unloads the extension.',
      'keeps your key unlocked in memory. It asks again after an hour without use, or when you restart the browser.'],
    ['Copy it with: <code>gpg --export-secret-key -a "Your Name" | pbcopy</code>',
      'Print it with <code>gpg --export-secret-key -a "Your Name"</code>, then copy the whole block.'],
    ['Copy one with: <code>gpg --export -a "their@email.com" | pbcopy</code>',
      'Print one with <code>gpg --export -a "their@email.com"</code>, then copy the whole block.'],
  ]);

  await esbuild.build(options);

  if (testing) {
    console.log(`Built ${STORE_DIR}, a test build with unfinished features. Don't share it.`);
    return;
  }

  const zip = `GPG-for-Gmail-${browser}-${manifest.version}.zip`;
  rmSync(`build/${zip}`, { force: true });
  execFileSync('zip', ['-rqX', `../${zip}`, '.', '-x', '*.DS_Store'], { cwd: STORE_DIR });
  console.log(`Built ${STORE_DIR} and build/${zip}`);
}

function reword(file, swaps) {
  const path = `${STORE_DIR}/${file}`;
  let html = readFileSync(path, 'utf8');
  for (const [from, to] of swaps) {
    if (!html.includes(from)) throw new Error(`${file} no longer contains: ${from}`);
    html = html.replace(from, () => to);
  }
  writeFileSync(path, html);
}
