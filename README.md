# Shared Schedule

A phone-friendly list of **when you're busy**, shared between two (or more) people. Add an event, see everything coming up at a glance, tap one for details. No accounts, no logins, no app store, no server to run.

Your data lives in **a Google Sheet you own**, so clearing your browser history never loses anything, and you can open the sheet any time to see or fix the raw data.

<p>
  <img src="docs/screenshot-list.png" alt="The upcoming-events list, colour-coded by person" width="280">
  &nbsp;
  <img src="docs/screenshot-create.png" alt="The create-an-event form" width="280">
</p>

## Features

- **Add, edit, delete** events with a title, who it's for, start/end date, start/end time (or all day) and notes.
- **Multi-day events** (trips, conferences) that stay visible until their last day is over.
- **Colour-coded by person**, with an optional "Both/Everyone" choice. Names and colours are yours to set.
- **Filter** by month and by person; **past events** are hidden until you ask for them.
- **Syncs between phones.** Everyone who opens the app sees the same sheet, and it refreshes when you switch back to it.
- **Add to your Home Screen** and it behaves like an app.
- **Plain HTML, CSS and JavaScript.** No framework, no build step, nothing to install to run it.

## How it works

```
  phone / browser                      Google
 ┌───────────────┐   fetch (JSON)   ┌──────────────────┐        ┌──────────────┐
 │  index.html   │ ───────────────► │  Apps Script     │ ─────► │ Google Sheet │
 │  (static site)│ ◄─────────────── │  web app (Code.gs)│ ◄───── │ "Events" tab │
 └───────────────┘                  └──────────────────┘        └──────────────┘
   any static host                    runs as you, free             your data
```

The page is just static files, so any web host will do. The Apps Script web app is a tiny API in front of your sheet. It is free and needs no server.

## Quick start

You need a Google account and somewhere to host static files (see [Hosting](#hosting)). About 10 minutes.

1. **Create a Google Sheet.** Any name. Leave it empty.
2. **Add the backend.** In the sheet choose *Extensions → Apps Script*, replace the contents with [`apps-script/Code.gs`](apps-script/Code.gs), save, then pick the `setup` function and press **Run**. Approve the permission prompt (it will say Google hasn't verified the app; that's expected for your own script).
3. **Deploy it.** *Deploy → New deployment → Web app*. Set **Execute as: Me** and **Who has access: Anyone**. Copy the Web app URL (it ends in `/exec`).
4. **Configure the page.** Copy `config.example.js` to `config.js`, paste in the URL, and set your title, names and colours.
5. **Host it** over https and open it on your phone. On iPhone: Share → *Add to Home Screen*.

Step-by-step instructions with screenshots-in-words for each prompt are in **[docs/setup.md](docs/setup.md)**.

To try it on your computer first:

```sh
python3 -m http.server 8080    # then open http://localhost:8080
```

## Configuration

Everything lives in `config.js` (copied from [`config.example.js`](config.example.js)):

| Option | Default | What it does |
| --- | --- | --- |
| `scriptUrl` | *(required)* | Your Apps Script web app URL, ending in `/exec`. |
| `accessKey` | `""` | Optional shared key; see [docs/security.md](docs/security.md). |
| `title` | `"Shared Schedule"` | Heading and browser-tab title. |
| `shortTitle` | `"Schedule"` | Label under the Home Screen icon. For iOS the `apple-mobile-web-app-title` tag in `index.html` is the reliable place to change it. |
| `people` | *(required)* | List of `{ name, color }`. Colours are hex (`#2563eb`). |
| `shared` | `{ name: "Both", color: "#16a34a" }` | An extra choice for events involving everyone. `null` removes it. |
| `timeStepMinutes` | `15` | Granularity of the time pickers: 1, 5, 10, 15, 20, 30 or 60. |
| `showPastByDefault` | `false` | Start with past events visible. |
| `locale` | phone's setting | e.g. `"en-GB"` to force date/time formatting. |

Renaming a person later does **not** rewrite old events. They keep the old name (shown in grey) until you edit them.

## Hosting

Upload `index.html`, `config.js`, `src/` and `icons/` to any static host: Hostinger, Netlify, Cloudflare Pages, Vercel, an S3 bucket, a Raspberry Pi. The page must be served over **https** (or `localhost`).

> **GitHub Pages note.** `config.js` is git-ignored on purpose, so Pages built from your repo will *not* have it. If you force it in, your Apps Script URL becomes public to anyone who finds the site. Read [docs/security.md](docs/security.md) before deciding.

## Updating the backend

If you edit `Code.gs`, changes only go live after you publish a new version: *Deploy → Manage deployments → ✏️ → Version: New version → Deploy*. Doing it this way keeps the **same URL**. Choosing *New deployment* instead creates a different URL, which you would then need to put in `config.js`.

## Security in one paragraph

The Apps Script URL works like a password: anyone who has it can read, add, edit and delete your events, because the app has no login. Keep it out of GitHub (that's what `config.js` being git-ignored is for), don't post screenshots of it, and see [docs/security.md](docs/security.md) for how to rotate it and for stronger options. Don't store anything in here you'd be unhappy to see leaked.

## Troubleshooting

"Failed to load", dates that show `NaN`, times that jump around, a Home Screen name that won't change: see **[docs/troubleshooting.md](docs/troubleshooting.md)**.

## Limitations

- No login or per-person permissions: everyone with the link can edit everything.
- No recurring events, reminders or calendar (`.ics`) export. It's a list, not a calendar.
- Changes from another phone appear when you reopen/refocus the app, not instantly.
- Apps Script is subject to Google's quotas and can be slow on the first request after idle (a second or two). Personal use stays far below the limits.

## Development

```sh
npm test            # unit tests for the logic + tests for Code.gs against an in-memory fake of Sheets
npm install && npx playwright install chromium
npm run test:e2e    # drives the real page in a headless browser against the real Code.gs logic
npm run check       # syntax check
node tests/screenshot.mjs   # regenerates docs/*.png with demo data
```

```
index.html            the page
src/lib.js            pure logic (dates, filtering, validation, config) - unit tested
src/app.js            DOM + network
src/styles.css
config.example.js     copy to config.js
apps-script/Code.gs   the backend
icons/                Home Screen icon (180x180 PNG)
tests/                unit, backend and browser tests
docs/                 setup, troubleshooting, security
```

Contributions are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md).

## License

[MIT](LICENSE)
