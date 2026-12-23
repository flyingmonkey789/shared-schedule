/**
 * Shared Schedule - Google Apps Script backend.
 *
 * Paste this into the Apps Script project that is *attached to your Google
 * Sheet* (Sheet -> Extensions -> Apps Script), then deploy it as a web app:
 *   Execute as: Me      Who has access: Anyone
 *
 * Endpoints (all return JSON):
 *   GET  ?action=list
 *   POST ?action=add      body: event JSON
 *   POST ?action=update   body: event JSON incl. id
 *   POST ?action=delete   body: { id }
 *
 * Optional: set a script property named ACCESS_KEY (Project Settings ->
 * Script properties). When it exists, every request must also send ?key=...
 */

var SHEET_NAME = 'Events';
var HEADERS = ['id', 'title', 'date', 'startTime', 'endTime', 'description', 'allDay', 'endDate', 'person'];

var DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
var TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
var MAX_TITLE = 200;
var MAX_TEXT = 2000;
var MAX_PERSON = 30;
var LOCK_WAIT_MS = 10000;

/** Run this once from the editor (Run -> setup) to authorize the script and create the tab. */
function setup() {
  var sheet = getOrCreateSheet_();
  Logger.log('Ready. Sheet "%s" has %s data row(s).', SHEET_NAME, Math.max(sheet.getLastRow() - 1, 0));
}

function doGet(e) { return handle_(e, 'GET'); }
function doPost(e) { return handle_(e, 'POST'); }

function handle_(e, method) {
  try {
    var params = (e && e.parameter) || {};
    var key = PropertiesService.getScriptProperties().getProperty('ACCESS_KEY');
    if (key && params.key !== key) return json_({ ok: false, error: 'Unauthorized' });

    var action = params.action;
    if (action === 'list') return json_({ ok: true, events: listEvents_() });

    // Anything that changes data must be a POST, so a stray link or image tag can't trigger it.
    if (action === 'add' || action === 'update' || action === 'delete') {
      if (method !== 'POST') return json_({ ok: false, error: 'Use POST for ' + action });
      var body = parseBody_(e);
      return withLock_(function () {
        if (action === 'add') return json_({ ok: true, id: addEvent_(body) });
        if (action === 'update') return updateEvent_(body) ? json_({ ok: true }) : json_({ ok: false, error: 'Not found' });
        return deleteEvent_(body) ? json_({ ok: true }) : json_({ ok: false, error: 'Not found' });
      });
    }
    return json_({ ok: false, error: 'Unknown action' });
  } catch (err) {
    return json_({ ok: false, error: String(err && err.message ? err.message : err) });
  }
}

// ----------------------------------------------------------------- sheet

function getOrCreateSheet_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) throw new Error('This script is not attached to a spreadsheet. Open it from Sheet -> Extensions -> Apps Script.');
  var sheet = ss.getSheetByName(SHEET_NAME);
  if (!sheet) {
    sheet = ss.insertSheet(SHEET_NAME);
    sheet.getRange(1, 1, 1, HEADERS.length).setValues([HEADERS]).setFontWeight('bold');
    sheet.setFrozenRows(1);
    // Plain-text columns stop Sheets "helpfully" turning 2026-06-18 into a date,
    // 18:30 into a time, or a title like =SUM(...) into a live formula.
    // (Every write below also formats the row it touches, as a second guard.)
    sheet.getRange(1, 1, sheet.getMaxRows(), HEADERS.length).setNumberFormat('@');
  }
  return sheet;
}

/** Map of header name -> 0-based column, read from row 1, so column order doesn't matter. */
function columnMap_(sheet) {
  var row = sheet.getRange(1, 1, 1, Math.max(sheet.getLastColumn(), HEADERS.length)).getValues()[0];
  var map = {};
  row.forEach(function (h, i) { if (h !== '') map[String(h).trim()] = i; });
  HEADERS.forEach(function (h) {
    if (map[h] === undefined) throw new Error('Missing column "' + h + '" in the ' + SHEET_NAME + ' tab header row.');
  });
  return map;
}

function cellToString_(value, kind) {
  if (value instanceof Date) {
    // Only happens if someone typed into the sheet by hand and Sheets auto-converted it.
    var tz = Session.getScriptTimeZone();
    return Utilities.formatDate(value, tz, kind === 'time' ? 'HH:mm' : 'yyyy-MM-dd');
  }
  return value === null || value === undefined ? '' : String(value);
}

