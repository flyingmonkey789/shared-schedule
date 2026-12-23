/* A small in-memory imitation of the Apps Script / Sheets APIs used by Code.gs.
 * It deliberately reproduces the Sheets behaviour that caused real bugs:
 * strings that look like dates/times become Date objects, and strings that start
 * with "=" become formulas, unless the cell is formatted as plain text ("@"). */
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function makeSheet(name) {
  const cells = new Map(); // "r,c" -> { v, fmt, formula }
  const key = (r, c) => r + ',' + c;
  const get = (r, c) => cells.get(key(r, c)) || { v: '', fmt: '' };
  const self = {
    name, frozen: 0, maxRows: 1000,
    getMaxRows: () => self.maxRows,
    setFrozenRows(n) { self.frozen = n; },
    getLastRow() {
      let last = 0;
      cells.forEach((cell, k) => { if (cell.v !== '' || cell.formula) last = Math.max(last, +k.split(',')[0]); });
      return last;
    },
    getLastColumn() {
      let last = 0;
      cells.forEach((cell, k) => { if (cell.v !== '' || cell.formula) last = Math.max(last, +k.split(',')[1]); });
      return last;
    },
    deleteRow(r) {
      const next = new Map();
      cells.forEach((cell, k) => {
        const [rr, cc] = k.split(',').map(Number);
        if (rr < r) next.set(k, cell); else if (rr > r) next.set(key(rr - 1, cc), cell);
      });
      cells.clear(); next.forEach((v, k) => cells.set(k, v));
    },
    getRange(r, c, nr = 1, nc = 1) {
      const rng = {
        setNumberFormat(fmt) {
          for (let i = 0; i < nr; i++) for (let j = 0; j < nc; j++) { const cell = get(r + i, c + j); cells.set(key(r + i, c + j), { ...cell, fmt }); }
          return rng;
        },
        setFontWeight() { return rng; },
        setValues(rows) {
          assertShape(rows, nr, nc);
          rows.forEach((row, i) => row.forEach((val, j) => {
            const fmt = get(r + i, c + j).fmt;
            let stored = val, formula = false;
            if (typeof val === 'string' && fmt !== '@') {
              let m;
              if (/^\d{4}-\d{2}-\d{2}$/.test(val)) { const [y, mo, d] = val.split('-').map(Number); stored = new Date(y, mo - 1, d); }
              else if ((m = /^(\d{1,2}):(\d{2})$/.exec(val))) stored = new Date(1899, 11, 30, +m[1], +m[2]);
              else if (/^[=+\-@]/.test(val)) { formula = true; }
              else if (val === 'true' || val === 'false') stored = val === 'true';
            }
            cells.set(key(r + i, c + j), { v: stored, fmt, formula });
          }));
          return rng;
        },
        setValue(val) { return rng.setValues([[val]]); },
        getValues() {
          const out = [];
          for (let i = 0; i < nr; i++) {
            const row = [];
            for (let j = 0; j < nc; j++) { const cell = get(r + i, c + j); row.push(cell.formula ? '#FORMULA' : cell.v); }
            out.push(row);
          }
          return out;
        }
      };
      return rng;
    },
    _raw: (r, c) => get(r, c)
  };
  function assertShape(rows, nr, nc) {
    if (rows.length !== nr || rows.some((x) => x.length !== nc)) throw new Error('Range shape mismatch: got ' + rows.length + 'x' + (rows[0] || []).length + ', expected ' + nr + 'x' + nc);
  }
  return self;
}

function load(opts = {}) {
  const sheets = {};
  const props = Object.assign({}, opts.properties);
  let uuid = 0;
  const lockLog = [];
  const ctx = {
    console, Date, JSON, String, Math, Error,
    Logger: { log() {} },
    SpreadsheetApp: {
      getActiveSpreadsheet: () => opts.noSpreadsheet ? null : ({
        getSheetByName: (n) => sheets[n] || null,
        insertSheet: (n) => (sheets[n] = makeSheet(n))
      })
    },
    Session: { getScriptTimeZone: () => 'America/New_York' },
    Utilities: {
      getUuid: () => 'uuid-' + (++uuid),
      formatDate(d, tz, fmt) {
        const p = (n) => String(n).padStart(2, '0');
        return fmt === 'HH:mm' ? p(d.getHours()) + ':' + p(d.getMinutes()) : d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
      }
    },
    LockService: { getScriptLock: () => ({ waitLock: () => lockLog.push('lock'), releaseLock: () => lockLog.push('unlock') }) },
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => (k in props ? props[k] : null) }) },
    ContentService: {
      MimeType: { JSON: 'json' },
      createTextOutput: (text) => ({ text, setMimeType() { return this; }, getContent() { return this.text; } })
    }
  };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'apps-script', 'Code.gs'), 'utf8'), ctx, { filename: 'Code.gs' });
  const call = (method, params, body) => {
    const e = { parameter: params, postData: body === undefined ? undefined : { contents: typeof body === 'string' ? body : JSON.stringify(body) } };
    const out = (method === 'GET' ? ctx.doGet : ctx.doPost)(e);
    return JSON.parse(out.getContent());
  };
  return { ctx, sheets, props, lockLog, call };
}

module.exports = { load };
