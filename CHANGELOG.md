# Changelog

What each build of GPG for Gmail added, improved and fixed. Newest first.

This file and the [changelog page](https://jaxonashton.github.io/apps/gpg-for-gmail/changelog) update themselves. See [Development](README.md#changelog) for how.

<!-- changelog:through 90fa7bd2f1ddec2dfe892013000b3f71b0f0f3d0 -->

## Unreleased

### New

- Encrypt, sign or do both from a button in Gmail's compose window.
- Save recipients' public keys in GPGmail settings. Keys stay on your Mac.
- Hide the subject line inside the encrypted message.
- Encrypt files to attach to an email, and decrypt encrypted files.
- Read PGP/MIME emails, with their subject, body and attachments.
- Check the signature on messages you decrypt.
- A version for Chrome and other Chromium browsers, built from source for now.

## 2.0.1 - 2026-12-17

### New

- A welcome page opens the first time the extension is installed.
- The extension checks GitHub once a day for a newer release and shows a banner on its settings and welcome pages. It sends nothing about you.

### Improved

- New icon, matching the project site.

## 2.0.0 - 2026-12-14

### New

- First release for Safari 27 and later, rebuilt as a Safari Web Extension inside a small Mac app.
- Download that runs on both Apple silicon and Intel Macs.
- Decrypts every PGP message in an open email and leaves the rest of the email as it is.
- Saving your passphrase is now optional.

### Improved

- Decryption uses openpgp.js v6 instead of v1.
- Messages are found by their PGP markers, so Gmail redesigns shouldn't break it.

### Fixed

- Works in Safari again. The 2015 version stopped loading in Safari 12.
- Your private key is no longer printed to the browser console.
- Decrypted text can no longer inject HTML into Gmail.
