# QA before a release

Don't publish a release until both parts pass.

## 1. Automated

```bash
npm run qa
```

Unit tests, then Chrome and Firefox against imitation Gmail and iCloud Mail pages.

## 2. By hand

The automated tests can't see the real sites or Safari. Use the downloads from the draft release and a throwaway test key, and only open test emails.

In Safari and Chrome, plus Firefox once it is published:

1. Install fresh from the DMG. The welcome page opens.
2. Add the key on the settings page.
3. In Gmail, open a test email and click **Decrypt**. The message appears.
4. Enter a wrong passphrase. You get a clear error.
5. In iCloud Mail, once it is released, repeat step 3.

Also try any feature that is new in this release on the real site.
