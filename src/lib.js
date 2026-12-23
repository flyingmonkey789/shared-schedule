/*!
 * Shared Schedule - pure helpers (no DOM, no network).
 *
 * Loaded as a plain <script> in the browser (window.ScheduleLib) and
 * require()d directly by the unit tests (module.exports).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ScheduleLib = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
  const TIME_RE = /^([01]?\d|2[0-3]):([0-5]\d)(?::[0-5]\d(?:\.\d+)?)?$/;
  const HEX_RE = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;
  const NEUTRAL_COLOR = '#6e6e7a';
  const MAX_MONTH_SPAN = 60; // guards against absurd date ranges
  const VALID_STEPS = [1, 5, 10, 15, 20, 30, 60];

  const pad = (n) => String(n).padStart(2, '0');

  // ---------------------------------------------------------------- dates

  /** A Date -> 'YYYY-MM-DD' using the *local* time zone. */
  function toISODate(date) {
    return date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate());
  }

  /**
   * Today's date on the device, as 'YYYY-MM-DD'.
   * Deliberately local time: `toISOString()` is UTC and flips to "tomorrow"
   * every evening in the Americas.
   */
  function todayISO(now) {
    return toISODate(now || new Date());
  }

  function isValidDate(iso) {
    const m = ISO_DATE_RE.exec(iso || '');
    if (!m) return false;
    const y = +m[1], mo = +m[2], d = +m[3];
    const dt = new Date(y, mo - 1, d);
    return dt.getFullYear() === y && dt.getMonth() === mo - 1 && dt.getDate() === d;
  }

  /**
   * Accepts 'YYYY-MM-DD', an ISO timestamp ('2026-06-18T04:00:00.000Z'),
   * a Date, or anything `new Date()` can parse. Returns 'YYYY-MM-DD' or ''.
   * Timestamps keep their calendar-date prefix untouched - no time zone maths.
   */
  function normalizeDate(value) {
    if (value === null || value === undefined) return '';
    if (value instanceof Date) return isNaN(value) ? '' : toISODate(value);
    const s = String(value).trim();
    if (!s) return '';
    const iso = /^(\d{4}-\d{2}-\d{2})(?:$|[T\s])/.exec(s);
    if (iso) return isValidDate(iso[1]) ? iso[1] : '';
    const parsed = new Date(s);
    return isNaN(parsed) ? '' : toISODate(parsed);
  }

  /** '9:05', '09:05:00' -> '09:05'. Anything else -> ''. */
  function normalizeTime(value) {
    if (value === null || value === undefined) return '';
    const m = TIME_RE.exec(String(value).trim());
    return m ? pad(m[1]) + ':' + m[2] : '';
  }

  function toBool(value) {
    return value === true || String(value).trim().toLowerCase() === 'true';
  }

  // --------------------------------------------------------------- events

  /** Coerces whatever the backend returned into a predictable shape. */
  function normalizeEvent(raw, opts) {
    const o = opts || {};
    const r = raw || {};
    const str = (v) => (v === null || v === undefined ? '' : String(v));
    const date = normalizeDate(r.date);
    let endDate = normalizeDate(r.endDate) || date;
    if (date && endDate < date) endDate = date;
    const allDay = toBool(r.allDay);
    return {
      id: str(r.id),
      title: str(r.title),
      date,
      endDate,
      allDay,
      startTime: allDay ? '' : normalizeTime(r.startTime),
      endTime: allDay ? '' : normalizeTime(r.endTime),
      description: str(r.description),
      person: str(r.person).trim() || o.defaultPerson || ''
    };
  }

  /** Date, then all-day first, then start time, then title. */
  function compareEvents(a, b) {
    if (a.date !== b.date) return a.date < b.date ? -1 : 1;
    if (a.allDay !== b.allDay) return a.allDay ? -1 : 1;
    if (a.startTime !== b.startTime) return a.startTime < b.startTime ? -1 : 1;
    return a.title.localeCompare(b.title);
  }

  /** An event is past once its *last* day is before today. */
  function isPast(event, today) {
    return (event.endDate || event.date) < today;
  }

  const monthKey = (iso) => iso.slice(0, 7);

  /** Every 'YYYY-MM' an event touches (multi-day events can span several). */
  function monthsSpanned(event) {
    const start = event.date;
    const end = event.endDate || event.date;
    if (!start) return [];
    const keys = [];
    let y = +start.slice(0, 4);
    let m = +start.slice(5, 7);
    const endKey = monthKey(end);
    for (let i = 0; i < MAX_MONTH_SPAN; i++) {
      const key = y + '-' + pad(m);
      keys.push(key);
      if (key >= endKey) break;
      m++;
      if (m > 12) { m = 1; y++; }
    }
    return keys;
  }

  /** Events visible before any chip filters: just the past/upcoming rule. */
  function visibleBase(events, opts) {
    return events.filter((e) => opts.showPast || !isPast(e, opts.today));
  }

  /** Sorted, de-duplicated month keys across the given events. */
  function availableMonths(events) {
    const set = new Set();
    events.forEach((e) => monthsSpanned(e).forEach((k) => set.add(k)));
    return Array.from(set).sort();
  }

  /**
   * Chip filters work by *deselection*: everything is shown unless its chip
   * has been switched off, so brand-new months/people appear switched on.
   */
  function applyChipFilters(events, opts) {
    const offMonths = opts.deselectedMonths || new Set();
    const offPeople = opts.deselectedPeople || new Set();
    return events.filter((e) => {
      if (offPeople.has(e.person.toLowerCase())) return false;
      const months = monthsSpanned(e);
      return months.some((k) => !offMonths.has(k));
    });
  }

  // ------------------------------------------------------------ formatting

  function parts(iso) {
    const s = normalizeDate(iso);
    if (!s) return null;
    return { y: +s.slice(0, 4), m: +s.slice(5, 7), d: +s.slice(8, 10) };
  }

  function formatDateShort(iso, locale) {
    const p = parts(iso);
    if (!p) return '';
    return new Date(p.y, p.m - 1, p.d).toLocaleDateString(locale, { month: 'short', day: 'numeric' });
  }

  function formatDateLong(iso, locale) {
    const p = parts(iso);
    if (!p) return '';
    return new Date(p.y, p.m - 1, p.d).toLocaleDateString(locale, { year: 'numeric', month: 'long', day: 'numeric' });
  }

  function formatMonth(key, locale) {
    const m = /^(\d{4})-(\d{2})$/.exec(key);
    if (!m) return key;
    return new Date(+m[1], +m[2] - 1, 1).toLocaleDateString(locale, { month: 'short', year: 'numeric' });
  }

  function formatTime(hhmm, locale) {
    const t = normalizeTime(hhmm);
    if (!t) return '';
    return new Date(2000, 0, 1, +t.slice(0, 2), +t.slice(3, 5))
      .toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit' });
  }

  /** Human labels for an event. */
  function describeWhen(event, locale) {
    const multiDay = event.endDate && event.endDate !== event.date;
    let time = '';
    if (event.allDay) time = 'All day';
    else if (event.startTime && event.endTime) time = formatTime(event.startTime, locale) + ' \u2013 ' + formatTime(event.endTime, locale);
    else if (event.startTime) time = formatTime(event.startTime, locale);
    else if (event.endTime) time = 'Until ' + formatTime(event.endTime, locale);
    return {
      dateShort: multiDay
        ? formatDateShort(event.date, locale) + ' \u2013 ' + formatDateShort(event.endDate, locale)
        : formatDateShort(event.date, locale),
      dateLong: multiDay
        ? formatDateLong(event.date, locale) + ' \u2013 ' + formatDateLong(event.endDate, locale)
        : formatDateLong(event.date, locale),
      time
    };
  }

  function esc(value) {
    return String(value)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  // ---------------------------------------------------------------- colour

  function hexToRgb(hex) {
    let h = hex.slice(1);
    if (h.length === 3) h = h.split('').map((c) => c + c).join('');
    return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
  }

  function luminance(rgb) {
    const lin = rgb.map((v) => {
      const c = v / 255;
      return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
  }

  /**
   * One hex colour -> the three tokens the stylesheet needs:
   * the colour itself, a soft tint for backgrounds, and a darker "ink"
   * for text on that tint (darkened harder for light colours).
   */
  function colorTokens(hex) {
    const safe = HEX_RE.test(hex || '') ? hex : NEUTRAL_COLOR;
    const rgb = hexToRgb(safe);
    const factor = luminance(rgb) > 0.35 ? 0.5 : 0.75;
    const ink = '#' + rgb.map((v) => Math.round(v * factor).toString(16).padStart(2, '0')).join('');
    return { color: safe, soft: 'rgba(' + rgb.join(',') + ',0.12)', ink };
  }

  // ---------------------------------------------------------------- config

  /**
   * Merges the user's config.js with defaults.
   * `problems` are blocking (the app shows a setup screen);
   * `warnings` are logged to the console and otherwise ignored.
   */
  function resolveConfig(raw) {
    const problems = [];
    const warnings = [];
    const c = raw && typeof raw === 'object' ? raw : null;

    if (!c) problems.push('config.js was not found or does not define window.SCHEDULE_CONFIG.');
    const src = c || {};

    const scriptUrl = typeof src.scriptUrl === 'string' ? src.scriptUrl.trim() : '';
    if (c) {
      if (!scriptUrl || /PASTE_|YOUR_/i.test(scriptUrl)) problems.push('scriptUrl is not set. Paste your Apps Script web app URL into config.js.');
      else if (!/^https:\/\//i.test(scriptUrl)) problems.push('scriptUrl must start with https://');
    }

    const seen = new Set();
    const people = [];
    (Array.isArray(src.people) ? src.people : []).forEach((p) => {
      const name = p && typeof p.name === 'string' ? p.name.trim().slice(0, 30) : '';
      if (!name) { warnings.push('Ignored a person with no name.'); return; }
      if (seen.has(name.toLowerCase())) { warnings.push('Ignored duplicate person "' + name + '".'); return; }
      if (!HEX_RE.test(p.color || '')) warnings.push('"' + name + '" has no valid hex colour; using grey.');
      seen.add(name.toLowerCase());
      people.push({ name, color: HEX_RE.test(p.color || '') ? p.color : NEUTRAL_COLOR });
    });

    let shared = null;
    if (src.shared !== null) {
      const s = src.shared === undefined ? { name: 'Both', color: '#16a34a' } : src.shared;
      const name = s && typeof s.name === 'string' ? s.name.trim().slice(0, 30) : '';
      if (name && !seen.has(name.toLowerCase())) {
        shared = { name, color: HEX_RE.test(s.color || '') ? s.color : NEUTRAL_COLOR };
      } else if (name) {
        warnings.push('"shared" duplicates a person name; ignored.');
      }
    }

    if (c && people.length === 0) problems.push('Add at least one person to "people" in config.js.');

    const step = VALID_STEPS.indexOf(src.timeStepMinutes) !== -1 ? src.timeStepMinutes : 15;

    return {
      config: {
        scriptUrl,
        accessKey: typeof src.accessKey === 'string' ? src.accessKey : '',
        title: typeof src.title === 'string' && src.title.trim() ? src.title.trim() : 'Shared Schedule',
        shortTitle: typeof src.shortTitle === 'string' && src.shortTitle.trim() ? src.shortTitle.trim() : 'Schedule',
        people,
        shared,
        timeStepMinutes: step,
        showPastByDefault: src.showPastByDefault === true,
        locale: typeof src.locale === 'string' && src.locale ? src.locale : undefined
      },
      problems,
      warnings
    };
  }

  // ------------------------------------------------------------ validation

  /** Returns an error message, or '' when the input is acceptable. */
  function validateEventInput(input) {
    const title = (input.title || '').trim();
    if (!title) return 'Give the event a title.';
    if (title.length > 200) return 'The title is too long (200 characters max).';
    if (!isValidDate(input.date)) return 'Pick a start date.';
    if (input.endDate && !isValidDate(input.endDate)) return 'The end date is not valid.';
    const endDate = input.endDate || input.date;
    if (endDate < input.date) return 'The end date is before the start date.';
    if ((input.description || '').length > 2000) return 'The notes are too long (2000 characters max).';
    if (!input.allDay) {
      if (input.startTime && !normalizeTime(input.startTime)) return 'The start time is not valid.';
      if (input.endTime && !normalizeTime(input.endTime)) return 'The end time is not valid.';
      if (input.startTime && input.endTime && endDate === input.date && input.endTime <= input.startTime) {
        return 'The end time must be after the start time. For overnight events, set an end date.';
      }
    }
    return '';
  }

  /** Form values -> the JSON body the backend expects. */
  function buildPayload(input) {
    const allDay = !!input.allDay;
    return {
      title: input.title.trim(),
      date: input.date,
      endDate: input.endDate || input.date,
      allDay,
      startTime: allDay ? '' : input.startTime || '',
      endTime: allDay ? '' : input.endTime || '',
      description: (input.description || '').trim(),
      person: input.person || ''
    };
  }

  return {
    toISODate, todayISO, isValidDate, normalizeDate, normalizeTime,
    normalizeEvent, compareEvents, isPast, monthKey, monthsSpanned,
    visibleBase, availableMonths, applyChipFilters,
    formatDateShort, formatDateLong, formatMonth, formatTime, describeWhen,
    esc, colorTokens, resolveConfig, validateEventInput, buildPayload
  };
});
