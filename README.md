<p align="center">
  <a href="https://jaxonashton.github.io/apps/gpg-for-gmail/"><img src="https://jaxonashton.github.io/apps/gpg-for-gmail/img/icon.png" alt="GPG for Gmail icon" width="128" height="128"></a>
</p>

<h1 align="center">GPG for Gmail</h1>

<p align="center">
  Browser extension for Chrome, Firefox and Safari that decrypts PGP-encrypted messages in Gmail and iCloud Mail.<br>
  <a href="https://jaxonashton.github.io/apps/gpg-for-gmail/">Website</a> ·
  <a href="https://github.com/jaxonashton/GPG-for-Gmail/releases/latest">Download for Safari</a> ·
  <a href="https://chromewebstore.google.com/detail/gpg-for-gmail/bjifnfneiohpgcjndhiomgjehfpllfhn">Add to Chrome</a> ·
  <a href="https://addons.mozilla.org/addon/gpg-for-gmail/">Add to Firefox</a> ·
  <a href="CHANGELOG.md">Changelog</a>
</p>

<p align="center">
  <a href="COPYING.LESSER"><img src="https://img.shields.io/github/license/jaxonashton/GPG-for-Gmail" alt="License"></a>
  <a href="https://github.com/jaxonashton/GPG-for-Gmail/releases/latest"><img src="https://img.shields.io/github/v/release/jaxonashton/GPG-for-Gmail" alt="Latest release"></a>
  <a href="https://chromewebstore.google.com/detail/gpg-for-gmail/bjifnfneiohpgcjndhiomgjehfpllfhn"><img src="https://img.shields.io/chrome-web-store/v/bjifnfneiohpgcjndhiomgjehfpllfhn" alt="Chrome Web Store version"></a>
  <a href="https://addons.mozilla.org/addon/gpg-for-gmail/"><img src="https://img.shields.io/amo/v/gpg-for-gmail?label=firefox%20add-on" alt="Firefox Add-ons version"></a>
  <img src="https://img.shields.io/badge/Safari-beta-orange?logo=safari&amp;logoColor=white" alt="Safari: beta">
  <img src="https://img.shields.io/badge/macOS-Apple%20silicon-lightgrey?logo=apple" alt="macOS: Apple silicon">
</p>

