// End-to-end browser tests. Run: npm run test:e2e   (needs `npm i` for Playwright, or a global install)
import assert from 'node:assert/strict';
import { startServer, mockGoogle, loadGas, chromium, seed, today, addDays } from './harness.mjs';

const server = await startServer();
const browser = await chromium.launch();
const results = [];

async function scenario(name, fn, { config, gas = loadGas(), behaviour } = {}) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
  const page = await context.newPage();
  const problems = [];
  page.on('pageerror', (e) => problems.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) problems.push('console: ' + m.text()); });
  if (config !== undefined) server.state.config = config;
  const calls = await mockGoogle(page, gas, behaviour);
  try {
    await fn({ page, gas, calls, url: server.url });
    assert.deepEqual(problems, [], 'unexpected browser errors');
    results.push([name, true]);
    console.log('  ok  ' + name);
  } catch (err) {
    results.push([name, false]);
    console.log('  FAIL ' + name + '\n       ' + String(err.message).split('\n').join('\n       '));
    await page.screenshot({ path: 'test-results-' + results.length + '.png' }).catch(() => {});
  } finally {
    server.state.config = (await import('./harness.mjs')).baseConfig();
    await context.close();
  }
}

const cards = (page) => page.locator('.event-card');
const titles = (page) => page.locator('.event-card .event-title').allTextContents();
const fillEvent = async (page, f) => {
  if (f.title !== undefined) await page.fill('#addTitle', f.title);
  if (f.person) await page.click(`#addPerson .person-btn[data-name="${f.person}"]`);
  if (f.date) await page.fill('#addDate', f.date);
  if (f.endDate) await page.fill('#addEndDate', f.endDate);
  if (f.allDay) await page.check('#addAllDay');
  if (f.start) await page.fill('#addStart', f.start);
  if (f.end) await page.fill('#addEnd', f.end);
  if (f.desc) await page.fill('#addDesc', f.desc);
};
const openCreate = (page) => page.click('#createToggle');

console.log('Shared Schedule e2e');

await scenario('shows a setup screen when config.js is missing', async ({ page, url }) => {
  await page.goto(url);
  await page.waitForSelector('#setupScreen:not([hidden])');
  assert.match(await page.textContent('#setupScreen'), /config\.js/);
  assert.equal(await page.isHidden('#createPanel'), true);
}, { config: null });

await scenario('shows a setup screen when the URL is still the placeholder', async ({ page, url }) => {
  await page.goto(url);
  await page.waitForSelector('#setupScreen:not([hidden])');
  assert.match(await page.textContent('#setupScreen'), /scriptUrl is not set/);
}, { config: 'window.SCHEDULE_CONFIG={scriptUrl:"PASTE_YOUR_APPS_SCRIPT_WEB_APP_URL_HERE",people:[{name:"A",color:"#111"}]};' });

await scenario('applies title, people and colours from config', async ({ page, url }) => {
  await page.goto(url);
  await page.waitForSelector('.state-msg');
  assert.equal(await page.title(), 'Alex & Sam\u2019s Schedule');
  assert.equal(await page.textContent('#appTitle'), 'Alex & Sam\u2019s Schedule');
  assert.equal(await page.getAttribute('meta[name="apple-mobile-web-app-title"]', 'content'), 'A&S');
  await openCreate(page);
  assert.deepEqual(await page.locator('#addPerson .person-btn').allTextContents(), ['Alex', 'Sam', 'Both']);
  assert.equal(await page.locator('#addPerson .person-btn.active').textContent(), 'Alex');
  const samColor = await page.locator('#addPerson .person-btn[data-name="Sam"]').evaluate((el) => el.style.getPropertyValue('--p'));
  assert.equal(samColor, '#7c3aed');
  assert.match(await page.textContent('#eventsList'), /Nothing scheduled yet/);
  assert.equal(await page.getAttribute('#addStart', 'step'), '900');
});

await scenario('ships with no deployment URL baked into the page files', async ({ page, url }) => {
  const html = await (await page.request.get(url)).text();
  for (const f of ['src/app.js', 'src/lib.js', 'src/styles.css']) {
    const body = await (await page.request.get(url + f)).text();
    assert.doesNotMatch(body + html, /AKfycb|macros\/s\/[A-Za-z0-9_-]{20,}/, f);
  }
});

