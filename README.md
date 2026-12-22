<p align="center">
  <a href="https://jaxonashton.github.io/apps/gpg-for-gmail/"><img src="https://jaxonashton.github.io/apps/gpg-for-gmail/img/icon.png" alt="GPG for Gmail icon" width="128" height="128"></a>
</p>

<h1 align="center">GPGmail for Safari 27+</h1>

<p align="center">
  Safari extension that decrypts PGP-encrypted messages in Gmail.<br>
  <a href="https://jaxonashton.github.io/apps/gpg-for-gmail/">Website</a> ·
  <a href="https://github.com/jaxonashton/GPG-For-Gmail.safariextension/releases/latest">Download</a> ·
  <a href="CHANGELOG.md">Changelog</a>
</p>

> **This is an updated fork for Safari 27 and later.** It is based on [kfatehi/GPG-For-Gmail.safariextension](https://github.com/kfatehi/GPG-For-Gmail.safariextension) by Keyvan Fatehi (2015). That version used Safari's legacy `.safariextension` format, which stopped working in Safari 12. This fork rewrites it as a modern Safari Web Extension and can be built without Xcode. The original files are kept unchanged in [legacy/](legacy/).

**Tested on:** Safari 27.2, macOS 27.2 (Apple silicon).

### Changes from the original

- **Rebuilt as a Safari Web Extension.** It uses Manifest V3 and the standard `browser.*` APIs, and it runs inside a small Mac app.
- **Updated encryption library.** It uses openpgp.js v6 instead of v1.
- **Works without Gmail's internal class names.** It finds messages by their PGP markers, so Gmail's redesigns shouldn't break it.
- **Safer handling of your key and messages.**
  - The private key is no longer printed to the browser console.
  - You don't have to save your passphrase.
  - Decrypted text can't inject HTML into Gmail.
- **Tests:** decryption tests are included.

## What it does

Open an email in Gmail and click the blue **Decrypt** button in the bottom-right corner. GPGmail finds every `-----BEGIN PGP MESSAGE-----` block on the page and replaces it with the plaintext. The rest of the email stays as it is.

- **Your private key never touches Gmail's page.** It lives in the extension's background script. The page sends ciphertext in and gets plaintext back.
- **Decrypted text is always shown as plain text, never as HTML.** A message can't run scripts inside Gmail.
- **It doesn't rely on Gmail's internal class names.** It finds messages by their PGP markers, so Gmail redesigns shouldn't break it.

## Encrypt and sign

Write your email in Gmail, click inside the message, then click the blue **Encrypt / Sign** button in the bottom-right corner. Choose **Encrypt and sign**, **Encrypt only**, or **Sign only**. GPGmail fills in the recipients it finds in the To, Cc and Bcc fields (you can edit the list) and replaces your message with the protected text.

- **Recipients need a public key saved first.** Add them in **GPGmail settings → Recipients' public keys**. Keys stay on your Mac; nothing is looked up online.
- **Your own key is always included**, so you can read the copy in your Sent folder. This uses the private key you saved for decrypting.
- **Hide the subject.** When you encrypt, the subject moves inside the encrypted text (as a `Subject:` line) and Gmail's subject becomes "Encrypted message". Untick the option in the dialog to keep your own subject.
- **Attachments:** choose **Encrypt files**, pick the files, and GPGmail saves encrypted `.pgp` copies to your Downloads folder. Attach those instead of the originals.
- **It uses inline PGP, not PGP/MIME.** The sender, recipients and date stay visible. For the cleanest result, switch the message to plain text mode (the ⋮ menu in the compose window).
- **Gmail saves drafts as you type**, so anything you typed before clicking the button has already been sent to Google as a draft. For sensitive messages, write the text elsewhere and paste it in right before you click the button.
- **Bcc recipients** can't be hidden: the encrypted message lists the key IDs of everyone it was encrypted to.

## Read PGP/MIME messages and encrypted files

Some mail programs send encrypted email as PGP/MIME: the message arrives nearly empty, with the real email (subject, body and attachments) sealed inside an attachment called `encrypted.asc`. Click **Decrypt** on such an email and GPGmail fetches that attachment, decrypts it and shows the subject, sender, body and attachments in its own window. Each attachment has a Save button.

If it can't fetch the attachment by itself (or the page has nothing to decrypt), click **Decrypt**, then **Choose file…**, and pick a downloaded `encrypted.asc`, `.pgp`, `.gpg` or `.asc` file. A decrypted file is saved to your Downloads folder.

If the sender's public key is in your settings, GPGmail also tells you whether the signature is valid. It never shows a message as HTML: you always get plain text.

It can read PGP/MIME but can't send it.

## Download

Get **GPGmail-2.0.1.zip** from the [latest release](https://github.com/jaxonashton/GPG-For-Gmail.safariextension/releases/latest). It runs on Apple silicon and Intel Macs.

1. Unzip it and drag **GPGmail.app** into your **Applications** folder.
2. GPGmail isn't signed with an Apple Developer ID, so macOS blocks it the first time. Use either way to allow it:
   - **Settings:** double-click GPGmail.app and close the warning. Then open **System Settings → Privacy & Security**, scroll down, and click **Open Anyway** next to the GPGmail message.
   - **Terminal:** run this once, then open the app normally:
     ```bash
     xattr -dr com.apple.quarantine /Applications/GPGmail.app
     ```
3. Open GPGmail.app once so Safari finds the extension, then follow [Turn it on in Safari](#turn-it-on-in-safari).

Prefer to build it yourself? See the next section.

## Build it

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
3. In **Settings → Extensions**, tick **GPGmail**, then allow it on `mail.google.com`.

If GPGmail doesn't appear in the list, open GPGmail.app once (from Applications if you downloaded it, or `~/Applications` if you built it), then look again.

## Chrome, Edge, Brave and other Chromium browsers

This build is new. Decrypting has been tested on live Gmail in Chrome 159; encrypting, signing, and other Chromium browsers have not. It needs version 120 or later and [Node.js](https://nodejs.org) to build, and works without the Mac app.

```bash
npm install
npm run chromium
```

1. Open `chrome://extensions` and turn on **Developer mode**.
2. Click **Load unpacked** and choose the `build/chromium` folder.
3. Reload Gmail. The GPGmail toolbar button opens its settings, where you add your key.

After changing code, run `npm run chromium` again, then click the reload arrow on GPGmail's card in `chrome://extensions`. The same build also makes `build/GPGmail-chromium-<version>.zip` for sharing.

If you don't save your passphrase, this build keeps your key unlocked in memory until an hour passes without use or you quit the browser.

## Add your key

Go to **Safari → Settings → Extensions → GPGmail → Settings** (or click the toolbar button in Chromium browsers) and paste your armored private key. You can copy it with:

```bash
gpg --export-secret-key -a "Your Name" | pbcopy
```

Saving the passphrase is optional. If you don't save it, GPGmail asks for it the first time you decrypt and keeps it only in memory.

## Development

```bash
npm test        # decryption tests with a throwaway key
npm run watch   # rebuild extension/dist on every change
npm run build   # build once
```

To make a release zip (universal app, Apple silicon and Intel), run `sh scripts/build-safari-clt.sh --zip`. It writes `build/GPGmail-<version>.zip`.

After changing code, run `npm run safari` again to update the app, then reload the extension in Safari.

| Path | What it is |
|---|---|
| `src/background.js` | Holds the key and decrypts (openpgp.js v6) |
| `src/content.js` | The Decrypt button and in-page rendering on Gmail |
| `src/options.js`, `extension/options.html` | Settings page for your key |
| `extension/manifest.json` | Extension manifest (Manifest V3) |
| `scripts/build.mjs` | Bundles the extension for Safari or Chromium |
| `native/` | Swift app and extension stubs, Info.plists, entitlements |
| `scripts/build-safari-clt.sh` | Builds and installs the app with only the Command Line Tools |
| `scripts/make-safari-app.sh` | Alternative build with full Xcode (Apple's converter and `xcodebuild`) |

### Changelog

[CHANGELOG.md](CHANGELOG.md) and the [changelog page](https://jaxonashton.github.io/apps/gpg-for-gmail/changelog) update after every push to `master`. To list a change, add a line to the commit message:

```text
Changelog-New: Encrypt files to attach to an email.
Changelog-Improved: ...
Changelog-Fixed: ...
```

- New entries go under **Unreleased**. Publishing a GitHub release tagged like `v2.1.0` moves them under that version.
- Commits without these lines are left out.
- The update is a commit of its own on `master`, so run `git pull --rebase` before your next push.
- To correct an entry, edit `CHANGELOG.md` and push. The page follows.

## License

The Safari 27+ port (everything outside `legacy/`) is licensed under the [GNU Lesser General Public License v3.0 or later](COPYING.LESSER) (LGPL-3.0-or-later). The LGPL builds on the [GNU GPL v3](COPYING), so both texts are included. openpgp.js, which this extension bundles, is also LGPL-3.0-or-later.

The original 2015 code in [legacy/](legacy/) is by Keyvan Fatehi and was published without a license, so the LGPL does not apply to it. It is kept here unchanged for reference.