> **This is an updated fork for Safari, Chrome and Firefox.** It is based on [kfatehi/GPG-For-Gmail.safariextension](https://github.com/kfatehi/GPG-For-Gmail.safariextension) by Keyvan Fatehi (2015). That version used Safari's legacy `.safariextension` format, which stopped working in Safari 12. This fork rewrites it as a modern Safari Web Extension and can be built without Xcode. The original files are kept unchanged in [legacy/](legacy/).

**Status:** public release for Chrome and Firefox, public beta for Safari. iCloud Mail support is new in 2.1.0. In Chrome and Firefox it arrives when their stores approve the update.

**Tested on:** Safari 27.2 on macOS 27.2 (Apple silicon), and on live Gmail in Chrome 159 and Firefox 162.

## What it does

Open an email in Gmail or iCloud Mail and click the blue **Decrypt** button in the bottom-right corner. GPG for Gmail finds every `-----BEGIN PGP MESSAGE-----` block on the page and replaces it with the plaintext. The rest of the email stays as it is.

- **Your private key never touches the email page.** It lives in the extension's background script. The page sends ciphertext in and gets plaintext back.
- **Decrypted text is always shown as plain text, never as HTML.** A message can't run scripts inside your email.
- **It doesn't rely on Gmail's internal class names.** It finds messages by their PGP markers, so Gmail redesigns shouldn't break it.

Gmail is on when you install it. To use iCloud Mail, tick it on the welcome page or in the settings.

It only decrypts. It can't encrypt or sign.

## Download

### Chrome

[Add GPG for Gmail to Chrome](https://chromewebstore.google.com/detail/gpg-for-gmail/bjifnfneiohpgcjndhiomgjehfpllfhn) from the Chrome Web Store, then [add your key](#add-your-key). It needs Chrome 120 or later. Chrome installs updates for you.

To install without the store, get **GPG-for-Gmail-chromium-2.1.0.dmg** from the latest release. Drag the folder to Applications, open `chrome://extensions`, turn on **Developer mode** and click **Load unpacked**. This copy never updates itself.

Edge, Brave and other Chromium browsers can usually install from the same page, but it hasn't been tested in them.

### Safari

Get **GPGmail-2.1.0.dmg** from the [latest release](https://github.com/jaxonashton/GPG-for-Gmail/releases/latest). Runs on Apple silicon.

1. Open the disk image and drag **GPGmail.app** into your **Applications** folder. (The release also has a zip, if you prefer.)
2. GPGmail isn't signed with an Apple Developer ID, so macOS blocks it the first time. Use either way to allow it:
   - **Settings:** double-click GPGmail.app and close the warning. Then open **System Settings → Privacy & Security**, scroll down, and click **Open Anyway** next to the GPGmail message.
   - **Terminal:** run this once, then open the app normally:
     ```bash
     xattr -dr com.apple.quarantine /Applications/GPGmail.app
     ```
3. Open GPGmail.app once so Safari finds the extension, then follow [Turn it on in Safari](#turn-it-on-in-safari).

The Safari version checks GitHub once a day for a newer release. It sends nothing about you.

### Firefox

[Add GPG for Gmail to Firefox](https://addons.mozilla.org/addon/gpg-for-gmail/) from Firefox Add-ons, then [add your key](#add-your-key). It needs Firefox 140 or later. Firefox installs updates for you.

Prefer to build it yourself? See the next sections.

## Build it for Safari

You need [Node.js](https://nodejs.org) and the Xcode **Command Line Tools** (`xcode-select --install`). The full Xcode app isn't required.

```bash
npm install
npm run safari
```

This bundles the extension, compiles the small Swift app that carries it, signs it ad-hoc (no Apple account needed), installs it to `~/Applications/GPGmail.app`, and registers it with Safari. The build script is [scripts/build-safari-clt.sh](scripts/build-safari-clt.sh).

If you have Xcode, `npm run safari:xcode` builds the same thing the official way with Apple's converter.

## Turn it on in Safari

1. Safari doesn't load unsigned extensions by default. In Safari, open **Settings → Advanced** and turn on **Show features for web developers**.
2. Open **Settings → Developer** and turn on **Allow unsigned extensions**. Safari turns this off every time it quits, so repeat this step after each restart.
3. In **Settings → Extensions**, tick **GPGmail**, then allow it on each email site you use: `mail.google.com` and `www.icloud.com`.

If GPGmail doesn't appear in the list, open GPGmail.app once (from Applications if you downloaded it, or `~/Applications` if you built it), then look again.

## Build it for Chrome

Most people should [install it from the Chrome Web Store](https://chromewebstore.google.com/detail/gpg-for-gmail/bjifnfneiohpgcjndhiomgjehfpllfhn). Build it yourself if you want to change the code.

It has been tested on live Gmail in Chrome 159, but not in other Chromium browsers. You need [Node.js](https://nodejs.org) to build it, but not the Mac app.

```bash
npm install
npm run chromium
```

1. Open `chrome://extensions` and turn on **Developer mode**.
2. Click **Load unpacked** and choose the `build/chromium` folder.
3. Reload Gmail. The GPG for Gmail toolbar button opens its settings, where you add your key.

After changing code, run `npm run chromium` again, then click the reload arrow on GPG for Gmail's card in `chrome://extensions`. The same build also makes `build/GPG-for-Gmail-chromium-<version>.zip` for sharing.

If you don't save your passphrase, the Chrome version keeps your key unlocked in memory until an hour passes without use or you quit the browser. It doesn't check GitHub for updates.

## Build it for Firefox

Most people should [install it from Firefox Add-ons](https://addons.mozilla.org/addon/gpg-for-gmail/). This build has been tested on live Gmail in Firefox 162, but not in other Gecko-based browsers such as Waterfox, LibreWolf or Zen. It needs version 140 or later and [Node.js](https://nodejs.org) to build.

```bash
npm install
npm run firefox
```

1. Open `about:debugging#/runtime/this-firefox`.
2. Click **Load Temporary Add-on** and choose `manifest.json` in the `build/firefox` folder.
3. Reload Gmail. The GPG for Gmail toolbar button opens its settings, where you add your key.

Firefox removes temporary add-ons when it quits, so load it again after a restart. Like the Chromium build, it keeps your key unlocked in memory for up to an hour without use, and doesn't check GitHub for updates.

[BUILD-FIREFOX.md](BUILD-FIREFOX.md) has the exact steps for rebuilding the published package.

## Add your key

Go to **Safari → Settings → Extensions → GPGmail → Settings** (or click the toolbar button in Chromium browsers and Firefox) and paste your armored private key. You can copy it with:

```bash
gpg --export-secret-key -a "Your Name" | pbcopy
```

`pbcopy` is for a Mac. On Windows or Linux, leave off `| pbcopy` and copy the output.

Saving the passphrase is optional. If you don't save it, GPG for Gmail asks for it the first time you decrypt and keeps it only in memory.

## Changes from the original

- **Rebuilt as a Safari Web Extension.** It uses Manifest V3 and the standard `browser.*` APIs, and it runs inside a small Mac app.
- **Updated encryption library.** It uses openpgp.js v6 instead of v1.
- **Works without Gmail's internal class names.** It finds messages by their PGP markers, so Gmail's redesigns shouldn't break it.
- **Safer handling of your key and messages.**
  - The private key is no longer printed to the browser console.
  - You don't have to save your passphrase.
  - Decrypted text can't inject HTML into Gmail.
- **Tests:** decryption tests are included.

## Development

```bash
npm test        # decryption tests with a throwaway key
npm run qa      # the automated checks to run before a release
npm run watch   # rebuild extension/dist on every change
npm run build   # build once
```

To make a release zip (Apple silicon), run `sh scripts/build-safari-clt.sh --zip`. It writes `build/GPGmail-<version>.zip`.

Pushing a version tag such as `v2.1.0` builds the Safari and Chrome downloads and attaches them to a draft release. Before publishing it, pass both parts of [QA.md](QA.md).

Unfinished features are switched off in normal builds. To test them, run `npm run safari:preview`, `npm run chromium:preview` or `npm run firefox:preview`.

After changing code, run `npm run safari` again to update the app, then reload the extension in Safari.

| Path | What it is |
|---|---|
| `src/background.js` | Holds the key and decrypts (openpgp.js v6) |
| `src/content.js` | The Decrypt button and in-page rendering |
| `src/pgp.js` | The OpenPGP work, kept apart from browser APIs so it can be tested |
| `src/services.js` | The supported email services and which are turned on |
| `src/session-key.js` | Keeps the key unlocked between emails in Chromium browsers and Firefox |
| `src/update.js` | Checks GitHub for a newer release (Safari) |
| `src/options.js`, `extension/options.html` | Settings page for your key |
| `extension/manifest.json` | Extension manifest (Manifest V3) |
| `scripts/build.mjs` | Bundles the extension for Safari, Chromium or Firefox |
| `native/` | Swift app and extension stubs, Info.plists, entitlements |
| `scripts/build-safari-clt.sh` | Builds and installs the app with only the Command Line Tools |
| `scripts/make-safari-app.sh` | Alternative build with full Xcode (Apple's converter and `xcodebuild`) |

### Changelog

[CHANGELOG.md](CHANGELOG.md) and the [changelog page](https://jaxonashton.github.io/apps/gpg-for-gmail/changelog) update after every push to `master`. To list a change, add a line to the commit message:

```text
Changelog-New: Dark mode for the settings page.
Changelog-Improved: ...
Changelog-Fixed: ...
```

- New entries go under **Unreleased**. Publishing a GitHub release tagged like `v2.1.0` moves them under that version.
- Commits without these lines are left out.
- The update is a commit of its own on `master`, so run `git pull --rebase` before your next push.
- To correct an entry, edit `CHANGELOG.md` and push. The page follows.

## License

This version (everything outside `legacy/`) is licensed under the [GNU Lesser General Public License v3.0 or later](COPYING.LESSER) (LGPL-3.0-or-later). The LGPL builds on the [GNU GPL v3](COPYING), so both texts are included. openpgp.js, which this extension bundles, is also LGPL-3.0-or-later.

The original 2015 code in [legacy/](legacy/) is by Keyvan Fatehi and was published without a license, so the LGPL does not apply to it. It is kept here unchanged for reference.

## Report a problem

[Open an issue](https://github.com/jaxonashton/GPG-for-Gmail/issues/new/choose) to report a bug or suggest a feature. Issues are public, so never post a private key, passphrase or decrypted email. For anything private, including security problems, use the [contact page](https://jaxonashton.github.io/apps/contact/). See also the [privacy policy](https://jaxonashton.github.io/apps/privacy/).

## Trademarks

Gmail is a trademark of Google LLC. iCloud is a trademark of Apple Inc. This project is not affiliated with or endorsed by Google or Apple.
