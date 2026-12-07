/*
 * Inline edit for Redmine (MIT). Edit ticket fields on the ticket page and save them, with a note,
 * in one request.
 *
 * The ticket page already holds Redmine's own edit form (#issue-form, hidden in #update). That form
 * is the single source of truth: an inline editor shows a copy of a form field and writes every
 * change back into the real field, a status change runs Redmine's own form refresh (updateIssueFrom),
 * and Save submits the whole form. The server therefore gets exactly what the Edit form would send:
 * one request, one transaction, every workflow rule and validation applies, and a refused save
 * changes nothing.
 */
(function () {
  'use strict';

  const cfg = window.InlineEdit || {};
  const text = (key) => (cfg.text && cfg.text[key]) || key;
  const excluded = new Set(cfg.excluded || []);

  // Classes of the details block's attribute rows -> field names in the edit form.
  const CORE = {
    status: 'status_id', priority: 'priority_id', 'assigned-to': 'assigned_to_id', category: 'category_id',
    'fixed-version': 'fixed_version_id', 'start-date': 'start_date', 'due-date': 'due_date',
    progress: 'done_ratio', 'estimated-hours': 'estimated_hours'
  };

  const $1 = (sel, root) => (root || document).querySelector(sel);
  const $all = (sel, root) => Array.from((root || document).querySelectorAll(sel));
  const form = () => $1('form#issue-form');
  const details = () => $1('div.issue.details');

  let baseline = new Map(); // field key -> serialized state when the page (or the last save) loaded
  let busy = false;
  let observer = null;

  /* ---------- the edit form's controls ---------- */

  function keyOf(row) {
    for (const c of row.classList) {
      if (CORE[c]) return CORE[c];
      const m = c.match(/^cf_(\d+)$/);
      if (m) return 'cf_' + m[1];
    }
    return null;
  }

  function namesFor(key) {
    const m = key.match(/^cf_(\d+)$/);
    if (m) return [`issue[custom_field_values][${m[1]}]`, `issue[custom_field_values][${m[1]}][]`];
    return [`issue[${key}]`];
  }

  // The enabled controls of one field in the edit form; none when the field is read-only there.
  function controlsFor(key) {
    const f = form();
    if (!f) return [];
    const names = namesFor(key);
    return $all('input, select, textarea', f).filter((el) => names.includes(el.getAttribute('name')) && !el.disabled);
  }

  function editable(key) {
    return !excluded.has(key) && controlsFor(key).some((el) => el.type !== 'hidden');
  }

  function stateOf(el) {
    if (el.type === 'checkbox' || el.type === 'radio') return el.checked;
    if (el.multiple) return Array.from(el.options).map((o) => o.selected);
    return el.value;
  }

  function setState(el, state) {
    if (el.type === 'checkbox' || el.type === 'radio') el.checked = state;
    else if (el.multiple) Array.from(el.options).forEach((o, i) => { o.selected = !!state[i]; });
    else el.value = state;
  }

  // Copies one control's state to another. A single select picks the option with the same value and text,
  // since a list may hold a value twice (Redmine's assignee list starts with "<< me >>") and other plugins
  // may reorder or prune the options of the form's select.
  function copyControl(from, to) {
    if (from.tagName === 'SELECT' && !from.multiple && to.tagName === 'SELECT') {
      const chosen = from.options[from.selectedIndex];
      const options = Array.from(to.options);
      const match = chosen && (options.find((o) => o.value === chosen.value && o.text === chosen.text) ||
                               options.find((o) => o.value === chosen.value));
      if (match) { match.selected = true; return; }
    }
    setState(to, stateOf(from));
  }

  const serialize = (key) => JSON.stringify(controlsFor(key).map(stateOf));

  // What the field now holds, for the "→ new value" mark.
  function display(key) {
    const visible = controlsFor(key).filter((el) => el.type !== 'hidden');
    if (visible.some((el) => el.tagName === 'TEXTAREA')) return text('edited');
    const parts = [];
    visible.forEach((el) => {
      if (el.tagName === 'SELECT') {
        Array.from(el.selectedOptions).forEach((o) => { if (o.value !== '') parts.push(o.text.trim()); });
      } else if (el.type === 'checkbox' && !el.closest('label')) {
        parts.push(el.checked ? text('yes') : text('no'));
      } else if (el.type === 'checkbox' || el.type === 'radio') {
        if (el.checked) {
          const label = el.closest('label');
          parts.push(((label && label.textContent) || el.value).trim());
        }
      } else if (el.value !== '') {
        parts.push(el.value);
      }
    });
    return parts.filter(Boolean).join(', ') || text('none');
  }

  /* ---------- the editable places on the page ---------- */

  // [{key, host}]: host is where the pencil and the "→ new value" mark go.
  function targets() {
    const list = [];
    const d = details();
    if (!d) return list;
    $all('.attributes .attribute', d).forEach((row) => {
      const key = keyOf(row);
      const host = $1('.value', row);
      if (key && host) list.push({ key: key, host: host, row: row });
    });
    const subject = $1('div.subject h3', d);
    if (subject) list.push({ key: 'subject', host: subject, row: subject.closest('div.subject') });
    const description = $1('div.description', d);
    if (description) {
      const label = $1(':scope > p strong', description) || $1('p', description);
      if (label) list.push({ key: 'description', host: label.parentNode, row: description });
    }
    return list;
  }

  function decorate() {
    targets().forEach((t) => {
      if (!editable(t.key)) return;
      t.row.classList.add('ie-editable');
      t.row.dataset.ieKey = t.key;
      if (!$1(':scope > .ie-edit', t.host)) {
        const pencil = document.createElement('button');
        pencil.type = 'button';
        pencil.className = 'ie-edit';
        pencil.title = text('edit');
        pencil.setAttribute('aria-label', text('edit'));
        pencil.innerHTML = '<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><path fill="currentColor" d="M3 17.25V21h3.75L17.81 9.94l-3.75-3.75L3 17.25zm17.71-10.21a1 1 0 0 0 0-1.41l-2.34-2.34a1 1 0 0 0-1.41 0l-1.83 1.83 3.75 3.75 1.83-1.83z"/></svg>';
        t.host.appendChild(pencil);
      }
      if (!baseline.has(t.key)) baseline.set(t.key, serialize(t.key));
    });
    refreshMarks();
  }

  function pendingKeys() {
    // a field that turned read-only (no control left in the form) keeps its value: not a change
    return targets().map((t) => t.key)
      .filter((key) => baseline.has(key) && controlsFor(key).length > 0 && serialize(key) !== baseline.get(key));
  }

  function refreshMarks() {
    const pending = new Set(pendingKeys());
    targets().forEach((t) => {
      let mark = $1(':scope > .ie-pending', t.host);
      if (pending.has(t.key)) {
        if (!mark) {
          mark = document.createElement('span');
          mark.className = 'ie-pending';
          const pencil = $1(':scope > .ie-edit', t.host);
          t.host.insertBefore(mark, pencil);
        }
        mark.textContent = '→ ' + display(t.key);
      } else if (mark) {
        mark.remove();
      }
    });
    renderBar(pending.size);
  }

  /* ---------- the inline editor (popover) ---------- */

  let open = null; // {key, popover, saved: [states], realControls}

  function closeEditor(revert) {
    if (!open) return;
    if (revert) {
      open.realControls.forEach((el, i) => setState(el, open.saved[i]));
      fireRefresh(open.realControls);
    }
    open.popover.remove();
    open = null;
    refreshMarks();
  }

  // A status (or tracker...) change runs Redmine's own form refresh, set on the control as onchange.
  function fireRefresh(controls) {
    controls.forEach((el) => {
      if (el.getAttribute('onchange')) el.dispatchEvent(new Event('change', { bubbles: true }));
    });
  }

  function buildEditor(key) {
    const real = controlsFor(key);
    const popover = document.createElement('div');
    popover.className = 'ie-popover';
    popover.setAttribute('role', 'dialog');
    let copies;

    const textarea = real.find((el) => el.tagName === 'TEXTAREA');
    if (textarea) {
      const copy = document.createElement('textarea');
      copy.className = 'wiki-edit';
      copy.rows = 10;
      copy.value = textarea.value;
      const wrap = document.createElement('div');
      wrap.className = 'ie-field ie-textarea';
      wrap.appendChild(copy);
      popover.appendChild(wrap);
      copies = [copy];
      open = { key: key, popover: popover, saved: real.map(stateOf), realControls: [textarea] };
      return { popover: popover, copies: copies, reals: [textarea], wiki: copy };
    }

    // Copy only the field's own controls: other plugins may wrap a select in a widget of their own
    // (a search box, a "clear" button) that would not work in a copy.
    const visible = real.filter((el) => el.type !== 'hidden');
    const wrap = document.createElement('div');
    wrap.className = 'ie-field';
    let reals;
    if (visible.some((el) => el.type === 'checkbox' || el.type === 'radio')) {
      // a check box or radio group: copy the group with its labels, keep only the field's controls
      const group = visible[0].closest('.check_box_group') || visible[0].closest('p') || visible[0].parentNode;
      const clone = group.cloneNode(true);
      $all(':scope > label', clone).forEach((n) => { if (!n.querySelector('input')) n.remove(); });
      const all = $all('input, select, textarea', group);
      const copiesAll = $all('input, select, textarea', clone);
      reals = [];
      copies = [];
      all.forEach((el, i) => {
        if (real.includes(el)) { reals.push(el); copies.push(copiesAll[i]); } else copiesAll[i].remove();
      });
      $all('a, script', clone).forEach((n) => n.remove());
      wrap.appendChild(clone);
    } else {
      reals = visible;
      copies = visible.map((el) => {
        const c = el.cloneNode(true);
        wrap.appendChild(c);
        return c;
      });
    }
    copies.forEach((el, i) => {
      ['name', 'onchange', 'form', 'style', 'hidden', 'tabindex', 'aria-hidden', 'class'].forEach((a) => el.removeAttribute(a));
      if (el.type === 'radio') el.setAttribute('name', 'ie_' + key); // radios of one group exclude each other
      if (el.id) el.id = 'ie_' + el.id;
      copyControl(reals[i], el);
    });
    $all('label[for]', wrap).forEach((l) => l.setAttribute('for', 'ie_' + l.getAttribute('for')));
    popover.appendChild(wrap);
    open = { key: key, popover: popover, saved: reals.map(stateOf), realControls: reals };
    return { popover: popover, copies: copies, reals: reals };
  }

  function openEditor(target) {
    closeEditor(false);
    const ed = buildEditor(target.key);
    const single = ed.copies.length === 1 && ed.copies[0].tagName === 'SELECT' && !ed.copies[0].multiple;

    const sync = () => {
      ed.copies.forEach((c, i) => copyControl(c, ed.reals[i]));
      refreshMarks();
    };
    ed.copies.forEach((c) => {
      c.addEventListener('input', sync);
      c.addEventListener('change', () => {
        sync();
        fireRefresh(ed.reals); // once per change: a select fires both input and change
        if (single) closeEditor(false);
      });
    });

    if (!single) {
      const actions = document.createElement('p');
      actions.className = 'ie-actions';
      actions.innerHTML = '<button type="button" class="ie-done"></button> <button type="button" class="ie-cancel"></button>';
      $1('.ie-done', actions).textContent = text('done');
      $1('.ie-cancel', actions).textContent = text('cancel');
      ed.popover.appendChild(actions);
    } else {
      const cancel = document.createElement('button');
      cancel.type = 'button';
      cancel.className = 'ie-cancel ie-cancel-x';
      cancel.setAttribute('aria-label', text('cancel'));
      cancel.textContent = '×';
      ed.popover.appendChild(cancel);
    }

    target.row.appendChild(ed.popover);
    if (ed.wiki && typeof window.jsToolBar === 'function') {
      ed.wiki.id = 'ie_description';
      const toolbar = new window.jsToolBar(ed.wiki);
      if (cfg.helpUrl) toolbar.setHelpLink(cfg.helpUrl);
      if (cfg.previewUrl) toolbar.setPreviewUrl(cfg.previewUrl);
      toolbar.draw();
    }
    const first = ed.copies.find((c) => c.type !== 'hidden');
    if (first) first.focus();
  }

  /* ---------- the save bar ---------- */

  function bar() {
    let el = $1('#ie-bar');
    if (el) return el;
    el = document.createElement('div');
    el.id = 'ie-bar';
    el.innerHTML = '<div class="ie-errors"></div><p class="ie-count"></p>' +
      '<textarea id="ie_notes" class="wiki-edit" rows="3"></textarea>' +
      '<p class="ie-buttons"><button type="button" class="ie-save"></button> <button type="button" class="ie-discard"></button></p>';
    $1('#ie_notes', el).setAttribute('placeholder', text('note'));
    $1('.ie-save', el).textContent = text('save');
    $1('.ie-discard', el).textContent = text('discard');
    if (!$1('#issue_notes', form())) $1('#ie_notes', el).remove(); // no permission to add notes
    details().insertAdjacentElement('afterend', el);
    const notes = $1('#ie_notes', el);
    if (notes) {
      notes.addEventListener('input', () => renderBar(pendingKeys().length));
      if (typeof window.jsToolBar === 'function') {
        const toolbar = new window.jsToolBar(notes);
        if (cfg.helpUrl) toolbar.setHelpLink(cfg.helpUrl);
        if (cfg.previewUrl) toolbar.setPreviewUrl(cfg.previewUrl);
        toolbar.draw();
      }
    }
    return el;
  }

  function noteText() {
    const notes = $1('#ie_notes');
    return notes ? notes.value : '';
  }

  function renderBar(count) {
    const el = $1('#ie-bar');
    const show = count > 0 || noteText().trim() !== '' || (el && $1('.ie-errors', el).childNodes.length > 0);
    if (!show) { if (el) el.classList.remove('open'); return; }
    const b = el || bar();
    $1('.ie-count', b).textContent = text('pending').replace('%{count}', count);
    b.classList.add('open');
  }

  function showErrors(html) {
    const box = $1('.ie-errors', bar());
    box.innerHTML = '';
    if (html) {
      const div = document.createElement('div');
      div.id = 'errorExplanation';
      div.innerHTML = html;
      box.appendChild(div);
      bar().classList.add('open');
      box.scrollIntoView({ block: 'nearest' });
    }
  }

  /* ---------- talking to the server ---------- */

  // Replaces a part of the page with the same part of a freshly rendered ticket page, and runs its
  // scripts (innerHTML alone does not: the history tabs and the form's toolbars need them).
  function replacePart(sel, doc) {
    const here = $1(sel);
    const there = doc.querySelector(sel);
    if (!here || !there) return;
    here.innerHTML = there.innerHTML;
    $all('script', here).forEach((old) => {
      const s = document.createElement('script');
      Array.from(old.attributes).forEach((a) => s.setAttribute(a.name, a.value));
      s.textContent = old.textContent;
      old.replaceWith(s);
    });
  }

  function render(doc) {
    closeEditor(false);
    ['div.issue.details', '#history', '#update'].forEach((sel) => replacePart(sel, doc));
    // the block's classes (status-N, closed...), the status and private badges and the tab title follow too
    const fresh = doc.querySelector('div.issue.details');
    if (fresh && details()) details().className = fresh.className;
    const h2 = $1('#content > h2');
    if (h2 && doc.querySelector('#content > h2')) {
      $all('#content > span.badge').forEach((n) => n.remove());
      let after = h2;
      Array.from(doc.querySelectorAll('#content > span.badge')).forEach((badge) => {
        const copy = document.importNode(badge, true);
        after.insertAdjacentElement('afterend', copy);
        after = copy;
      });
    }
    if (doc.title) document.title = doc.title;
    const token = doc.querySelector('meta[name="csrf-token"]');
    const mine = $1('meta[name="csrf-token"]');
    if (token && mine) mine.setAttribute('content', token.getAttribute('content'));
    baseline = new Map();
    const b = $1('#ie-bar');
    if (b) b.remove();
    start();
  }

  // Waits for Redmine's own form refresh (after a status change) to land before reading the form.
  function formIdle() {
    return new Promise((resolve) => {
      const t0 = Date.now();
      (function wait() {
        if (!(window.jQuery && window.jQuery.active > 0) || Date.now() - t0 > 10000) resolve();
        else setTimeout(wait, 50);
      })();
    });
  }

  function setBusy(on) {
    busy = on;
    document.body.classList.toggle('ie-busy', on);
    const notes = $1('#ie_notes');
    if (notes) notes.readOnly = on;
    $all('#ie-bar button').forEach((btn) => { btn.disabled = on; });
    const indicator = $1('#ajax-indicator');
    if (indicator) indicator.style.display = on ? '' : 'none';
  }

  async function save() {
    if (busy) return;
    setBusy(true);
    try {
      closeEditor(false);
      await formIdle();
      const f = form();
      const notes = $1('#issue_notes', f);
      if (notes) notes.value = noteText();
      const data = new FormData(f);
      data.delete('back_url'); // stay on the ticket
      const res = await fetch(f.getAttribute('action'), { method: 'POST', body: data, credentials: 'same-origin' });
      const html = await res.text();
      const doc = new DOMParser().parseFromString(html, 'text/html');
      const error = doc.querySelector('#errorExplanation');
      const conflict = doc.querySelector('#content .conflict');
      if (!res.ok || error || conflict || !doc.querySelector('div.issue.details')) {
        // Nothing was saved: keep the edits and the note for another try.
        let msg = error ? error.innerHTML : '';
        if (conflict) {
          msg += '<p>' + escapeHtml(text('conflict')) + ' <a href="" class="ie-reload">' + escapeHtml(text('reload')) + '</a></p>';
        }
        if (!msg) msg = '<p>' + escapeHtml(text('not_saved').replace('%{status}', res.status)) + '</p>';
        showErrors(msg);
        return;
      }
      render(doc);
    } catch (err) {
      showErrors('<p>' + escapeHtml(text('not_saved').replace('%{status}', '-')) + '</p>');
      if (window.console) console.warn('inline edit: save failed', err);
    } finally {
      setBusy(false);
    }
  }

  async function discard() {
    if (busy) return;
    setBusy(true);
    try {
      const res = await fetch(window.location.pathname + window.location.search, { credentials: 'same-origin' });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      render(new DOMParser().parseFromString(await res.text(), 'text/html'));
    } catch (err) {
      showErrors('<p>' + escapeHtml(text('not_saved').replace('%{status}', '-')) + '</p>');
      if (window.console) console.warn('inline edit: discard failed', err);
    } finally {
      setBusy(false);
    }
  }

  function escapeHtml(s) {
    const div = document.createElement('div');
    div.textContent = s;
    return div.innerHTML;
  }

  /* ---------- wiring ---------- */

  // Redmine redraws #all_attributes after a status change: fields may appear, turn read-only or required.
  function watchForm() {
    if (observer) observer.disconnect();
    const attrs = $1('#all_attributes');
    if (!attrs) return;
    observer = new MutationObserver(() => {
      const reopen = open && open.key;
      if (open) { open.popover.remove(); open = null; } // its controls were just replaced
      decorate();
      $all('.ie-editable').forEach(cleanStale);
      refreshMarks();
      const target = reopen && targets().find((t) => t.key === reopen);
      if (target && editable(reopen)) openEditor(target);
    });
    observer.observe(attrs, { childList: true });
  }

  // A field that turned read-only loses its pencil (its value can no longer change).
  function cleanStale(row) {
    const key = row.dataset.ieKey;
    if (key && !editable(key)) {
      row.classList.remove('ie-editable');
      $all('.ie-edit', row).forEach((n) => n.remove());
    }
  }

  function start() {
    if (!details() || !form() || !$1('#all_attributes')) return;
    decorate();
    watchForm();
  }

  document.addEventListener('click', (e) => {
    const t = e.target;
    if (t.closest('#ie-bar .ie-save')) { e.preventDefault(); save(); return; }
    if (t.closest('#ie-bar .ie-discard')) { e.preventDefault(); discard(); return; }
    if (t.closest('#ie-bar .ie-reload')) { e.preventDefault(); window.location.reload(); return; }
    if (open && t.closest('.ie-popover .ie-done')) { e.preventDefault(); closeEditor(false); return; }
    if (open && t.closest('.ie-popover .ie-cancel')) { e.preventDefault(); closeEditor(true); return; }
    if (t.closest('.ie-popover')) return;
    const row = t.closest('.ie-editable');
    const onPencil = t.closest('.ie-edit');
    if (busy && (row || t.closest('.ie-popover'))) { e.preventDefault(); return; }
    if (row && (onPencil || (!t.closest('a, button, input, select, textarea') && t.closest('.value, h3')))) {
      e.preventDefault();
      const target = targets().find((x) => x.row === row);
      if (target && editable(target.key)) { openEditor(target); return; }
    }
    if (open) closeEditor(false);
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && open) closeEditor(true);
  });

  window.addEventListener('beforeunload', (e) => {
    if (pendingKeys().length || noteText().trim()) { e.preventDefault(); e.returnValue = ''; }
  });

  start();
})();
