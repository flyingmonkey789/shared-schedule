const test = require('node:test');
const assert = require('node:assert/strict');
const L = require('../src/lib.js');

const ev = (o) => L.normalizeEvent(Object.assign({ id: '1', title: 't', date: '2026-06-18' }, o));

test('normalizeDate handles Sheets quirks without timezone shifts', () => {
  assert.equal(L.normalizeDate('2026-06-18'), '2026-06-18');
  assert.equal(L.normalizeDate('2026-06-18T04:00:00.000Z'), '2026-06-18');
  assert.equal(L.normalizeDate('2026-06-18T23:59:00-07:00'), '2026-06-18');
  assert.equal(L.normalizeDate(''), '');
  assert.equal(L.normalizeDate(null), '');
  assert.equal(L.normalizeDate('2026-02-31'), '');
  assert.equal(L.normalizeDate('garbage'), '');
  assert.equal(L.normalizeDate(new Date(2026, 5, 18, 23, 30)), '2026-06-18');
});

test('todayISO uses local time, not UTC', () => {
  // 11:30pm local on June 18 is already June 19 in UTC for US zones.
  assert.equal(L.todayISO(new Date(2026, 5, 18, 23, 30)), '2026-06-18');
  assert.equal(L.todayISO(new Date(2026, 0, 1, 0, 5)), '2026-01-01');
});

test('normalizeTime', () => {
  assert.equal(L.normalizeTime('9:05'), '09:05');
  assert.equal(L.normalizeTime('18:30:00'), '18:30');
  assert.equal(L.normalizeTime('24:00'), '');
  assert.equal(L.normalizeTime('6:30 PM'), '');
  assert.equal(L.normalizeTime(undefined), '');
});

test('normalizeEvent coerces backend values', () => {
  const e = L.normalizeEvent({ id: 5, title: null, date: '2026-06-18T04:00:00.000Z', endDate: '', allDay: 'TRUE', startTime: '10:00', person: '' }, { defaultPerson: 'Both' });
  assert.equal(e.id, '5');
  assert.equal(e.title, '');
  assert.equal(e.endDate, '2026-06-18');
  assert.equal(e.allDay, true);
  assert.equal(e.startTime, '');   // all-day drops times
  assert.equal(e.person, 'Both');
  assert.equal(ev({ endDate: '2026-06-10' }).endDate, '2026-06-18'); // end before start is clamped
});

test('compareEvents orders by date, all-day first, then time', () => {
  const list = [
    ev({ id: 'c', date: '2026-06-19' }),
    ev({ id: 'b', startTime: '14:00' }),
    ev({ id: 'a', allDay: true }),
    ev({ id: 'd', startTime: '09:00' })
  ].sort(L.compareEvents).map((e) => e.id);
  assert.deepEqual(list, ['a', 'd', 'b', 'c']);
});

test('isPast: multi-day events stay until their last day is over', () => {
  const e = ev({ date: '2026-06-10', endDate: '2026-06-20' });
  assert.equal(L.isPast(e, '2026-06-15'), false);
  assert.equal(L.isPast(e, '2026-06-20'), false);
  assert.equal(L.isPast(e, '2026-06-21'), true);
});

test('monthsSpanned covers every month an event touches', () => {
  assert.deepEqual(L.monthsSpanned(ev({ date: '2026-11-28', endDate: '2027-02-02' })), ['2026-11', '2026-12', '2027-01', '2027-02']);
  assert.deepEqual(L.monthsSpanned(ev({})), ['2026-06']);
  assert.ok(L.monthsSpanned(ev({ date: '2000-01-01', endDate: '2999-01-01' })).length <= 60);
});

test('chip filters work by deselection, so new months/people start visible', () => {
  const events = [
    ev({ id: '1', person: 'Alex' }),
    ev({ id: '2', person: 'Sam', date: '2026-07-04' }),
    ev({ id: '3', person: 'Both', date: '2026-06-30', endDate: '2026-07-02' })
  ];
  const ids = (o) => L.applyChipFilters(events, o).map((e) => e.id);
  assert.deepEqual(ids({}), ['1', '2', '3']);
  assert.deepEqual(ids({ deselectedPeople: new Set(['sam']) }), ['1', '3']);
  assert.deepEqual(ids({ deselectedMonths: new Set(['2026-06']) }), ['2', '3']); // '3' also touches July
  assert.deepEqual(ids({ deselectedMonths: new Set(['2026-06', '2026-07']) }), []);
});

