# Troubleshooting

Open the app's address in a normal browser tab first; most problems are easier to see there than from the Home Screen icon.

## "Failed to load. Check connection."

The page couldn't get a valid answer from your Apps Script URL. Work down this list.

1. **Test the URL directly.** Paste your `scriptUrl` into a browser and add `?action=list`.
   - `{"ok":true,"events":[…]}` → the backend is fine. Check that the `scriptUrl` in your *uploaded* `config.js` is identical, and try a hard refresh.
   - **"Sorry, unable to open the file at this time"** → that deployment no longer exists or was changed. In Apps Script open **Deploy → Manage deployments**. If there's no active Web app deployment, create one (**New deployment**), then put the *new* URL in `config.js` and re-upload it. This has happened in real use; it is not always possible to tell why.
   - A **Google sign-in page** → *Who has access* isn't **Anyone**. Edit the deployment and fix it.
   - A page saying **authorization is required** → run the `setup` function once from the Apps Script editor and approve the prompts (see [setup.md](setup.md) step 2).
   - `{"ok":false,"error":"Unauthorized"}` → you set an `ACCESS_KEY` script property but `accessKey` in `config.js` doesn't match.
2. **Check the URL ends in `/exec`.** URLs ending in `/dev` are test URLs that only work for the script's owner.
3. **You edited `Code.gs` but nothing changed.** Saving isn't deploying. Use **Manage deployments → ✏️ → New version → Deploy**.
4. **Other error text.** The page shows the backend's own message when it sends one (for example *Missing column "person"*).

## I just see a "finish setup" card

`config.js` is missing (not uploaded, or in the wrong folder), or `scriptUrl` still contains the `PASTE_…` placeholder, or `people` is empty. The card lists what it found.

## Dates show "NaN" or times change after saving

This used to be caused by Google Sheets auto-converting text like `2026-06-18` or `18:30` into real dates and times. `Code.gs` stores those columns as plain text to prevent it. If you see it anyway:

- You're running an older copy of the script. Re-paste the latest `Code.gs` and publish a new version.
- You pasted or typed values into the sheet by hand. That's fine for the dates (the script converts them back), but the safest approach is to select the data columns → **Format → Number → Plain text** first.

## `Missing column "…"` error

Someone renamed or deleted a header in row 1 of the **Events** tab. The required headers are:
`id, title, date, startTime, endTime, description, allDay, endDate, person`. Column *order* doesn't matter and extra columns are ignored.

## Two people saved at the same time

The script takes a lock around every write, so both saves land. The second person's list refreshes after their save; the first person will see it next time they open or refocus the app.

## Event shows in grey with an unfamiliar name

Its `person` value isn't in `config.js` any more (renamed or removed). Edit the event and pick someone from the current list, or add the old name back to `people`.

## The Home Screen name or icon didn't change

iOS reads both when you add the shortcut. Delete the shortcut and add it again. The name comes from `apple-mobile-web-app-title` in `index.html`; the icon is `icons/apple-touch-icon.png` (must be PNG; SVG icons are ignored by Safari).

## Typing in a field zooms the page (iPhone)

That happens when a field's font size is under 16px. The stylesheet already uses 16px; if you customised it, keep that.

## Still stuck?

Open an issue with: what you see, what the `?action=list` test shows (remove any event text you don't want to share), and your browser. **Never include your Apps Script URL.**
