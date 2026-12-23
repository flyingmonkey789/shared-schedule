/* Shared Schedule - UI and network layer.
 * Pure logic lives in lib.js (unit-tested); this file wires it to the DOM. */
(function () {
  'use strict';

  var L = window.ScheduleLib;
  var resolved = L.resolveConfig(window.SCHEDULE_CONFIG);
  var cfg = resolved.config;
  resolved.warnings.forEach(function (w) { console.warn('[config] ' + w); });

  var $ = function (id) { return document.getElementById(id); };
  var REQUEST_TIMEOUT_MS = 20000;
  var STALE_AFTER_MS = 30000; // refetch when the app comes back to the foreground
  var STORAGE_KEY = 'sharedSchedule.lastPerson';

  document.title = cfg.title;
  $('appTitle').textContent = cfg.title;
  var titleMeta = document.querySelector('meta[name="apple-mobile-web-app-title"]');
  if (titleMeta) titleMeta.setAttribute('content', cfg.shortTitle);

  if (resolved.problems.length) {
    renderSetupScreen(resolved.problems);
    return;
  }

  // ------------------------------------------------------------------ state
  var state = {
    events: [],
    loaded: false,
    loadSeq: 0,
    lastLoadedAt: 0,
    activeId: null,
    showPast: false,
    deselectedMonths: new Set(),
    deselectedPeople: new Set(),
    addPerson: '',
    editPerson: ''
  };

  var peopleChoices = cfg.people.concat(cfg.shared ? [cfg.shared] : []);
  var peopleByKey = {};
  peopleChoices.forEach(function (p) { peopleByKey[p.name.toLowerCase()] = p; });
  var defaultPerson = cfg.shared ? cfg.shared.name : '';

  // ---------------------------------------------------------------- helpers
  function personStyle(name) {
    var p = peopleByKey[String(name || '').toLowerCase()];
    var t = L.colorTokens(p ? p.color : null);
    return '--p:' + t.color + ';--p-soft:' + t.soft + ';--p-ink:' + t.ink + ';';
  }

  function remember(name) {
    try { localStorage.setItem(STORAGE_KEY, name); } catch (e) { /* storage is optional */ }
  }
  function recall() {
    try {
      var v = localStorage.getItem(STORAGE_KEY);
      return v && peopleByKey[v.toLowerCase()] ? peopleByKey[v.toLowerCase()].name : '';
    } catch (e) { return ''; }
  }

  var toastTimer;
  function toast(msg, type) {
    var t = $('toast');
    t.textContent = msg;
    t.className = 'toast ' + (type || '') + ' show';
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.classList.remove('show'); }, 2400);
  }

  function setBusy(btn, busy, idleText, busyText) {
    btn.disabled = busy;
    btn.textContent = busy ? busyText : idleText;
  }

  function showFormError(id, msg) {
    var el = $(id);
    el.textContent = msg || '';
    el.hidden = !msg;
  }

  // -------------------------------------------------------------------- API
  function ApiError(kind, message) {
    var e = new Error(message);
    e.kind = kind;
    return e;
  }

  function api(action, body) {
    var url = cfg.scriptUrl + (cfg.scriptUrl.indexOf('?') === -1 ? '?' : '&') + 'action=' + encodeURIComponent(action);
    if (cfg.accessKey) url += '&key=' + encodeURIComponent(cfg.accessKey);

    var controller = new AbortController();
    var timer = setTimeout(function () { controller.abort(); }, REQUEST_TIMEOUT_MS);
    // No Content-Type header on purpose: the body goes out as text/plain, which
    // keeps this a "simple" CORS request (no preflight). Apps Script can't answer one.
    var init = body === undefined
      ? { signal: controller.signal }
      : { method: 'POST', body: JSON.stringify(body), signal: controller.signal };

    return fetch(url, init)
      .then(function (res) { return res.text(); })
      .then(function (text) {
        var data;
        try { data = JSON.parse(text); } catch (e) {
          throw ApiError('bad-response', 'The backend returned a web page instead of data.');
        }
        if (!data || data.ok !== true) {
          throw ApiError('server', (data && data.error) || 'The backend reported an error.');
        }
        return data;
      })
      .catch(function (err) {
        if (err.kind) throw err;
        if (err.name === 'AbortError') throw ApiError('timeout', 'The request timed out.');
        throw ApiError('network', "Couldn't reach the backend.");
      })
      .finally(function () { clearTimeout(timer); });
  }

  function errorHint(err) {
    if (err.kind === 'server') return err.message;
    return 'If it keeps happening, check the Apps Script deployment (access: Anyone) and that scriptUrl in config.js is current.';
  }

  // ------------------------------------------------------------------- load
  function loadEvents(opts) {
    var silent = opts && opts.silent;
    var seq = ++state.loadSeq;
    if (!silent && !state.loaded) {
      $('eventsList').innerHTML = '<div class="state-msg"><div class="spinner"></div><br>Loading...</div>';
    }
    return api('list').then(function (data) {
      if (seq !== state.loadSeq) return; // a newer request superseded this one
      state.events = (data.events || [])
        .map(function (e) { return L.normalizeEvent(e, { defaultPerson: defaultPerson }); })
        .filter(function (e) { return e.id && e.date; })
        .sort(L.compareEvents);
      state.loaded = true;
      state.lastLoadedAt = Date.now();
      renderAll();
    }).catch(function (err) {
      if (seq !== state.loadSeq) return;
      if (silent && state.loaded) return; // keep showing what we have
      $('eventsList').innerHTML =
        '<div class="state-msg error">Failed to load. Check connection.' +
        '<span class="sub">' + L.esc(errorHint(err)) + '</span>' +
        '<button class="link-btn" type="button" id="retryLoad">Try again</button></div>';
      $('retryLoad').addEventListener('click', function () { loadEvents(); });
    });
  }

  // ----------------------------------------------------------------- render
  function renderAll() {
    renderFilters();
    renderList();
  }

  function baseEvents() {
    return L.visibleBase(state.events, { showPast: state.showPast, today: L.todayISO() });
  }

  function chip(cls, label, active, attrs, style) {
    return '<button type="button" class="filter-chip ' + cls + (active ? ' active' : '') + '" ' + attrs +
      ' aria-pressed="' + active + '"' + (style ? ' style="' + style + '"' : '') + '>' + L.esc(label) + '</button>';
  }

  function renderFilters() {
    var base = baseEvents();
    var months = L.availableMonths(base);
    $('monthFilters').innerHTML = months.length
      ? months.map(function (k) {
          return chip('month', L.formatMonth(k, cfg.locale), !state.deselectedMonths.has(k), 'data-month="' + L.esc(k) + '"');
        }).join('')
      : '<span class="filter-hint">No events yet</span>';

    // Configured people first, then anyone found in the data who isn't configured.
    var names = peopleChoices.map(function (p) { return p.name; });
    state.events.forEach(function (e) {
      if (e.person && !peopleByKey[e.person.toLowerCase()] &&
          !names.some(function (n) { return n.toLowerCase() === e.person.toLowerCase(); })) names.push(e.person);
    });
    $('personFilters').innerHTML = names.map(function (n) {
      return chip('person', n, !state.deselectedPeople.has(n.toLowerCase()), 'data-person="' + L.esc(n) + '"', personStyle(n));
    }).join('');
    updateFilterDot();
  }

  function updateFilterDot() {
    var anyOff = document.querySelectorAll('#monthFilters .filter-chip:not(.active), #personFilters .filter-chip:not(.active)').length > 0;
    $('filterDot').hidden = !anyOff;
  }

  function renderList() {
    var base = baseEvents();
    var shown = L.applyChipFilters(base, {
      deselectedMonths: state.deselectedMonths,
      deselectedPeople: state.deselectedPeople
    });
    var today = L.todayISO();

    $('listLabel').textContent = state.showPast ? 'All events' : 'Upcoming';
    $('countBadge').textContent = shown.length === base.length ? String(shown.length) : shown.length + '/' + base.length;

    var list = $('eventsList');
    if (!state.events.length) {
      list.innerHTML = '<div class="state-msg">Nothing scheduled yet.<span class="sub">Tap &ldquo;Create an event&rdquo; to add the first one.</span></div>';
      return;
    }
    if (!base.length) {
      list.innerHTML = '<div class="state-msg">No upcoming events.<span class="sub">Tap &ldquo;Show past&rdquo; to see earlier ones.</span></div>';
      return;
    }
    if (!shown.length) {
      list.innerHTML = '<div class="state-msg">No events match the selected filters.</div>';
      return;
    }

    list.innerHTML = shown.map(function (e) {
      var when = L.describeWhen(e, cfg.locale);
      return '<button type="button" class="event-card' + (L.isPast(e, today) ? ' past' : '') +
        '" data-id="' + L.esc(e.id) + '" style="' + personStyle(e.person) + '">' +
        '<span class="event-meta">' +
          '<span class="pill">' + L.esc(when.dateShort) + '</span>' +
          (when.time ? '<span class="event-time">' + L.esc(when.time) + '</span>' : '') +
          (e.person ? '<span class="pill">' + L.esc(e.person) + '</span>' : '') +
        '</span>' +
        '<span class="event-title">' + L.esc(e.title) + '</span>' +
        (e.description ? '<span class="event-desc">' + L.esc(e.description) + '</span>' : '') +
      '</button>';
    }).join('');
  }

  // ----------------------------------------------------------- person picker
  function renderPersonPicker(containerId, selected, onPick) {
    var box = $(containerId);
    box.innerHTML = peopleChoices.map(function (p) {
      var active = p.name.toLowerCase() === String(selected || '').toLowerCase();
      return '<button type="button" role="radio" aria-checked="' + active + '" class="person-btn' + (active ? ' active' : '') +
        '" data-name="' + L.esc(p.name) + '" style="' + personStyle(p.name) + '">' + L.esc(p.name) + '</button>';
    }).join('');
    box.onclick = function (ev) {
      var btn = ev.target.closest('.person-btn');
      if (btn) onPick(btn.getAttribute('data-name'));
    };
  }

  function pickAddPerson(name) {
    state.addPerson = name;
    renderPersonPicker('addPerson', name, pickAddPerson);
    remember(name);
  }
  function pickEditPerson(name) {
    state.editPerson = name;
    renderPersonPicker('editPerson', name, pickEditPerson);
  }

  // ------------------------------------------------------------- panels/modals
  function togglePanel(toggleId, bodyId, force) {
    var toggle = $(toggleId), body = $(bodyId);
    var open = typeof force === 'boolean' ? force : !body.classList.contains('open');
    body.classList.toggle('open', open);
    toggle.setAttribute('aria-expanded', String(open));
  }

  var lastFocus = null;
  function openModal(id) {
    lastFocus = document.activeElement;
    $(id).classList.add('open');
    var focusTarget = $(id).querySelector('input[type="text"], .btn-edit, .btn-delete');
    if (focusTarget && id !== 'editModal') focusTarget.focus();
  }
  function closeModal(id) {
    $(id).classList.remove('open');
    if (lastFocus && typeof lastFocus.focus === 'function' && document.body.contains(lastFocus)) lastFocus.focus();
  }
  function closeTopModal() {
    var open = document.querySelectorAll('.modal-overlay.open');
    if (open.length) closeModal(open[open.length - 1].id);
  }

  function syncTimeRow(checkboxId, rowId) {
    $(rowId).classList.toggle('hidden', $(checkboxId).checked);
  }

  // ------------------------------------------------------------------ actions
  function readForm(prefix, person) {
    return {
      title: $(prefix + 'Title').value,
      person: person,
      date: $(prefix + 'Date').value,
      endDate: $(prefix + 'EndDate').value,
      allDay: $(prefix + 'AllDay').checked,
      startTime: $(prefix + 'Start').value,
      endTime: $(prefix + 'End').value,
      description: $(prefix + 'Desc').value
    };
  }

  function resetAddForm() {
    $('addTitle').value = '';
    $('addDate').value = L.todayISO();
    $('addEndDate').value = '';
    $('addStart').value = '';
    $('addEnd').value = '';
    $('addDesc').value = '';
    $('addAllDay').checked = false;
    syncTimeRow('addAllDay', 'addTimes');
    showFormError('addError', '');
  }

  function submitAdd(ev) {
    ev.preventDefault();
    var input = readForm('add', state.addPerson);
    var problem = L.validateEventInput(input);
    if (problem) { showFormError('addError', problem); return; }
    showFormError('addError', '');
    var btn = $('addSubmit');
    setBusy(btn, true, 'Save event', 'Saving...');
    api('add', L.buildPayload(input)).then(function () {
      resetAddForm();
      togglePanel('createToggle', 'createBody', false);
      toast('Saved \u2713', 'success');
      return loadEvents({ silent: true });
    }).catch(function (err) {
      showFormError('addError', 'Could not save. ' + errorHint(err));
      toast('Failed to save', 'error');
    }).finally(function () { setBusy(btn, false, 'Save event', 'Saving...'); });
  }

  function findActive() {
    return state.events.find(function (e) { return e.id === state.activeId; });
  }

  function openDetail(id) {
    state.activeId = id;
    var e = findActive();
    if (!e) return;
    var when = L.describeWhen(e, cfg.locale);
    $('detailTitle').textContent = e.title;
    $('detailMeta').textContent = [
      e.date !== e.endDate ? when.dateLong : L.formatDateLong(e.date, cfg.locale), when.time, e.person
    ].filter(Boolean).join('  \u00b7  ');
    $('detailDesc').textContent = e.description || 'No notes added.';
    openModal('detailModal');
  }

  function openEdit() {
    var e = findActive();
    if (!e) return;
    $('editTitle').value = e.title;
    $('editDate').value = e.date;
    $('editEndDate').value = e.endDate !== e.date ? e.endDate : '';
    $('editAllDay').checked = e.allDay;
    $('editStart').value = e.startTime;
    $('editEnd').value = e.endTime;
    $('editDesc').value = e.description;
    syncTimeRow('editAllDay', 'editTimes');
    showFormError('editError', '');
    pickEditPerson(e.person);
    closeModal('detailModal');
    openModal('editModal');
  }

  function submitEdit(ev) {
    ev.preventDefault();
    var input = readForm('edit', state.editPerson);
    var problem = L.validateEventInput(input);
    if (problem) { showFormError('editError', problem); return; }
    showFormError('editError', '');
    var btn = $('editSubmit');
    var payload = L.buildPayload(input);
    payload.id = state.activeId;
    setBusy(btn, true, 'Save changes', 'Saving...');
    api('update', payload).then(function () {
      closeModal('editModal');
      toast('Updated \u2713', 'success');
      return loadEvents({ silent: true });
    }).catch(function (err) {
      showFormError('editError', 'Could not save. ' + errorHint(err));
      toast('Failed to update', 'error');
    }).finally(function () { setBusy(btn, false, 'Save changes', 'Saving...'); });
  }

  function confirmDelete() {
    closeModal('detailModal');
    openModal('confirmModal');
  }

  function doDelete() {
    var id = state.activeId;
    var btn = $('confirmYes');
    setBusy(btn, true, 'Yes, delete', 'Deleting...');
    api('delete', { id: id }).then(function () {
      state.events = state.events.filter(function (e) { return e.id !== id; });
      state.activeId = null;
      closeModal('confirmModal');
      renderAll();
      toast('Deleted', 'success');
    }).catch(function (err) {
      closeModal('confirmModal');
      toast(err.kind === 'server' ? 'Failed to delete: ' + err.message : 'Failed to delete', 'error');
    }).finally(function () { setBusy(btn, false, 'Yes, delete', 'Deleting...'); });
  }

  function togglePast() {
    state.showPast = !state.showPast;
    var btn = $('pastToggle');
    btn.textContent = state.showPast ? 'Hide past' : 'Show past';
    btn.setAttribute('aria-pressed', String(state.showPast));
    renderAll();
  }

  function clearFilters() {
    state.deselectedMonths.clear();
    state.deselectedPeople.clear();
    renderAll();
  }

  function onFilterClick(ev) {
    var c = ev.target.closest('.filter-chip');
    if (!c) return;
    var set, key;
    if (c.hasAttribute('data-month')) { set = state.deselectedMonths; key = c.getAttribute('data-month'); }
    else { set = state.deselectedPeople; key = c.getAttribute('data-person').toLowerCase(); }
    var nowActive = set.has(key);
    if (nowActive) set.delete(key); else set.add(key);
    c.classList.toggle('active', nowActive);
    c.setAttribute('aria-pressed', String(nowActive));
    updateFilterDot();
    renderList();
  }

  // ------------------------------------------------------------------- wiring
  function init() {
    $('createPanel').hidden = false;
    $('filterPanel').hidden = false;
    $('listHeader').hidden = false;

    ['addStart', 'addEnd', 'editStart', 'editEnd'].forEach(function (id) {
      $(id).step = String(cfg.timeStepMinutes * 60);
    });

    state.showPast = cfg.showPastByDefault;
    $('pastToggle').textContent = state.showPast ? 'Hide past' : 'Show past';
    $('pastToggle').setAttribute('aria-pressed', String(state.showPast));

    state.addPerson = recall() || peopleChoices[0].name;
    renderPersonPicker('addPerson', state.addPerson, pickAddPerson);
    $('addDate').value = L.todayISO();

    $('createToggle').addEventListener('click', function () { togglePanel('createToggle', 'createBody'); });
    $('filterToggle').addEventListener('click', function () { togglePanel('filterToggle', 'filterBody'); });
    $('createBody').addEventListener('submit', submitAdd);
    $('editForm').addEventListener('submit', submitEdit);
    $('addAllDay').addEventListener('change', function () { syncTimeRow('addAllDay', 'addTimes'); });
    $('editAllDay').addEventListener('change', function () { syncTimeRow('editAllDay', 'editTimes'); });
    $('pastToggle').addEventListener('click', togglePast);
    $('clearFilters').addEventListener('click', clearFilters);
    $('monthFilters').addEventListener('click', onFilterClick);
    $('personFilters').addEventListener('click', onFilterClick);
    $('detailEdit').addEventListener('click', openEdit);
    $('detailDelete').addEventListener('click', confirmDelete);
    $('confirmYes').addEventListener('click', doDelete);

    $('eventsList').addEventListener('click', function (ev) {
      var card = ev.target.closest('.event-card');
      if (card) openDetail(card.getAttribute('data-id'));
    });

    document.querySelectorAll('[data-modal]').forEach(function (overlay) {
      overlay.addEventListener('click', function (ev) { if (ev.target === overlay) closeModal(overlay.id); });
      overlay.querySelectorAll('[data-close]').forEach(function (b) {
        b.addEventListener('click', function () { closeModal(overlay.id); });
      });
    });
    document.addEventListener('keydown', function (ev) { if (ev.key === 'Escape') closeTopModal(); });

    // Pick up the other person's changes (and roll "today" over) when the app returns to the foreground.
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState !== 'visible' || !state.loaded) return;
      if (Date.now() - state.lastLoadedAt > STALE_AFTER_MS) loadEvents({ silent: true });
      else renderAll();
    });

    loadEvents();
  }

  // ------------------------------------------------------------- setup screen
  function renderSetupScreen(problems) {
    var el = $('setupScreen');
    el.hidden = false;
    el.innerHTML =
      '<h2>Almost there &mdash; finish setup</h2>' +
      '<p>This app needs a small config file before it can show your schedule:</p>' +
      '<ul>' + problems.map(function (p) { return '<li>' + L.esc(p) + '</li>'; }).join('') + '</ul>' +
      '<p>Copy <code>config.example.js</code> to <code>config.js</code> (next to <code>index.html</code>), ' +
      'fill it in, and reload. Full steps are in the README.</p>';
  }

  init();
})();