function listEvents_() {
  var sheet = getOrCreateSheet_();
  var last = sheet.getLastRow();
  if (last < 2) return [];
  var cols = columnMap_(sheet);
  var width = Math.max(sheet.getLastColumn(), HEADERS.length);
  var rows = sheet.getRange(2, 1, last - 1, width).getValues();
  var kinds = { date: 'date', endDate: 'date', startTime: 'time', endTime: 'time' };
  return rows
    .filter(function (r) { return r[cols.id] !== ''; })
    .map(function (r) {
      var out = {};
      HEADERS.forEach(function (h) { out[h] = cellToString_(r[cols[h]], kinds[h]); });
      return out;
    });
}

// ------------------------------------------------------------ validation

function clean_(d) {
  if (!d || typeof d !== 'object') throw new Error('Missing event data.');
  var title = String(d.title === undefined || d.title === null ? '' : d.title).trim();
  if (!title) throw new Error('Title is required.');
  if (title.length > MAX_TITLE) throw new Error('Title is too long.');
  var date = String(d.date || '');
  if (!DATE_RE.test(date)) throw new Error('A valid start date (YYYY-MM-DD) is required.');
  var endDate = String(d.endDate || date);
  if (!DATE_RE.test(endDate)) throw new Error('End date must be YYYY-MM-DD.');
  if (endDate < date) throw new Error('End date is before the start date.');
  var allDay = d.allDay === true || String(d.allDay).toLowerCase() === 'true';
  var startTime = allDay ? '' : String(d.startTime || '');
  var endTime = allDay ? '' : String(d.endTime || '');
  if (startTime && !TIME_RE.test(startTime)) throw new Error('Start time must be HH:mm.');
  if (endTime && !TIME_RE.test(endTime)) throw new Error('End time must be HH:mm.');
  var description = String(d.description || '');
  if (description.length > MAX_TEXT) throw new Error('Notes are too long.');
  return {
    title: title,
    date: date,
    startTime: startTime,
    endTime: endTime,
    description: description,
    allDay: allDay ? 'true' : 'false',
    endDate: endDate,
    person: String(d.person || '').trim().slice(0, MAX_PERSON)
  };
}

function parseBody_(e) {
  var raw = e && e.postData && e.postData.contents;
  if (!raw) throw new Error('Empty request body.');
  try { return JSON.parse(raw); } catch (err) { throw new Error('Request body is not valid JSON.'); }
}

// ------------------------------------------------------------- mutations

function withLock_(fn) {
  var lock = LockService.getScriptLock();
  lock.waitLock(LOCK_WAIT_MS); // two phones saving at once must not interleave
  try { return fn(); } finally { lock.releaseLock(); }
}

function rowValues_(cols, width, fields, id) {
  var row = [];
  for (var i = 0; i < width; i++) row.push('');
  row[cols.id] = id;
  HEADERS.forEach(function (h) { if (h !== 'id') row[cols[h]] = fields[h]; });
  return row;
}

function addEvent_(body) {
  var fields = clean_(body);
  var sheet = getOrCreateSheet_();
  var cols = columnMap_(sheet);
  var width = Math.max(sheet.getLastColumn(), HEADERS.length);
  var id = Utilities.getUuid();
  var rowIndex = sheet.getLastRow() + 1;
  sheet.getRange(rowIndex, 1, 1, width).setNumberFormat('@').setValues([rowValues_(cols, width, fields, id)]);
  return id;
}

function findRow_(sheet, cols, id) {
  if (!id) return -1;
  var last = sheet.getLastRow();
  if (last < 2) return -1;
  var ids = sheet.getRange(2, cols.id + 1, last - 1, 1).getValues();
  for (var i = 0; i < ids.length; i++) if (String(ids[i][0]) === String(id)) return i + 2;
  return -1;
}

function updateEvent_(body) {
  var fields = clean_(body);
  var sheet = getOrCreateSheet_();
  var cols = columnMap_(sheet);
  var rowIndex = findRow_(sheet, cols, body.id);
  if (rowIndex === -1) return false;
  var width = Math.max(sheet.getLastColumn(), HEADERS.length);
  // Read the existing row so any extra columns you added by hand are preserved.
  var existing = sheet.getRange(rowIndex, 1, 1, width).getValues()[0];
  var next = existing.slice();
  HEADERS.forEach(function (h) { if (h !== 'id') next[cols[h]] = fields[h]; });
  sheet.getRange(rowIndex, 1, 1, width).setNumberFormat('@').setValues([next]);
  return true;
}

function deleteEvent_(body) {
  var sheet = getOrCreateSheet_();
  var cols = columnMap_(sheet);
  var rowIndex = findRow_(sheet, cols, body && body.id);
  if (rowIndex === -1) return false;
  sheet.deleteRow(rowIndex);
  return true;
}

function json_(data) {
  return ContentService.createTextOutput(JSON.stringify(data)).setMimeType(ContentService.MimeType.JSON);
}
