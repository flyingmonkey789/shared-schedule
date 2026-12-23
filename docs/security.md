# Security notes

Shared Schedule is designed for a household, a couple or a small team sharing low-stakes information, such as *"Thursday 6pm: dentist"*. Please read this page before using it for anything more.

## The model, honestly

There are **no accounts**. The only thing protecting your data is that nobody else knows your Apps Script URL (`…/macros/s/<long random id>/exec`).

Anyone who has that URL can:

- read every event,
- add, change and delete events.

They **cannot** run other code, read other files in your Drive, or see your Google account. The script only exposes four actions (list, add, update, delete) and only touches the one sheet it's attached to.

The ID in the URL is long and unguessable, so this is reasonable for casual use, but it is *possession-based security*: if the URL leaks, so does access. Treat it like a password.

## Where the URL can leak

| Place | What to do |
| --- | --- |
| **Your Git repo** | `config.js` is in `.gitignore`. Before your first push, run `git status` and confirm `config.js` is **not** listed. Never put the URL in `index.html`, the README or an issue. |
| **GitHub Pages** | Pages publishes what's in the repo, and a public Pages site would serve `config.js` to everyone. Use a different host, or accept a public URL. |
| **The hosted site** | Anyone who can load `config.js` from your website has the URL. Don't host it at a guessable public address if the data matters. |
| **Screenshots, chat messages, browser history** | Don't share them. |

## If the URL leaks: rotate it

1. In Apps Script: **Deploy → Manage deployments**.
2. **Archive** the old deployment (this kills the old URL immediately).
3. **New deployment → Web app** (Execute as Me, access Anyone) and copy the new URL.
4. Update `config.js` and re-upload it.

Check the sheet's *File → Version history* if you suspect tampering; you can restore an earlier version.

## Optional: add a key, and protect the page that holds it

In Apps Script: **Project Settings → Script properties → Add** a property named `ACCESS_KEY` with a long random value. Then set the same value as `accessKey` in `config.js`. The backend now rejects requests without `?key=…`.

Be clear about what this does. The key sits in `config.js`, which your site serves to browsers, so **on its own it adds almost nothing**: anyone who can load your page can read the key. It becomes meaningful when the site itself is access-controlled, for example:

- HTTP basic auth on the folder (most hosts, including Hostinger, offer *password-protected directories*),
- Cloudflare Access in front of Cloudflare Pages, or
- a host that only serves the site on your home network/VPN.

Then the Apps Script URL alone is useless without the key, and the key is only reachable by people who can get through the page's login.

## Other details

- **Your data is stored unencrypted in a Google Sheet** that belongs to your Google account. Google's own sharing controls apply to the sheet itself, so don't share the sheet with people who shouldn't see it.
- **Spreadsheet formula injection:** the backend stores every cell as plain text, so a title like `=IMPORTXML(…)` stays text and is never executed by Sheets. This is covered by tests.
- **Cross-site scripting:** every piece of user-supplied text is escaped before it is put on the page, and events are looked up by id rather than being built into inline handlers. This is covered by a browser test that tries to inject HTML.
- **Writes only via POST:** a link or image tag can't create or delete events.
- **Requests are sent without a JSON `Content-Type`** (the body goes as `text/plain`) on purpose; that avoids a CORS pre-flight, which Apps Script can't answer.
- **Content-Security-Policy (optional hardening).** If your host lets you set headers, something like the following works with the app's own files; test it before relying on it, since Apps Script answers from `script.google.com` and redirects to `*.googleusercontent.com`:

  ```
  default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self';
  connect-src https://script.google.com https://*.googleusercontent.com;
  base-uri 'none'; form-action 'none'
  ```

## Reporting a vulnerability

See [SECURITY.md](../SECURITY.md).