await scenario('creates events and stores clean strings in the sheet', async ({ page, gas, calls, url }) => {
  await page.goto(url);
  await openCreate(page);
  await fillEvent(page, { title: 'Dentist', person: 'Sam', date: addDays(3), start: '18:30', end: '19:30', desc: 'Bring forms' });
  await page.click('#addSubmit');
  await page.waitForSelector('.event-card');
  assert.deepEqual(await titles(page), ['Dentist']);
  const card = cards(page).first();
  assert.match(await card.textContent(), /6:30\sPM\s\u2013\s7:30\sPM/);
  assert.match(await card.textContent(), /Sam/);
  assert.equal(await page.locator('#createBody').evaluate((el) => el.classList.contains('open')), false, 'form collapses after save');
  assert.equal(await page.inputValue('#addTitle'), '');
  const post = calls.find((c) => c.action === 'add');
  assert.equal(post.method, 'POST');
  assert.equal(post.contentType.includes('application/json'), false, 'must not send a JSON content-type (would trigger a CORS preflight)');
  const [row] = gas.call('GET', { action: 'list' }).events;
  assert.equal(row.startTime, '18:30');
  assert.equal(row.person, 'Sam');

  await openCreate(page);
  await fillEvent(page, { title: 'Trip', person: 'Both', date: addDays(10), endDate: addDays(13), allDay: true });
  assert.equal(await page.isHidden('#addTimes'), true);
  await page.click('#addSubmit');
  await page.waitForFunction(() => document.querySelectorAll('.event-card').length === 2);
  const trip = cards(page).nth(1);
  assert.match(await trip.textContent(), /All day/);
  assert.match(await trip.locator('.pill').first().textContent(), /\u2013/);
});

await scenario('validates the form without calling the backend', async ({ page, calls, url }) => {
  await page.goto(url);
  await page.waitForSelector('.state-msg');
  await openCreate(page);
  await page.click('#addSubmit');
  assert.match(await page.textContent('#addError'), /title/i);
  await fillEvent(page, { title: 'x', date: addDays(1), endDate: addDays(0) });
  await page.click('#addSubmit');
  assert.match(await page.textContent('#addError'), /before/i);
  assert.equal(calls.filter((c) => c.action === 'add').length, 0);
});

await scenario('detail, edit and delete flow', async ({ page, gas, url }) => {
  seed(gas, [{ title: 'Lunch', date: addDays(2), startTime: '12:00', endTime: '13:00', description: 'With Pat\nBring cash', person: 'Alex' }]);
  await page.goto(url);
  await cards(page).first().click();
  assert.match(await page.textContent('#detailMeta'), /Alex/);
  assert.equal(await page.textContent('#detailDesc'), 'With Pat\nBring cash');
  await page.click('#detailEdit');
  assert.equal(await page.inputValue('#editTitle'), 'Lunch');
  assert.equal(await page.inputValue('#editStart'), '12:00');
  assert.equal(await page.locator('#editPerson .person-btn.active').textContent(), 'Alex');
  await page.fill('#editTitle', 'Late lunch');
  await page.click('#editPerson .person-btn[data-name="Both"]');
  await page.check('#editAllDay');
  await page.click('#editSubmit');
  await page.waitForFunction(() => document.querySelector('.event-title')?.textContent === 'Late lunch');
  const row = gas.call('GET', { action: 'list' }).events[0];
  assert.equal(row.person, 'Both');
  assert.equal(row.allDay, 'true');
  assert.equal(row.startTime, '');
  await cards(page).first().click();
  await page.click('#detailDelete');
  assert.match(await page.textContent('#confirmModal'), /permanently/);
  await page.click('#confirmYes');
  await page.waitForSelector('.state-msg');
  assert.equal(gas.call('GET', { action: 'list' }).events.length, 0);
});

await scenario('Escape closes a modal and cancel keeps the event', async ({ page, gas, url }) => {
  seed(gas, [{ title: 'Keep me', date: addDays(1) }]);
  await page.goto(url);
  await cards(page).first().click();
  assert.equal(await page.locator('#detailModal').evaluate((e) => e.classList.contains('open')), true);
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('#detailModal').evaluate((e) => e.classList.contains('open')), false);
  await cards(page).first().click();
  await page.click('#detailDelete');
  await page.click('#confirmModal [data-close]');
  assert.equal(gas.call('GET', { action: 'list' }).events.length, 1);
});

await scenario('past events are hidden until revealed; multi-day events stay until they end', async ({ page, gas, url }) => {
  seed(gas, [
    { title: 'Old', date: addDays(-5) },
    { title: 'Ends today', date: addDays(-3), endDate: today() },
    { title: 'Ended yesterday', date: addDays(-3), endDate: addDays(-1) },
    { title: 'Later', date: addDays(4) }
  ]);
  await page.goto(url);
  await page.waitForSelector('.event-card');
  assert.deepEqual(await titles(page), ['Ends today', 'Later']);
  assert.equal(await page.textContent('#listLabel'), 'Upcoming');
  await page.click('#pastToggle');
  assert.deepEqual(await titles(page), ['Old', 'Ended yesterday', 'Ends today', 'Later']);
  assert.equal(await page.locator('.event-card.past').count(), 2);
  assert.equal(await page.textContent('#pastToggle'), 'Hide past');
  assert.equal(await page.textContent('#listLabel'), 'All events');
});

await scenario('everything past: friendly message instead of a blank list', async ({ page, gas, url }) => {
  seed(gas, [{ title: 'Old', date: addDays(-5) }]);
  await page.goto(url);
  assert.match(await page.textContent('#eventsList'), /No upcoming events/);
});