test('describeWhen', () => {
  const w = L.describeWhen(ev({ date: '2026-06-18', endDate: '2026-06-20', allDay: true }), 'en-US');
  assert.equal(w.dateShort, 'Jun 18 \u2013 Jun 20');
  assert.equal(w.time, 'All day');
  const t = L.describeWhen(ev({ startTime: '18:30', endTime: '20:00' }), 'en-US');
  assert.match(t.time, /6:30\sPM\s\u2013\s8:00\sPM/);
  assert.equal(L.describeWhen(ev({ startTime: '09:00' }), 'en-US').time.replace(/\s/g, ' '), '9:00 AM');
});

test('esc neutralises markup and attribute breakouts', () => {
  assert.equal(L.esc('<img src=x onerror="a()">\'&'), '&lt;img src=x onerror=&quot;a()&quot;&gt;&#39;&amp;');
});

test('colorTokens falls back to grey for bad input and never returns unsafe text', () => {
  assert.equal(L.colorTokens('red; background:url(x)').color, '#6e6e7a');
  assert.equal(L.colorTokens('#2563eb').color, '#2563eb');
  const t = L.colorTokens('#fff');
  assert.match(t.soft, /^rgba\(255,255,255,0\.12\)$/);
  assert.match(t.ink, /^#[0-9a-f]{6}$/);
});

test('resolveConfig: valid, missing, and placeholder configs', () => {
  const ok = L.resolveConfig({ scriptUrl: 'https://script.google.com/macros/s/x/exec', people: [{ name: 'A', color: '#111111' }] });
  assert.deepEqual(ok.problems, []);
  assert.equal(ok.config.shared.name, 'Both');
  assert.equal(ok.config.timeStepMinutes, 15);

  assert.ok(L.resolveConfig(undefined).problems.length);
  assert.ok(L.resolveConfig({ scriptUrl: 'PASTE_YOUR_APPS_SCRIPT_WEB_APP_URL_HERE', people: [{ name: 'A' }] }).problems.some((p) => /scriptUrl/.test(p)));
  assert.ok(L.resolveConfig({ scriptUrl: 'http://insecure', people: [{ name: 'A' }] }).problems.some((p) => /https/.test(p)));
  assert.ok(L.resolveConfig({ scriptUrl: 'https://x', people: [] }).problems.some((p) => /person/.test(p)));
});

test('resolveConfig: people are cleaned, deduped; shared can be disabled or clash', () => {
  const r = L.resolveConfig({
    scriptUrl: 'https://x',
    people: [{ name: ' Ann ', color: '#abc' }, { name: 'ann', color: '#def' }, { name: '' }, { name: 'Bo', color: 'nope' }],
    shared: null,
    timeStepMinutes: 7
  });
  assert.deepEqual(r.config.people.map((p) => p.name), ['Ann', 'Bo']);
  assert.equal(r.config.people[1].color, '#6e6e7a');
  assert.equal(r.config.shared, null);
  assert.equal(r.config.timeStepMinutes, 15);
  assert.ok(r.warnings.length >= 3);
  const clash = L.resolveConfig({ scriptUrl: 'https://x', people: [{ name: 'Both', color: '#111' }] });
  assert.equal(clash.config.shared, null);
});

test('validateEventInput', () => {
  const good = { title: 'Dentist', date: '2026-06-18', startTime: '09:00', endTime: '10:00' };
  assert.equal(L.validateEventInput(good), '');
  assert.match(L.validateEventInput({ ...good, title: '  ' }), /title/i);
  assert.match(L.validateEventInput({ ...good, date: '' }), /start date/i);
  assert.match(L.validateEventInput({ ...good, endDate: '2026-06-01' }), /before/i);
  assert.match(L.validateEventInput({ ...good, endTime: '08:00' }), /end time/i);
  // overnight across two dates is fine
  assert.equal(L.validateEventInput({ ...good, endDate: '2026-06-19', endTime: '08:00' }), '');
  // all-day ignores bad times
  assert.equal(L.validateEventInput({ ...good, allDay: true, endTime: '08:00' }), '');
});

test('buildPayload', () => {
  const p = L.buildPayload({ title: ' Hi ', date: '2026-06-18', endDate: '', allDay: true, startTime: '09:00', endTime: '10:00', description: ' x ', person: 'Alex' });
  assert.deepEqual(p, { title: 'Hi', date: '2026-06-18', endDate: '2026-06-18', allDay: true, startTime: '', endTime: '', description: 'x', person: 'Alex' });
});
