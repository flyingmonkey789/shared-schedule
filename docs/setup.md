# Setup, step by step

Plan on about 10 minutes. You will end up with: a Google Sheet, a small script attached to it, a web address for that script, and the page hosted somewhere.

## 1. Create the Google Sheet

1. Go to [sheets.google.com](https://sheets.google.com) and create a **blank spreadsheet**. Name it whatever you like ("Our Schedule").
2. Leave it empty. The script creates a tab called **Events** with the right columns the first time it runs.

## 2. Add the backend script

1. In the sheet: **Extensions → Apps Script**. A new browser tab opens with a file called `Code.gs`.
2. Select everything in that file, delete it, and paste in the contents of [`apps-script/Code.gs`](../apps-script/Code.gs) from this repo.
3. Click the **Save** icon.
4. In the toolbar's function dropdown choose **`setup`**, then click **Run**.
5. Google asks you to authorize the script. Click **Review permissions**, choose your account, then:
   - You will see **"Google hasn't verified this app"**. That is normal: you wrote (well, pasted) this script yourself and it is only ever run by you.
   - Click **Advanced → Go to *project name* (unsafe) → Allow**.
6. Switch back to the sheet. There is now an **Events** tab with a header row.

> The script must be opened *from the sheet* (Extensions → Apps Script). A script created separately at script.google.com is not attached to your sheet and will fail with "not attached to a spreadsheet".

## 3. Deploy it as a web app

1. In Apps Script: **Deploy → New deployment**.
2. Click the gear next to "Select type" and choose **Web app**.
3. Fill in:
   - **Description:** anything, e.g. `v1`
   - **Execute as:** **Me**
   - **Who has access:** **Anyone**
4. Click **Deploy** and copy the **Web app URL**. It looks like `https://script.google.com/macros/s/AKfy…/exec`.

"Anyone" means *anyone who has the URL* can call it, not that it's listed anywhere. The page can't talk to the script without it. Please read [security.md](security.md) so you understand the trade-off.

Quick check: paste the URL into a browser address bar and add `?action=list` on the end. You should see `{"ok":true,"events":[]}`.

## 4. Configure the page

```sh
cp config.example.js config.js
```

Open `config.js` and set at least:

```js
scriptUrl: "https://script.google.com/macros/s/AKfy…/exec",
people: [
  { name: "Alex", color: "#2563eb" },
  { name: "Sam",  color: "#7c3aed" }
],
```

All other options are explained in the README. Don't commit `config.js`. It's already in `.gitignore`.

## 5. Host it

Upload `index.html`, `config.js`, the `src` folder and the `icons` folder, keeping the same layout, to any static host over https.

- **Hostinger:** hPanel → Files → File Manager → `public_html` → upload. Put everything in a subfolder (e.g. `public_html/schedule`) if the domain has another site.
- **Netlify:** drag the project folder onto [app.netlify.com/drop](https://app.netlify.com/drop).
- **Cloudflare Pages / Vercel:** create a project from the folder (not from your public Git repo, or `config.js` won't be there).

Open the address on your phone. If you see a "finish setup" card instead of the app, `config.js` is missing or still has the placeholder URL.

## 6. Put it on your Home Screen

- **iPhone/iPad (Safari):** Share → **Add to Home Screen**.
- **Android (Chrome):** ⋮ → **Add to Home screen** / **Install app**.

Share the page address with whoever else should use it. They don't need a Google account.

## Changing things later

| I want to… | Do this |
| --- | --- |
| Change names, colours, title | Edit `config.js`, re-upload it. |
| Change the Home Screen icon | Replace `icons/apple-touch-icon.png` with a 180×180 PNG, re-upload, then remove and re-add the Home Screen shortcut. |
| Change the backend code | Edit in Apps Script, then **Deploy → Manage deployments → ✏️ → New version → Deploy**. The URL stays the same. |
| See or fix the raw data | Open the sheet's **Events** tab. Keep the header row and keep the columns as plain text. |
| Back up | **File → Download → CSV** in the sheet, or rely on *File → Version history*. |