await scenario('filters by person and month, with a dot and clear-all', async ({ page, gas, url }) => {
  const d = new Date(); d.setMonth(d.getMonth() + 2); d.setDate(15);
  const farAway = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-15`;
  seed(gas, [
    { title: 'A1', date: addDays(1), person: 'Alex' },
    { title: 'S1', date: addDays(2), person: 'Sam' },
    { title: 'B1', date: addDays(3), person: 'Both' },
    { title: 'Far', date: farAway, person: 'Alex' }
  ]);
  await page.goto(url);
  await page.waitForSelector('.event-card');
  assert.equal(await page.isHidden('#filterDot'), true);
  await page.click('#filterToggle');
  await page.click('#personFilters [data-person="Sam"]');
  assert.ok(!(await titles(page)).includes('S1'));
  assert.equal(await page.isVisible('#filterDot'), true);
  assert.match(await page.textContent('#countBadge'), /\//);
  const monthChips = page.locator('#monthFilters .filter-chip');
  assert.ok((await monthChips.count()) >= 2);
  await monthChips.last().click();
  assert.ok(!(await titles(page)).includes('Far'));
  await page.click('#clearFilters');
  assert.deepEqual((await titles(page)).sort(), ['A1', 'B1', 'Far', 'S1']);
  assert.equal(await page.isHidden('#filterDot'), true);
});

await scenario('untrusted text is never executed as HTML', async ({ page, gas, url }) => {
  seed(gas, [
    { title: '<img src=x onerror="window.__pwned=1">', description: '<script>window.__pwned=2</script>', date: addDays(1), person: 'Alex' },
    { title: 'Odd person', date: addDays(2), person: '"><b id=boom>x</b>' }
  ]);
  await page.goto(url);
  await page.waitForSelector('.event-card');
  assert.equal(await page.evaluate(() => window.__pwned), undefined);
  assert.equal(await page.locator('#boom').count(), 0);
  assert.equal(await page.locator('.event-title img').count(), 0);
  await page.click('#filterToggle');
  assert.equal(await page.locator('#personFilters [data-person]').count(), 4, 'unknown person from data gets its own neutral chip');
  await cards(page).first().click();
  assert.match(await page.textContent('#detailTitle'), /<img/);
});

await scenario('surfaces backend problems and recovers on retry', async ({ page, gas, url }) => {
  const behaviour = { mode: 'html' };
  await page.unrouteAll();
  await mockGoogle(page, gas, behaviour);
  await page.goto(url);
  await page.waitForSelector('#retryLoad');
  assert.match(await page.textContent('#eventsList'), /Failed to load/);
  behaviour.mode = 'offline';
  await page.click('#retryLoad');
  await page.waitForSelector('#retryLoad');
  seed(gas, [{ title: 'Back online', date: addDays(1) }]);
  behaviour.mode = 'ok';
  await page.click('#retryLoad');
  await page.waitForSelector('.event-card');
  assert.deepEqual(await titles(page), ['Back online']);
});

await scenario('a failed save keeps the form filled and shows why', async ({ page, gas, url }) => {
  const behaviour = { mode: 'ok' };
  await page.unrouteAll();
  await mockGoogle(page, gas, behaviour);
  await page.goto(url);
  await openCreate(page);
  await fillEvent(page, { title: 'Important', date: addDays(1) });
  behaviour.mode = 'offline';
  await page.click('#addSubmit');
  await page.waitForFunction(() => !document.getElementById('addError').hidden);
  assert.equal(await page.inputValue('#addTitle'), 'Important');
  assert.equal(await page.isEnabled('#addSubmit'), true);
  behaviour.mode = 'ok';
  await page.click('#addSubmit');
  await page.waitForSelector('.event-card');
});

await scenario('remembers the last person chosen on this device', async ({ page, url }) => {
  await page.goto(url);
  await openCreate(page);
  await page.click('#addPerson .person-btn[data-name="Sam"]');
  await page.reload();
  await openCreate(page);
  assert.equal(await page.locator('#addPerson .person-btn.active').textContent(), 'Sam');
});

await scenario('supports more people, no shared option, and custom time steps', async ({ page, url }) => {
  await page.goto(url);
  await page.waitForSelector('.state-msg');
  await openCreate(page);
  assert.deepEqual(await page.locator('#addPerson .person-btn').allTextContents(), ['Ann', 'Bo', 'Cy', 'Di']);
  assert.equal(await page.getAttribute('#addStart', 'step'), '1800');
}, { config: `window.SCHEDULE_CONFIG={scriptUrl:"${'https://script.google.com/macros/s/FAKE_DEPLOYMENT_ID/exec'}",timeStepMinutes:30,shared:null,people:[{name:"Ann",color:"#e11d48"},{name:"Bo",color:"#0891b2"},{name:"Cy",color:"#ca8a04"},{name:"Di",color:"#475569"}]};` });

await scenario('layout: no horizontal scroll at 320px wide, even with long text', async ({ page, gas, url }) => {
  seed(gas, [{ title: 'A'.repeat(120), description: 'word '.repeat(80), date: addDays(1) }]);
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto(url);
  await page.waitForSelector('.event-card');
  await openCreate(page);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  assert.equal(overflow, 0);
});

await browser.close();
await server.close();
const failed = results.filter(([, ok]) => !ok).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
