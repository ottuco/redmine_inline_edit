/*
 * Inline edit for Redmine (MIT).
 *
 * Ticket page: an Edit button (or a click on any field) turns the ticket's details into an edit panel: subject,
 * fields and description become editable in place, with Save and Cancel at the top. Save sends everything, with an
 * optional note, in one request, without a page reload.
 *
 * The ticket page already holds Redmine's own edit form (#issue-form, hidden in #update). That form is the single
 * source of truth: each control in the panel is a copy of a form field and writes every change back into the real
 * field, a status change runs Redmine's own form refresh (updateIssueFrom), and Save submits the whole form. The
 * server therefore gets exactly what the Edit form would send: one request, one transaction, every workflow rule
 * and validation applies, and a refused save changes nothing.
 *
 * New-ticket page: the form is sent without a page reload; when it is refused the errors appear on top of the form
 * as it is, and when it is accepted the browser goes to the new ticket.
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
    progress: 'done_ratio', 'estimated-hours': 'estimated_hours',
    tags: 'tag_list' // a tag plugin's field (RedmineUP Tags), a select2 multi-select
  };

  const $1 = (sel, root) => (root || document).querySelector(sel);
  const $all = (sel, root) => Array.from((root || document).querySelectorAll(sel));
  const form = () => $1('form#issue-form');
  const details = () => $1('div.issue.details');

  let editing = false;
  let baseline = new Map(); // field key -> serialized state when edit mode started
  let was = new Map();      // field key -> what the field showed when edit mode started
  let redrawn = false;      // Redmine redrew the form while editing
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
    return [`issue[${key}]`, `issue[${key}][]`];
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

  // A multi-select's state is its chosen values, not option positions: other plugins may reorder its options,
  // and a tag field gets new options as tags are typed in.
  function stateOf(el) {
    if (el.type === 'checkbox' || el.type === 'radio') return el.checked;
    if (el.multiple) return Array.from(el.selectedOptions).map((o) => o.value);
    return el.value;
  }

  // labels: value -> text, for chosen values the list does not have yet (a new tag)
  function setState(el, state, labels) {
    if (el.type === 'checkbox' || el.type === 'radio') el.checked = state;
    else if (el.multiple) {
      const chosen = new Set(state);
      Array.from(el.options).forEach((o) => { o.selected = chosen.has(o.value); });
      state.forEach((v) => {
        if (Array.from(el.options).some((o) => o.value === v)) return;
        el.add(new Option((labels && labels.get(v)) || v, v, true, true));
      });
    } else el.value = state;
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
    if (from.multiple) {
      setState(to, stateOf(from), new Map(Array.from(from.selectedOptions).map((o) => [o.value, o.text])));
      return;
    }
    setState(to, stateOf(from));
  }

  const serialize = (key) => JSON.stringify(controlsFor(key).map(stateOf));

  // What the field holds, in words, for the "was ..." hint.
  function display(key) {
    const visible = controlsFor(key).filter((el) => el.type !== 'hidden');
    if (visible.some((el) => el.tagName === 'TEXTAREA')) return '';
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

  // The settings of a select2 widget another plugin put on a form field (a tag field's search and "type a new tag"),
  // so the panel's copy gets the same widget. Only these plain settings are taken: select2 keeps the objects it
  // built from them next to them.
  const SELECT2_KEYS = ['ajax', 'tags', 'tokenSeparators', 'createTag', 'insertTag', 'placeholder', 'allowClear',
    'minimumInputLength', 'maximumSelectionLength', 'templateResult', 'templateSelection', 'closeOnSelect'];

  function select2Of(el) {
    const jq = window.jQuery;
    if (!jq || !jq.fn || !jq.fn.select2 || el.tagName !== 'SELECT') return null;
    const instance = jq(el).data('select2');
    const all = instance && instance.options && instance.options.options;
    if (!all) return null;
    const opts = {};
    SELECT2_KEYS.forEach((k) => { if (all[k] !== undefined) opts[k] = all[k]; });
    return opts;
  }

  /* ---------- the editable places on the page ---------- */

  // [{key, row, kind}]: kind is 'attr' (a row of the fields grid), 'subject' or 'description'.
  function targets() {
    const list = [];
    const d = details();
    if (!d) return list;
    $all('.attributes .attribute', d).forEach((row) => {
      const key = keyOf(row);
      if (key && $1('.value', row)) list.push({ key: key, row: row, kind: 'attr' });
    });
    const subject = $1('div.subject', d);
    if (subject && $1('h3', subject)) list.push({ key: 'subject', row: subject, kind: 'subject' });
    const description = $1('div.description', d);
    if (description) list.push({ key: 'description', row: description, kind: 'description' });
    return list;
  }

  function pendingKeys() {
    // a field that turned read-only (no control left in the form) keeps its value: not a change
    return Array.from(baseline.keys())
      .filter((key) => controlsFor(key).length > 0 && serialize(key) !== baseline.get(key));
  }

  /* ---------- view mode: the Edit button and clickable fields ---------- */

  function decorate() {
    const d = details();
    const list = targets().filter((t) => editable(t.key));
    list.forEach((t) => {
      t.row.classList.add('ie-editable');
      t.row.dataset.ieKey = t.key;
    });
    const attrs = $1('.attributes', d);
    if (list.length && attrs && !$1('.ie-start', d)) {
      const bar = document.createElement('div');
      bar.className = 'ie-bar';
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'ie-start';
      btn.innerHTML = BOLT + '<span></span>';
      $1('span', btn).textContent = text('edit');
      bar.appendChild(btn);
      attrs.insertBefore(bar, attrs.firstChild);
    }
    placeQuickSteps();
  }

  // The quick status buttons lead the ticket's top action bar (Reply, Edit, Log time...): a status move is an
  // action on the ticket, and there it never covers a field. Rebuilt for the saved status each time.
  function placeQuickSteps() {
    $all('.ie-quick').forEach((n) => n.remove());
    const top = $1('#content > .contextual');
    const steps = top && quickSteps();
    if (steps) top.insertBefore(steps, top.firstChild);
  }

  /* ---------- view mode: quick status steps ---------- */

  // The ticket's saved status, from the details block's class (status-N): the form's select may hold a pick.
  function savedStatus() {
    const m = (details().className.match(/(?:^|\s)status-(\d+)(?:\s|$)/) || [])[1];
    return m || '';
  }

  // The configured next steps of the saved status as buttons, and every other status this person may set
  // (the options of the edit form's status select, which follow Redmine's workflow) in a Move to... menu.
  function quickSteps() {
    if (!editable('status_id')) return null;
    const select = controlsFor('status_id').find((el) => el.tagName === 'SELECT');
    const current = savedStatus();
    if (!select || !current) return null;
    const options = Array.from(select.options).filter((o) => o.value && o.value !== current);
    const wanted = ((cfg.quickSteps || {})[current] || []).map(String);
    const steps = wanted.map((id) => options.find((o) => o.value === id)).filter(Boolean);
    const others = options.filter((o) => !steps.includes(o));
    if (!steps.length && !others.length) return null;

    const box = document.createElement('div');
    box.className = 'ie-quick';
    box.setAttribute('role', 'group');
    box.setAttribute('aria-label', text('move_to_label'));
    steps.forEach((o) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'ie-step';
      btn.dataset.status = o.value;
      btn.textContent = '\u2192 ' + o.text.trim();
      box.appendChild(btn);
    });
    // A button and a list of buttons, not a select: a closed select changes on an arrow key on Windows and Linux.
    if (others.length) {
      const more = document.createElement('div');
      more.className = 'ie-more';
      const open = document.createElement('button');
      open.type = 'button';
      open.className = 'ie-move';
      open.setAttribute('aria-haspopup', 'true');
      open.setAttribute('aria-expanded', 'false');
      open.setAttribute('aria-label', text('move_to_label'));
      open.textContent = text('move_to');
      const menu = document.createElement('div');
      menu.className = 'ie-menu';
      menu.hidden = true;
      others.forEach((o) => {
        const item = document.createElement('button');
        item.type = 'button';
        item.className = 'ie-item';
        item.dataset.status = o.value;
        item.textContent = o.text.trim();
        menu.appendChild(item);
      });
      more.appendChild(open);
      more.appendChild(menu);
      box.appendChild(more);
    }
    return box;
  }

  function toggleMenu(show) {
    const menu = $1('.ie-quick .ie-menu');
    const open = $1('.ie-quick .ie-move');
    if (!menu || !open) return;
    menu.hidden = !show;
    open.setAttribute('aria-expanded', String(show));
    if (show) { const first = $1('button', menu); if (first) first.focus(); }
  }

  // Redmine's own Edit form (or a Quote) is open: what is typed there must not be sent or lost by a quick move.
  function editFormOpen() {
    const update = $1('#update');
    return !!(update && update.offsetParent !== null);
  }

  // One click: sets the status in the edit form, lets Redmine redraw the form for it, and sends the form the
  // way Save does. A refused move changes nothing and opens the panel on it.
  async function quickMove(statusId) {
    if (busy || editing || !statusId) return;
    const select = controlsFor('status_id').find((el) => el.tagName === 'SELECT');
    if (!select) return;
    toggleMenu(false);
    if (editFormOpen()) {
      // set the status in that form and leave the saving to its own Submit button
      select.value = statusId;
      fireRefresh([select]);
      $1('#update').scrollIntoView({ block: 'start' });
      return;
    }
    const from = savedStatus();
    setBusy(true);
    try {
      select.value = statusId;
      fireRefresh([select]);
      await formIdle();
      const notes = $1('#issue_notes', form());
      if (notes) notes.value = '';
      const result = await post();
      if (result.ok) {
        setBusy(false);
        render(result.doc);
        flashSaved();
      } else {
        await openRefused(from, statusId, result.msg);
      }
    } catch (err) {
      if (window.console) console.warn('inline edit: quick move failed', err);
      if (!editing) await openRefused(from, statusId, '<p>' + escapeHtml(text('not_saved').replace('%{status}', '-')) + '</p>');
    } finally {
      if (busy) setBusy(false);
    }
  }

  // After a refused quick move: puts the form back on the saved status (so the panel's "was" is right), opens
  // the panel, picks the wanted status in it the way a person would, and shows why the move was refused.
  // Called while busy, so no other move starts before the panel is open.
  async function openRefused(fromId, toId, msg) {
    const real = controlsFor('status_id').find((el) => el.tagName === 'SELECT');
    if (real && fromId && real.value !== fromId) {
      real.value = fromId;
      fireRefresh([real]);
      await formIdle();
    }
    if (busy) setBusy(false);
    enterEdit('status_id');
    // pick the status in the form itself (looked up now, never a reference from before a redraw); the panel's
    // copy follows when Redmine redraws the form for it
    const target = controlsFor('status_id').find((el) => el.tagName === 'SELECT');
    if (target && Array.from(target.options).some((o) => o.value === toId)) {
      target.value = toId;
      fireRefresh([target]);
      await formIdle();
      mountAll();
      const row = $all('[data-ie-key="status_id"]', details()).find((r) => r._ie);
      if (row) row._ie.copies.forEach((c, i) => copyControl(row._ie.reals[i], c));
      refreshMarks();
    }
    showErrors(msg);
  }

  /* ---------- edit mode ---------- */

  // Builds the panel's copy of one field. Only the field's own controls are copied: other plugins may wrap a
  // select in a widget of their own (a search box, a "clear" button) that would not work in a copy.
  function buildControl(key) {
    const real = controlsFor(key);
    const wrap = document.createElement('div');
    wrap.className = 'ie-control';

    const textarea = real.find((el) => el.tagName === 'TEXTAREA');
    if (textarea) {
      const copy = document.createElement('textarea');
      copy.className = 'wiki-edit';
      copy.id = 'ie_' + (textarea.id || key);
      copy.rows = Math.min(Math.max(textarea.value.split('\n').length + 2, 8), 24);
      copy.value = textarea.value;
      wrap.classList.add('ie-textarea');
      wrap.appendChild(copy);
      return { node: wrap, copies: [copy], reals: [textarea], wiki: copy };
    }

    const visible = real.filter((el) => el.type !== 'hidden');
    let reals;
    let copies;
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
      $all('a, script, .icon-only', clone).forEach((n) => n.remove());
      clone.removeAttribute('id');
      clone.className = 'ie-choices';
      wrap.appendChild(clone);
    } else {
      reals = visible;
      copies = visible.map((el) => {
        const c = el.cloneNode(true);
        // select2 marks the field and its options; the copy gets a widget of its own
        [c, ...$all('[data-select2-id]', c)].forEach((n) => n.removeAttribute('data-select2-id'));
        wrap.appendChild(c);
        return c;
      });
    }
    copies.forEach((el, i) => {
      ['name', 'onchange', 'form', 'style', 'hidden', 'tabindex', 'aria-hidden', 'class', 'size'].forEach((a) => el.removeAttribute(a));
      if (el.type === 'radio') el.setAttribute('name', 'ie_' + key); // radios of one group exclude each other
      if (el.id) el.id = 'ie_' + el.id;
      copyControl(reals[i], el);
    });
    $all('label[for]', wrap).forEach((l) => l.setAttribute('for', 'ie_' + l.getAttribute('for')));
    if (key === 'subject') copies[0].classList.add('ie-subject-input');
    return { node: wrap, copies: copies, reals: reals, select2: reals.map(select2Of) };
  }

  function toolbar(textarea) {
    if (typeof window.jsToolBar !== 'function') return;
    const tb = new window.jsToolBar(textarea);
    if (cfg.helpUrl) tb.setHelpLink(cfg.helpUrl);
    if (cfg.previewUrl) tb.setPreviewUrl(cfg.previewUrl);
    tb.draw();
  }

  // Puts the field's control in its place on the page; the shown value is hidden, not removed.
  function mount(t) {
    unmount(t);
    const ed = buildControl(t.key);
    t.row.classList.add('ie-mounted');
    t.row.classList.remove('ie-readonly');
    t.row.dataset.ieKey = t.key;
    if (t.kind === 'attr') {
      const value = $1('.value', t.row);
      if (!$1(':scope > .ie-view', value)) {
        const view = document.createElement('div');
        view.className = 'ie-view';
        while (value.firstChild) view.appendChild(value.firstChild);
        value.appendChild(view);
      }
      value.appendChild(ed.node);
      const hint = document.createElement('div');
      hint.className = 'ie-was';
      value.appendChild(hint);
    } else if (t.kind === 'subject') {
      $1('h3', t.row).insertAdjacentElement('afterend', ed.node);
    } else {
      const label = $1(':scope > p', t.row);
      if (label) label.insertAdjacentElement('afterend', ed.node);
      else t.row.appendChild(ed.node);
    }
    if (ed.wiki) toolbar(ed.wiki);

    const sync = () => {
      ed.copies.forEach((c, i) => copyControl(c, ed.reals[i]));
      refreshMarks();
    };
    const changed = () => {
      sync();
      fireRefresh(ed.reals); // once per change: a select fires both input and change
    };
    ed.copies.forEach((c, i) => {
      c.addEventListener('input', sync);
      c.addEventListener('change', changed);
      const opts = ed.select2 && ed.select2[i];
      if (opts) {
        // the copy is in the page now, as select2 needs; it reports changes through jQuery events only
        const jq = window.jQuery;
        jq(c).select2(Object.assign({}, opts, { width: '100%' })); // its list opens on <body>, never clipped
        jq(c).on('change', changed);
        t.row.classList.add('ie-select2');
      }
    });
    t.row._ie = { reals: ed.reals, copies: ed.copies, widgets: (ed.select2 || []).map(Boolean) };
  }

  function unmount(t) {
    const jq = window.jQuery;
    if (jq && jq.fn && jq.fn.select2) {
      $all('.ie-control select', t.row).forEach((el) => { if (jq(el).data('select2')) jq(el).select2('destroy'); });
    }
    t.row.classList.remove('ie-select2');
    $all('.ie-control, .ie-was', t.row).forEach((n) => n.remove()); // a toolbar sits inside its .ie-control
    t.row.classList.remove('ie-mounted', 'ie-changed');
    delete t.row._ie;
  }

  // (Re)builds every control whose form field is new or was replaced; read-only fields show as text.
  function mountAll() {
    targets().forEach((t) => {
      const current = t.row._ie;
      // a field that got its select2 widget after the copy was made is copied again, to get the widget too
      const fresh = current && current.reals.every((el, i) =>
        el.isConnected && !el.disabled && !!select2Of(el) === !!(current.widgets && current.widgets[i]));
      if (editable(t.key)) {
        if (!fresh) mount(t);
        if (!baseline.has(t.key)) { baseline.set(t.key, serialize(t.key)); was.set(t.key, display(t.key)); }
      } else {
        unmount(t);
        if (t.kind === 'attr') t.row.classList.add('ie-readonly');
      }
    });
  }

  // A status (or tracker...) change runs Redmine's own form refresh, set on the control as onchange.
  function fireRefresh(controls) {
    controls.forEach((el) => {
      if (el.getAttribute('onchange')) el.dispatchEvent(new Event('change', { bubbles: true }));
    });
  }

  const MAC = /mac|iphone|ipad/i.test(navigator.platform || navigator.userAgent);
  const BOLT = '<svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" d="M13 3 4 14h7l-1 7 9-11h-7l1-7z"/></svg>';

  function panelHead() {
    const head = document.createElement('div');
    head.className = 'ie-head';
    head.setAttribute('role', 'region');
    head.setAttribute('aria-label', text('editing'));
    head.innerHTML = '<span class="ie-title">' + BOLT + '<span></span></span><span class="ie-count" aria-live="polite"></span>' +
      '<span class="ie-actions">' +
      '<button type="button" class="ie-cancel"><span></span><kbd aria-hidden="true">Esc</kbd></button>' +
      '<button type="button" class="ie-save"><span></span><kbd aria-hidden="true"></kbd></button></span>';
    $1('.ie-title span', head).textContent = text('editing');
    $1('.ie-cancel span', head).textContent = text('cancel');
    $1('.ie-save span', head).textContent = text('save_changes');
    $1('.ie-save kbd', head).textContent = MAC ? '⌘ ↵' : 'Ctrl ↵';
    // the errors live in the head, so they stay in view with the buttons
    const errors = document.createElement('div');
    errors.className = 'ie-errors';
    errors.setAttribute('aria-live', 'assertive');
    head.appendChild(errors);
    const anchor = document.createElement('div');
    anchor.className = 'ie-anchor';
    return [anchor, head];
  }

  // On a phone the head is a bar at the bottom of the screen (CSS); elsewhere it is pinned to the top of the
  // window while the panel is in view. Themes often put the content in an overflow box, where position: sticky
  // does nothing, so this pins it by hand.
  const phone = window.matchMedia('(max-width: 699px)');

  function pin() {
    const head = $1('.ie-head');
    const anchor = $1('.ie-anchor');
    const d = details();
    if (!head || !anchor || !d) return;
    const r = d.getBoundingClientRect();
    const stuck = !phone.matches && anchor.getBoundingClientRect().top < 0 && r.bottom > head.offsetHeight + 60;
    head.classList.toggle('ie-stuck', stuck);
    anchor.style.height = stuck ? head.offsetHeight + 'px' : '';
    head.style.left = stuck ? r.left + 'px' : '';
    head.style.width = stuck ? r.width + 'px' : '';
  }

  function noteBox() {
    if (!$1('#issue_notes', form())) return null; // no permission to add notes
    const box = document.createElement('div');
    box.className = 'ie-note';
    box.innerHTML = '<label for="ie_notes"></label><textarea id="ie_notes" class="wiki-edit" rows="3"></textarea>';
    $1('label', box).textContent = text('note');
    $1('textarea', box).placeholder = text('note_hint');
    return box;
  }

  function enterEdit(focusKey) {
    if (busy) return;
    const d = details();
    if (!editing) {
      editing = true;
      redrawn = false;
      baseline = new Map();
      was = new Map();
      d.classList.add('ie-editing');
      const [anchor, head] = panelHead();
      d.insertBefore(head, d.firstChild);
      d.insertBefore(anchor, head);
      const attrs = $1('.attributes', d);
      // a ticket without a description has no description block: add one to type it in
      if (!$1('div.description', d) && editable('description') && attrs) {
        const desc = document.createElement('div');
        desc.className = 'description ie-new-description';
        desc.innerHTML = '<p><strong></strong></p>';
        $1('strong', desc).textContent = text('description');
        attrs.insertAdjacentElement('afterend', desc);
      }
      const note = noteBox();
      if (note) {
        (attrs || d.lastElementChild).insertAdjacentElement('afterend', note);
        toolbar($1('textarea', note));
        $1('#ie_notes').addEventListener('input', refreshMarks);
      }
      mountAll();
    }
    refreshMarks();
    focusField(focusKey);
    pin();
  }

  function focusField(key) {
    const t = key && targets().find((x) => x.key === key);
    const copies = (t && t.row._ie && t.row._ie.copies) || [];
    const search = t && $1('.ie-control .select2-search__field', t.row); // a select2 widget takes typing here
    const first = search || copies.find((c) => c.type !== 'hidden') ||
      $1('.attribute.ie-mounted .ie-control input, .attribute.ie-mounted .ie-control select', details());
    if (first) first.focus({ preventScroll: true });
  }

  // Leaves edit mode without asking the server (nothing changed, so the page still shows the truth).
  function exitLocal() {
    const d = details();
    targets().forEach((t) => {
      unmount(t);
      t.row.classList.remove('ie-readonly');
      const view = $1('.value > .ie-view', t.row);
      if (view) { while (view.firstChild) view.parentNode.insertBefore(view.firstChild, view); view.remove(); }
    });
    $all('.ie-anchor, .ie-head, .ie-note, .ie-new-description', d).forEach((n) => n.remove());
    d.classList.remove('ie-editing');
    editing = false;
    baseline = new Map();
    was = new Map();
  }

  function cancel(ask) {
    if (!editing || busy) return;
    const dirty = pendingKeys().length > 0 || noteText().trim() !== '';
    if (dirty && ask && !window.confirm(text('confirm_cancel'))) return;
    if (dirty || redrawn) discard();
    else exitLocal();
  }

  function refreshMarks() {
    if (!editing) return;
    const pending = new Set(pendingKeys());
    targets().forEach((t) => {
      const changed = pending.has(t.key);
      t.row.classList.toggle('ie-changed', changed);
      const hint = $1('.ie-was', t.row);
      if (hint) {
        const old = was.get(t.key);
        hint.textContent = changed && old ? text('was').replace('%{value}', old) : '';
      }
    });
    const head = $1('.ie-head');
    if (!head) return;
    const n = pending.size;
    const count = n === 0 ? text('no_changes') : (n === 1 ? text('changes_one') : text('changes_other')).replace('%{count}', n);
    $1('.ie-count', head).textContent = count;
    $1('.ie-count', head).classList.toggle('ie-some', n > 0);
    const save = $1('.ie-save', head);
    if (!busy) save.disabled = n === 0 && noteText().trim() === '';
  }

  function noteText() {
    const notes = $1('#ie_notes');
    return notes ? notes.value : '';
  }

  function showErrors(html) {
    const box = $1('.ie-errors');
    if (!box) return;
    box.innerHTML = '';
    if (html) {
      const div = document.createElement('div');
      div.id = 'errorExplanation';
      div.innerHTML = html;
      box.appendChild(div);
    }
    pin();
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
    editing = false;
    baseline = new Map();
    was = new Map();
    // A page script may have moved the Edit form into the history (newest first): take it out before the
    // history is redrawn, or it goes with it; that script runs again with the form's and puts it back.
    const update = $1('#update');
    const history = $1('#history');
    if (update && history && history.contains(update)) history.insertAdjacentElement('afterend', update);
    ['div.issue.details', '#history', '#update'].forEach((sel) => replacePart(sel, doc));
    // The action bars too: scripts that add to them (a Reply link) run again with the form's and add again.
    const bars = $all('#content > .contextual');
    const fresh = Array.from(doc.querySelectorAll('#content > .contextual'));
    if (bars.length === fresh.length) bars.forEach((bar, i) => { bar.innerHTML = fresh[i].innerHTML; });
    // the block's classes (status-N, closed...), the status and private badges and the tab title follow too
    const block = doc.querySelector('div.issue.details');
    if (block && details()) details().className = block.className;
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
    $all('.ie-head button, .ie-quick button, .ie-quick select, form#issue-form.ie-new input[type=submit]')
      .forEach((btn) => { btn.disabled = on; });
    const save = $1('.ie-head .ie-save');
    if (save) save.classList.toggle('ie-working', on);
    const indicator = $1('#ajax-indicator');
    if (indicator) indicator.style.display = on ? '' : 'none';
    if (!on) refreshMarks();
  }

  // Sends the edit form as it stands. -> {ok, doc: the rendered ticket page, msg: why nothing was saved (HTML)}
  async function post() {
    const f = form();
    const data = new FormData(f);
    data.delete('back_url'); // stay on the ticket
    const res = await fetch(f.getAttribute('action'), { method: 'POST', body: data, credentials: 'same-origin' });
    const html = await res.text();
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const error = doc.querySelector('#errorExplanation');
    const conflict = doc.querySelector('#content .conflict');
    if (res.ok && !error && !conflict && doc.querySelector('div.issue.details')) return { ok: true, doc: doc, msg: '' };
    let msg = error ? error.innerHTML : '';
    if (conflict) {
      msg += '<p>' + escapeHtml(text('conflict')) + ' <a href="" class="ie-reload">' + escapeHtml(text('reload')) + '</a></p>';
    }
    if (!msg) msg = '<p>' + escapeHtml(text('not_saved').replace('%{status}', res.status)) + '</p>';
    return { ok: false, doc: null, msg: msg };
  }

  async function save() {
    if (busy || !editing) return;
    setBusy(true);
    try {
      await formIdle();
      const notes = $1('#issue_notes', form());
      if (notes) notes.value = noteText();
      const result = await post();
      if (!result.ok) {
        // Nothing was saved: keep the edits and the note for another try.
        showErrors(result.msg);
        return;
      }
      setBusy(false);
      render(result.doc);
      flashSaved();
    } catch (err) {
      showErrors('<p>' + escapeHtml(text('not_saved').replace('%{status}', '-')) + '</p>');
      if (window.console) console.warn('inline edit: save failed', err);
    } finally {
      if (busy) setBusy(false);
    }
  }

  function flashSaved() {
    const btn = $1('.ie-start');
    if (!btn) return;
    btn.classList.add('ie-saved');
    $1('span', btn).textContent = text('saved');
    setTimeout(() => {
      btn.classList.remove('ie-saved');
      $1('span', btn).textContent = text('edit');
    }, 2500);
  }

  async function discard() {
    if (busy) return;
    setBusy(true);
    try {
      const res = await fetch(window.location.pathname + window.location.search, { credentials: 'same-origin' });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const doc = new DOMParser().parseFromString(await res.text(), 'text/html');
      setBusy(false);
      render(doc);
    } catch (err) {
      showErrors('<p>' + escapeHtml(text('not_saved').replace('%{status}', '-')) + '</p>');
      if (window.console) console.warn('inline edit: discard failed', err);
    } finally {
      if (busy) setBusy(false);
    }
  }

  function escapeHtml(s) {
    const div = document.createElement('div');
    div.textContent = s;
    return div.innerHTML;
  }

  /* ---------- wiring (ticket page) ---------- */

  // Redmine redraws #all_attributes after a status change: fields may appear, turn read-only or required.
  function watchForm() {
    if (observer) observer.disconnect();
    const attrs = $1('#all_attributes');
    if (!attrs) return;
    observer = new MutationObserver(() => {
      if (!editing) return;
      redrawn = true;
      const active = document.activeElement && document.activeElement.closest('[data-ie-key]');
      const key = active && active.dataset.ieKey;
      mountAll();
      refreshMarks();
      if (key && document.activeElement === document.body) focusField(key);
      // scripts in the redrawn form set up their widgets (select2) on document ready, which jQuery runs a tick
      // later: look again then
      setTimeout(() => {
        if (!editing) return;
        mountAll();
        refreshMarks();
      }, 0);
    });
    observer.observe(attrs, { childList: true });
  }

  function start() {
    if (!details() || !form() || !$1('#all_attributes')) return;
    decorate();
    watchForm();
  }

  function startTicketPage() {
    document.addEventListener('click', (e) => {
      const t = e.target;
      if (t.closest('.ie-head .ie-save')) { e.preventDefault(); save(); return; }
      if (t.closest('.ie-head .ie-cancel')) { e.preventDefault(); cancel(false); return; }
      if (t.closest('.ie-errors .ie-reload')) { e.preventDefault(); window.location.reload(); return; }
      if (t.closest('.ie-start')) { e.preventDefault(); enterEdit(null); return; }
      const step = t.closest('.ie-quick .ie-step, .ie-quick .ie-item');
      if (step) { e.preventDefault(); quickMove(step.dataset.status); return; }
      if (t.closest('.ie-quick .ie-move')) {
        e.preventDefault();
        const menu = $1('.ie-quick .ie-menu');
        toggleMenu(!!menu && menu.hidden);
        return;
      }
      if (!t.closest('.ie-quick .ie-menu')) toggleMenu(false);
      if (editing || busy) return;
      const row = t.closest('.ie-editable');
      if (!row || !details() || !details().contains(row)) return;
      if (t.closest('a, button, input, select, textarea, label, .contextual, .reaction')) return;
      if (!t.closest('.value, h3, .wiki')) return;
      if (window.getSelection && String(window.getSelection()).length > 0) return; // selecting text, not editing
      e.preventDefault();
      enterEdit(row.dataset.ieKey);
    });

    document.addEventListener('keydown', (e) => {
      const menu = $1('.ie-quick .ie-menu');
      if (e.key === 'Escape' && menu && !menu.hidden) {
        e.preventDefault();
        toggleMenu(false);
        $1('.ie-quick .ie-move').focus();
        return;
      }
      if (!editing) return;
      if (e.key === 'Escape' && !e.defaultPrevented) { e.preventDefault(); cancel(true); }
      if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); save(); }
    });

    document.addEventListener('scroll', () => { if (editing) pin(); }, { capture: true, passive: true });
    window.addEventListener('resize', () => { if (editing) pin(); });

    window.addEventListener('beforeunload', (e) => {
      if (editing && (pendingKeys().length || noteText().trim())) { e.preventDefault(); e.returnValue = ''; }
    });

    start();
  }

  /* ---------- the new-ticket page ---------- */

  const FLASH = 'inline_edit.flash';

  function startNewPage() {
    const f = form();
    if (!f) return;
    f.classList.add('ie-new');
    f.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (busy) return;
      setBusy(true);
      try {
        await formIdle();
        const data = new FormData(f);
        if (e.submitter && e.submitter.name) data.append(e.submitter.name, e.submitter.value);
        const res = await fetch(f.getAttribute('action'), { method: 'POST', body: data, credentials: 'same-origin' });
        const html = await res.text();
        const doc = new DOMParser().parseFromString(html, 'text/html');
        if (res.ok && res.redirected) {
          // Created. Fetching the new page used up its "created" message, so carry it over.
          const notice = doc.querySelector('#flash_notice');
          if (notice) sessionStorage.setItem(FLASH, notice.innerHTML);
          window.location.assign(res.url);
          return;
        }
        const error = doc.querySelector('#errorExplanation');
        showFormErrors(f, error ? error.innerHTML : '<p>' + escapeHtml(text('not_saved').replace('%{status}', res.status)) + '</p>');
        setBusy(false);
      } catch (err) {
        showFormErrors(f, '<p>' + escapeHtml(text('not_saved').replace('%{status}', '-')) + '</p>');
        if (window.console) console.warn('inline edit: create failed', err);
        setBusy(false);
      }
    });
  }

  function showFormErrors(f, html) {
    let box = $1('#errorExplanation');
    if (!box) {
      box = document.createElement('div');
      box.id = 'errorExplanation';
      f.insertBefore(box, f.firstChild);
    }
    box.innerHTML = html;
    box.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }

  function showCarriedFlash() {
    const html = sessionStorage.getItem(FLASH);
    if (!html) return;
    sessionStorage.removeItem(FLASH);
    const content = $1('#content');
    if (!content || $1('#flash_notice')) return;
    const div = document.createElement('div');
    div.className = 'flash notice';
    div.id = 'flash_notice';
    div.innerHTML = html;
    content.insertBefore(div, content.firstChild);
  }

  showCarriedFlash();
  if (cfg.mode === 'new') startNewPage();
  else startTicketPage();
})();
