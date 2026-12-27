(() => {
  const $ = id => document.getElementById(id);
  const PAGE_SIZE = 50;

  function el(tag, props = {}, ...children) {
    const node = Object.assign(document.createElement(tag), props);
    node.append(...children);
    return node;
  }

  const formatYmd = d =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

  let goals = [];
  let view = localStorage.getItem('st_view') === 'calendar' ? 'calendar' : 'list';
  let filter = 'all';
  let searchQuery = '';
  let selectedDate = formatYmd(new Date());
  let calMonth = startOfMonth(new Date());
  const openGroups = new Set();
  const visibleLimits = new Map();

  // ---------- Storage ----------
  const storageKind = document.querySelector('meta[name=storage]').content;
  const store = GoalStores[storageKind]();

  // Runs a storage operation and shows its error, if any. Returns whether it succeeded.
  async function attempt(action) {
    try {
      await action();
      return true;
    } catch (e) {
      toast(e.message, { error: true });
      return false;
    }
  }

  async function load() {
    await attempt(async () => {
      goals = await store.list();
      sortGoals();
    });
    render();
  }

  // Active goals first (nearest due date, undated last), then completed ones (most recent first).
  function sortGoals() {
    const compare = (x, y) => (x < y ? -1 : x > y ? 1 : 0);
    goals.sort((a, b) =>
      a.done - b.done ||
      (a.done
        ? compare(b.done_at || '', a.done_at || '')
        : compare(a.due_date || '9999-99-99', b.due_date || '9999-99-99')) ||
      b.id - a.id);
  }

  // ---------- Toast (with Undo support) ----------
  let toastTimer;
  function toast(msg, { error = false, onUndo = null } = {}) {
    const t = $('toast');
    const hide = () => t.classList.remove('show');
    $('toastMsg').textContent = msg;
    t.classList.toggle('error', error);
    $('toastAction').hidden = !onUndo;
    $('toastAction').onclick = () => { hide(); onUndo(); };

    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(hide, onUndo ? 5000 : 3500);
  }

  // ---------- Dates & Helpers ----------
  function parseLocalDate(ymd) {
    const [y, m, d] = ymd.split('-').map(Number);
    return new Date(y, m - 1, d);
  }

  function startOfMonth(date) {
    return new Date(date.getFullYear(), date.getMonth(), 1);
  }

  function daysFromToday(date) {
    return Math.round((date - parseLocalDate(formatYmd(new Date()))) / 86400000);
  }

  // Adds the year only when it differs from the current one.
  function formatDate(date, opts) {
    const year = date.getFullYear() === new Date().getFullYear() ? {} : { year: 'numeric' };
    return date.toLocaleDateString('en-US', { ...opts, ...year });
  }

  function dueInfo(g) {
    if (!g.due_date) return null;
    const date = parseLocalDate(g.due_date);
    const days = daysFromToday(date);
    const text = formatDate(date, { month: 'short', day: 'numeric' });
    if (g.done) return { text, overdue: false };
    if (days < 0) return { text: `Overdue · ${text}`, overdue: true };
    return { text: { 0: 'Today', 1: 'Tomorrow' }[days] || text, overdue: false };
  }

  function setFilter(next) {
    filter = next;
    document.querySelectorAll('#filters button').forEach(b => {
      b.classList.toggle('active', b.dataset.filter === filter);
    });
  }

  function setView(next) {
    view = next;
    localStorage.setItem('st_view', view);
    syncViewUI();
    render();
  }

  function syncViewUI() {
    const isCal = view === 'calendar';
    $('calendar').hidden = !isCal;
    $('toolbar').hidden = isCal;
    $('dayHeading').hidden = !isCal;
    document.querySelectorAll('#viewSwitch button').forEach(b => {
      const active = b.dataset.view === view;
      b.classList.toggle('active', active);
      b.setAttribute('aria-selected', String(active));
    });
    $('due').value = isCal ? selectedDate : '';
  }

  // ---------- Calendar ----------
  function selectDate(ymd) {
    selectedDate = ymd;
    calMonth = startOfMonth(parseLocalDate(ymd));
    $('due').value = ymd;
  }

  function shiftMonth(delta) {
    calMonth = new Date(calMonth.getFullYear(), calMonth.getMonth() + delta, 1);
    render();
  }

  function renderCalendar() {
    const today = formatYmd(new Date());
    const year = calMonth.getFullYear();
    const month = calMonth.getMonth();
    $('calTitle').textContent = calMonth.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
    $('todayBtn').hidden = selectedDate === today && formatYmd(calMonth).slice(0, 7) === today.slice(0, 7);

    const statuses = new Map(); // date -> goal statuses, used for the dots
    for (const g of goals) {
      if (!g.due_date) continue;
      if (!statuses.has(g.due_date)) statuses.set(g.due_date, []);
      statuses.get(g.due_date).push(g.done ? 'done' : g.due_date < today ? 'overdue' : 'active');
    }

    const offset = (calMonth.getDay() + 6) % 7; // Mon = 0 ... Sun = 6
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const cellCount = Math.ceil((offset + daysInMonth) / 7) * 7;

    $('calGrid').replaceChildren(...Array.from({ length: cellCount }, (_, i) => {
      const date = new Date(year, month, 1 - offset + i);
      const ymd = formatYmd(date);
      // Goals are sorted with active ones first, so overdue and active dots precede done ones.
      const dots = (statuses.get(ymd) || []).slice(0, 3).map(st => el('span', { className: `dot ${st}` }));
      const cell = el('button', {
        className: 'cal-day',
        onclick: () => { selectDate(ymd); render(); },
      }, el('span', { textContent: date.getDate() }), el('span', { className: 'cal-dots' }, ...dots));
      cell.classList.toggle('outside', date.getMonth() !== month);
      cell.classList.toggle('today', ymd === today);
      cell.classList.toggle('selected', ymd === selectedDate);
      return cell;
    }));
  }

  function formatDayHeading(ymd) {
    const date = parseLocalDate(ymd);
    const full = formatDate(date, { weekday: 'long', month: 'long', day: 'numeric' });
    const relative = { '-1': 'Yesterday', 0: 'Today', 1: 'Tomorrow' }[daysFromToday(date)];
    return relative ? `${relative} · ${full}` : full;
  }

  // ---------- Render ----------
  function render() {
    const doneCount = goals.filter(g => g.done).length;
    $('clear').hidden = !doneCount;
    $('clear').textContent = `Clear completed (${doneCount})`;
    $('exportBtn').hidden = !goals.length;
    $('search').hidden = goals.length < 5 && !searchQuery;

    $('list').replaceChildren();
    if (view === 'calendar') renderCalendarView();
    else renderListView();
  }

  function setProgress(doneCount, totalCount, prefix = '') {
    const pct = totalCount ? Math.round((doneCount / totalCount) * 100) : 0;
    $('stat').textContent = totalCount
      ? `${prefix}${doneCount} of ${totalCount} · ${pct}%`
      : prefix ? `${prefix}no goals` : '';
    $('bar').style.width = pct + '%';
    document.querySelector('.progress').setAttribute('aria-valuenow', pct);
  }

  function renderCalendarView() {
    renderCalendar();
    $('dayHeading').textContent = formatDayHeading(selectedDate);

    const dayGoals = goals.filter(g => g.due_date === selectedDate);
    setProgress(dayGoals.filter(g => g.done).length, dayGoals.length, 'Day: ');

    const list = $('list');
    if (dayGoals.length) list.append(...dayGoals.map(g => renderItem(g, true)));
    else appendEmpty(list, 'No goals scheduled for this day.');
    appendGroup(list, 'Unscheduled goals', goals.filter(g => !g.due_date && !g.done), 'undated');
  }

  function renderListView() {
    const list = $('list');
    const active = goals.filter(g => !g.done);
    const done = goals.filter(g => g.done);
    setProgress(done.length, goals.length);

    if (!goals.length) return appendEmpty(list, 'No goals yet. Add your first one above.');

    const query = searchQuery.trim().toLowerCase();
    if (query) {
      const matched = { all: goals, active, done }[filter]
        .filter(g => g.text.toLowerCase().includes(query) || g.due_date?.includes(query));
      return appendPaginated(list, matched, 'search', 'No matching goals found.');
    }

    if (filter === 'done') return appendPaginated(list, done, 'done', 'No completed goals yet.');
    appendPaginated(list, active, 'active', filter === 'active' ? 'All caught up.' : 'All active goals completed.');
    if (filter === 'all') appendGroup(list, 'Completed', done, 'done');
  }

  // Collapsible section; hidden when there is nothing in it.
  function appendGroup(container, title, items, key) {
    if (!items.length) return;
    const open = openGroups.has(key);
    const toggle = el('button', {
      className: 'group-toggle',
      ariaExpanded: String(open),
      onclick: () => {
        if (open) openGroups.delete(key);
        else openGroups.add(key);
        render();
      },
    },
    el('span', { className: 'group-label' }, el('span', { className: 'arrow', textContent: '▸' }), el('span', { textContent: title })),
    el('span', { className: 'group-count', textContent: items.length }));

    const section = el('li', { className: 'section-wrap' }, toggle);
    if (open) {
      const inner = el('ul');
      appendPaginated(inner, items, key);
      section.append(inner);
    }
    container.append(section);
  }

  function appendPaginated(container, items, key, emptyMsg = '') {
    if (!items.length) return appendEmpty(container, emptyMsg);
    const limit = visibleLimits.get(key) || PAGE_SIZE;
    container.append(...items.slice(0, limit).map(g => renderItem(g)));

    const remaining = items.length - limit;
    if (remaining > 0) {
      container.append(el('li', {}, el('button', {
        className: 'more-btn',
        textContent: `Show ${Math.min(PAGE_SIZE, remaining)} more (${remaining} remaining)`,
        onclick: () => { visibleLimits.set(key, limit + PAGE_SIZE); render(); },
      })));
    }
  }

  function appendEmpty(container, msg) {
    container.append(el('li', { className: 'empty', textContent: msg }));
  }

  function renderItem(g, hideDate = false) {
    const body = el('div', { className: 'body' },
      el('div', { className: 'label', textContent: g.text, ondblclick: () => startEdit(g, body) }));

    const info = dueInfo(g);
    if (info && (!hideDate || info.overdue)) {
      body.append(el('div', {
        className: 'meta' + (info.overdue ? ' overdue' : ''),
        textContent: hideDate ? 'Overdue' : info.text,
      }));
    }

    return el('li', { className: 'goal-item' + (g.done ? ' done' : '') },
      el('input', {
        type: 'checkbox', className: 'check', checked: g.done, ariaLabel: 'Completed',
        onchange: e => patch(g.id, { done: e.target.checked }),
      }),
      body,
      el('div', { className: 'actions' },
        el('button', {
          className: 'icon-btn edit-btn', textContent: '✎', title: 'Edit', ariaLabel: 'Edit goal',
          onclick: () => startEdit(g, body),
        }),
        el('button', {
          className: 'icon-btn del', textContent: '×', title: 'Delete', ariaLabel: 'Delete goal',
          onclick: () => removeGoal(g),
        })));
  }

  function startEdit(g, body) {
    if (body.querySelector('.edit-row')) return;

    const input = el('input', { type: 'text', className: 'edit', value: g.text, maxLength: 200, ariaLabel: 'Goal' });
    const dateInput = el('input', { type: 'date', className: 'edit-date', value: g.due_date || '', title: 'Due date' });
    const saveBtn = el('button', { className: 'edit-save', textContent: 'Save', onclick: () => finish(true) });
    const row = el('div', { className: 'edit-row' }, input, dateInput, saveBtn);
    body.replaceChildren(row);
    input.focus();
    input.select();

    let finished = false;
    function finish(save) {
      if (finished) return;
      finished = true;
      const text = input.value.trim();
      const due = dateInput.value || null;
      const changed = text !== g.text || due !== g.due_date;
      if (save && text && changed) patch(g.id, { text, due_date: due });
      else render();
    }

    row.onkeydown = e => {
      if (e.key !== 'Enter' && e.key !== 'Escape') return;
      e.preventDefault();
      finish(e.key === 'Enter');
    };
    // Save when focus leaves the row; the timeout lets the next element receive focus first.
    row.addEventListener('focusout', () => setTimeout(() => {
      if (row.isConnected && !row.contains(document.activeElement)) finish(true);
    }));
  }

  // ---------- Actions ----------
  function addGoal(goal) {
    goals.push(goal);
    sortGoals();
  }

  function removeGoal(g) {
    return attempt(async () => {
      await store.remove(g.id);
      goals = goals.filter(x => x.id !== g.id);
      render();
      toast('Goal deleted', { onUndo: () => restoreGoal(g) });
    });
  }

  function restoreGoal({ id, ...goal }) {
    return attempt(async () => {
      addGoal(await store.create(goal));
      render();
    });
  }

  async function patch(id, fields) {
    await attempt(async () => {
      const updated = await store.update(id, fields);
      goals = goals.map(g => (g.id === id ? updated : g));
      sortGoals();
    });
    render();
  }

  function importFile(file) {
    return attempt(async () => {
      let data;
      try { data = JSON.parse(await file.text()); } catch { throw new Error('This is not a valid JSON file'); }
      const { imported, skipped } = await store.importAll(data);
      await load();
      toast(`Imported: ${imported}` + (skipped ? `, already on the list: ${skipped}` : ''));
    });
  }

  // ---------- Events ----------
  $('form').onsubmit = async e => {
    e.preventDefault();
    const text = $('text').value.trim();
    if (!text) return;
    const btn = $('submit');
    btn.disabled = true;
    const dueVal = $('due').value || null;
    await attempt(async () => {
      addGoal(await store.create({ text, due_date: dueVal }));
      $('text').value = '';
      if (view === 'calendar') {
        if (!dueVal) openGroups.add('undated');
        selectDate(dueVal || selectedDate);
      } else {
        $('due').value = '';
        if (filter === 'done') setFilter('all');
      }
      render();
      $('text').focus();
    });
    btn.disabled = false;
  };

  $('clear').onclick = () => {
    const count = goals.filter(g => g.done).length;
    $('confirmMsg').textContent = `${count} completed ${count === 1 ? 'goal' : 'goals'} will be permanently deleted.`;
    $('confirm').showModal();
  };

  $('confirmCancel').onclick = () => $('confirm').close();
  $('confirm').onclick = e => { if (e.target === e.currentTarget) e.currentTarget.close(); }; // backdrop click

  $('confirmDelete').onclick = () => {
    $('confirm').close();
    return attempt(async () => {
      await store.clearDone();
      goals = goals.filter(g => !g.done);
      render();
    });
  };

  $('exportBtn').onclick = () => {
    const blob = new Blob([JSON.stringify(goals, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = el('a', { href: url, download: `tickday-goals-${formatYmd(new Date())}.json` });
    a.click();
    URL.revokeObjectURL(url);
  };

  $('importBtn').onclick = () => $('importFile').click();
  $('importFile').onchange = async e => {
    const [file] = e.target.files;
    if (file) await importFile(file);
    e.target.value = ''; // allows choosing the same file again
  };

  $('search').oninput = e => {
    searchQuery = e.target.value;
    visibleLimits.delete('search');
    render();
  };

  document.addEventListener('keydown', e => {
    if (e.key === '/' && view === 'list' && !['INPUT', 'TEXTAREA'].includes(document.activeElement.tagName)) {
      const s = $('search');
      if (!s.hidden) {
        e.preventDefault();
        s.focus();
      }
    }
  });

  $('filters').onclick = e => {
    const btn = e.target.closest('button');
    if (!btn) return;
    setFilter(btn.dataset.filter);
    render();
  };

  $('viewSwitch').onclick = e => {
    const btn = e.target.closest('button');
    if (!btn) return;
    setView(btn.dataset.view);
  };

  $('prevMonth').onclick = () => shiftMonth(-1);
  $('nextMonth').onclick = () => shiftMonth(1);
  $('todayBtn').onclick = () => { selectDate(formatYmd(new Date())); render(); };

  $('storageNote').hidden = storageKind !== 'browser';
  syncViewUI();
  load();
})();
