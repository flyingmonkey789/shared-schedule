# Contributing

Thanks for helping out. The project is deliberately small: static HTML/CSS/JS plus one Apps Script file, no build step, no runtime dependencies. Changes that keep it that way are easiest to accept.

## Setup

```sh
git clone <your fork>
cd shared-schedule
npm install                       # only needed for the browser tests
npx playwright install chromium
```

## Before opening a pull request

```sh
npm test            # logic + Code.gs tests
npm run check       # syntax
npm run test:e2e    # headless browser tests
```

- Put logic that doesn't need the DOM in `src/lib.js` and add a test in `tests/lib.test.js`.
- Backend changes go in `apps-script/Code.gs`; the tests in `tests/code-gs.test.js` run it against an in-memory fake of Sheets (`tests/gas-mock.js`). If you fix a Sheets quirk, teach the fake to reproduce it first so the test fails without your fix.
- Escape anything user-supplied with `ScheduleLib.esc` before putting it in `innerHTML`.
- **Never commit a real Apps Script URL or a `config.js`.** CI greps for the former.
- Keep the UI usable at 320px wide, with 16px form fields (smaller makes iOS zoom).

## Ideas that would be welcome

Recurring events, `.ics` export, dark mode, translations of the few UI strings, an optional read-only view.
