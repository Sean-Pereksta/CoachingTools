/* Local scorecard reader. Only display preferences are written to storage. */
(() => {
  'use strict';
  const { metrics, modes, key, parseWorkbook, buildRoster, splitRoster, automaticMode, defaultViews, ranks } = window.StatShell;
  const $ = id => document.getElementById(id);
  function node(tag, text, cls) {
    const elm = document.createElement(tag);
    if (text != null) elm.textContent = text;
    if (cls) elm.className = cls;
    return elm;
  }
  function button(label, onClick, cls) {
    const b = node('button', label, cls);
    b.type = 'button';
    b.onclick = onClick;
    return b;
  }
  function show(id) { $(id).showModal(); }
  function plural(n, word) { return n + ' ' + word + (n === 1 ? '' : word.endsWith('ch') ? 'es' : 's'); }
  const number = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });
  const percent = new Intl.NumberFormat('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const format = (n, m) => !Number.isFinite(n) ? '—' : m.rate ? percent.format(n) + '%' : number.format(n);

  const themes = [
    ['Summit', 'hero', '#10383a', '#ffda87'],
    ['Rainshine', 'wipers', '#073c50', '#92f4e6'],
    ['Violet hour', 'quality', '#322657', '#ffe09b'],
    ['Golden city', 'commercial', '#542337', '#ffce89'],
    ['Field notes', 'analysis', '#102e3d', '#ffd678'],
    ['Daybreak', 'cash', '#14396b', '#ffde8a']
  ].map(([name, art, ink, accent]) => ({ name, ink, accent, url: '../assets/coaching/' + art + '.webp',
    position: art === 'hero' ? .295 : .44 }));
  const storageKey = 'coachtools.statShell.v1';
  const settings = defaultViews();
  let mode = 'Retail', theme = themes[0], imports = {}, data, person, level, group, page;
  let sort = {}, current, busy = false;
  const excluded = new Set();
  let roster, cutoff = 20, overrides = new Map(), pending;
  let rowsPerPage = 40;
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey) || '{}');
    if (Number.isFinite(saved.cutoff) && saved.cutoff >= 0 && saved.cutoff <= 100) cutoff = saved.cutoff;
    $('showPairs').checked = saved.showPairs === true;
    if (Number.isInteger(saved.rowsPerPage) && saved.rowsPerPage > 0 && saved.rowsPerPage <= 40) rowsPerPage = saved.rowsPerPage;
    theme = themes.find(t => t.name === saved.theme) || theme;
    if (modes.includes(saved.mode)) mode = saved.mode;
    for (const view of modes) {
      const prefs = defaultViews()[view];
      for (const { header, rate } of metrics) {
        const entry = saved.settings?.[view]?.[header];
        if (entry && typeof entry.visible === 'boolean' &&
          (entry.goal === null || (Number.isFinite(entry.goal) && entry.goal >= 0 && (!rate || entry.goal <= 100)))) {
          prefs[header] = { visible: entry.visible, goal: entry.goal };
        }
      }
      if (Object.values(prefs).some(p => p.visible)) settings[view] = prefs;
    }
  } catch (_) { /* Use defaults when browser storage is blocked. */ }

  let timer;
  function notify(text) {
    $('notice').textContent = text;
    $('notice').hidden = false;
    clearTimeout(timer);
    timer = setTimeout(() => { $('notice').hidden = true; }, 3700);
  }
  function save(message) {
    try {
      localStorage.setItem(storageKey, JSON.stringify({ mode, cutoff, theme: theme.name, settings,
        showPairs: $('showPairs').checked, rowsPerPage }));
      if (message) notify(message);
    } catch (_) { notify('Storage is unavailable. Changes apply for this session only.'); }
  }
  function paint() {
    const style = document.documentElement.style;
    style.setProperty('--art', 'url("' + theme.url + '")');
    style.setProperty('--ink', theme.ink);
    style.setProperty('--accent', theme.accent);
    style.setProperty('--position', theme.position * 100 + '%');
    document.querySelectorAll('[data-mode]').forEach(b => b.setAttribute('aria-pressed', b.dataset.mode === mode));
    for (const b of $('artwork').children) b.setAttribute('aria-pressed', b.dataset.theme === theme.name);
  }
  for (const item of themes) {
    const b = button('', () => { theme = item; paint(); save(); $('themes').close(); });
    const img = node('img');
    img.src = item.url;
    img.alt = '';
    b.dataset.theme = item.name;
    const caption = node('span', item.name);
    caption.append(node('small', window.StatShellLayouts[item.name].label));
    b.append(img, caption);
    $('artwork').append(b);
  }
  $('theme').onclick = () => show('themes');
  document.querySelectorAll('[data-close]').forEach(b => b.onclick = () => b.closest('dialog').close());
  document.querySelectorAll('[data-mode]').forEach(b => b.onclick = () => {
    mode = b.dataset.mode;
    paint();
    save();
    if (data) regroup();
  });
  paint();

  function edit(prefs) {
    $('settingsError').textContent = '';
    $('preferences').replaceChildren();
    for (const m of metrics) {
      if (m.number === 1 || m.number === 20) {
        const band = node('tr', null, 'section');
        const th = node('th', m.source === 'kpi' ? 'Scorecard KPI' : 'Scorecard Wipers');
        th.colSpan = 5;
        band.append(th);
        $('preferences').append(band);
      }
      const tr = node('tr');
      tr.append(node('th', m.number + '. ' + m.header));
      for (const view of modes) {
        const pref = prefs[view][m.header];
        const check = node('input'), goal = node('input');
        check.type = 'checkbox';
        check.checked = pref.visible;
        check.setAttribute('aria-label', view + ' ' + m.header);
        goal.type = 'number';
        goal.min = 0;
        goal.step = m.rate ? 'any' : '1';
        if (m.rate) goal.max = 100;
        goal.placeholder = '—';
        goal.value = pref.goal ?? '';
        goal.setAttribute('aria-label', view + ' ' + m.header + ' goal');
        const a = node('td'), b = node('td');
        a.append(check);
        b.append(goal, m.rate ? '%' : '');
        tr.append(a, b);
      }
      $('preferences').append(tr);
    }
  }
  function regroup() {
    data = splitRoster(roster, mode, cutoff, overrides);
    const row = person && data[person.type].find(r => r === person.row ||
      (person.type === 'managers' && key(r.name) === key(person.row.name)));
    choose(row ? { type: person.type, row } : null, level);
  }

  function settingsTab(teams) {
    $('statsHelp').hidden = $('statsPanel').hidden = $('reset').hidden = teams;
    $('teamSettings').hidden = !teams;
    $('statsTab').setAttribute('aria-pressed', !teams);
    $('teamsTab').setAttribute('aria-pressed', teams);
  }
  function coachChoices() {
    const list = $('coachList'), query = key($('coachSearch').value);
    list.replaceChildren();
    const coaches = roster?.coaches.slice().sort((a, b) => a.name.localeCompare(b.name)) || [];
    const threshold = $('cutoff').valueAsNumber;
    let retail = 0;
    for (const c of coaches) {
      const auto = automaticMode(c, threshold);
      const side = pending.get(c.id) || auto;
      if (side === 'Retail') retail++;
      if (!key(c.name).includes(query)) continue;
      const item = node('div', null, 'coachChoice');
      const label = node('strong', c.name);
      const share = c.share == null ? 'No usable total' : number.format(c.share) + '% consumer';
      label.append(node('small', [c.manager, share, pending.has(c.id) ? 'Manual' : 'Automatic'].join(' · ')));
      const toggle = button(side, () => {
        const next = side === 'Retail' ? 'Referral' : 'Retail';
        if (next === auto) pending.delete(c.id);
        else pending.set(c.id, next);
        const index = [...list.children].indexOf(item);
        coachChoices();
        list.children[index].querySelector('button').focus({ preventScroll: true });
      });
      toggle.setAttribute('role', 'switch');
      toggle.setAttribute('aria-label', c.name + ' · ' + c.manager + ' · Retail');
      toggle.setAttribute('aria-checked', side === 'Retail');
      item.append(label, toggle);
      list.append(item);
    }
    $('groupCount').textContent = coaches.length
      ? retail + ' Retail · ' + (coaches.length - retail) + ' Referral · ' + pending.size + ' manual'
      : 'Load both scorecards to see coaches.';
    if (coaches.length && !list.children.length) list.append(node('p', 'No coaches match this search.'));
  }
  $('statsTab').onclick = () => settingsTab(false);
  $('teamsTab').onclick = () => settingsTab(true);
  $('cutoff').oninvalid = () => settingsTab(true);
  $('coachSearch').oninput = $('cutoff').oninput = coachChoices;
  $('coachSearch').onkeydown = e => { if (e.key === 'Enter') e.preventDefault(); };
  $('resetTeams').onclick = () => {
    pending.clear();
    $('coachSearch').value = '';
    coachChoices();
  };
  $('configure').onclick = () => {
    edit(settings);
    pending = new Map(overrides);
    $('cutoff').value = cutoff;
    $('coachSearch').value = '';
    settingsTab(false);
    coachChoices();
    show('options');
  };
  $('reset').onclick = () => edit(defaultViews());
  $('settings').onsubmit = event => {
    event.preventDefault();
    const inputs = [...$('preferences').querySelectorAll('input')];
    const draft = defaultViews();
    for (const m of metrics) {
      for (const view of modes) {
        const visible = inputs.shift().checked;
        const value = inputs.shift().value;
        draft[view][m.header] = { visible, goal: value === '' ? null : Number(value) };
      }
    }
    for (const view of modes) {
      if (!Object.values(draft[view]).some(p => p.visible)) {
        $('settingsError').textContent = 'Choose at least one stat for ' + view + '.';
        return;
      }
    }
    Object.assign(settings, draft);
    const changed = cutoff !== $('cutoff').valueAsNumber || pending.size !== overrides.size || [...pending].some(([id, side]) => overrides.get(id) !== side);
    cutoff = $('cutoff').valueAsNumber;
    overrides = pending;
    save('Views, goals and cutoff saved on this device.');
    $('options').close();
    if (data) {
      if (changed) regroup();
      else resetColumns();
    }
  };

  function intake() {
    for (const kind of ['kpi', 'wipers']) {
      const el = $(kind + 'Status');
      el.textContent = imports[kind]
        ? imports[kind].file + ' · ' + plural(imports[kind].reps.length, 'rep')
        : (kind === 'kpi' ? 'Manager / Coach / Rep' : 'Coach / Rep');
      el.closest('section').classList.toggle('ready', !!imports[kind]);
    }
    $('prompt').textContent = imports.kpi ? 'Add the Wipers export' : imports.wipers ? 'Add the KPI export' : 'Drop both Excel files here';
    $('intake').hidden = !!data;
    $('results').hidden = $('export').hidden = !data;
    $('restart').hidden = !Object.keys(imports).length;
  }
  async function load(files) {
    if (busy || !files.length || data) return;
    busy = true;
    $('browse').disabled = $('restart').disabled = true;
    $('message').textContent = 'Reading scorecards…';
    try {
      if (files.length > 2) throw Error('Choose one KPI file and one Wipers file.');
      const batch = {};
      for (const file of files) {
        if (!/\.xlsx?$/i.test(file.name)) throw Error('Choose Excel files (.xlsx or .xls).');
        const bytes = await file.arrayBuffer();
        const table = parseWorkbook(XLSX, XLSX.read(bytes, { type: 'array', cellHTML: false }));
        if (batch[table.kind]) throw Error('Both files contain the same type of scorecard. Choose one of each.');
        batch[table.kind] = { ...table, file: file.name };
      }
      Object.assign(imports, batch);
      $('message').textContent = '';
      if (imports.kpi && imports.wipers) {
        roster = buildRoster(imports.kpi, imports.wipers);
        data = splitRoster(roster, mode, cutoff, overrides);
      }
      intake();
      if (data) { choose(null); pick(); }
    } catch (error) {
      $('message').textContent = error.message || 'Check the selected exports and try again.';
    } finally {
      busy = false;
      $('browse').disabled = $('restart').disabled = false;
      $('files').value = '';
    }
  }
  $('browse').onclick = () => $('files').click();
  $('files').onchange = () => load([...$('files').files]);
  document.addEventListener('dragover', event => {
    event.preventDefault();
    if (!data) $('drop').classList.add('over');
  });
  document.addEventListener('dragleave', event => {
    if (!event.relatedTarget) $('drop').classList.remove('over');
  });
  document.addEventListener('drop', event => {
    event.preventDefault();
    $('drop').classList.remove('over');
    load([...event.dataTransfer.files]);
  });
  $('restart').onclick = () => {
    excluded.clear();
    overrides.clear();
    roster = pending = null;
    $('coachList').replaceChildren();
    imports = {};
    data = current = person = null;
    for (const id of ['grid', 'personList', 'infoGrid', 'infoText', 'infoTitle', 'identity', 'period', 'team', 'message', 'exportNote']) $(id).replaceChildren();
    $('personName').value = $('find').value = '';
    intake();
  };

  const identities = { managers: 'Manager', coaches: 'Coach', reps: 'Rep' };
  function pick() {
    $('role').value = $('personName').value = '';
    people();
    show('people');
  }
  function people() {
    const search = key($('personName').value);
    const list = $('personList');
    list.replaceChildren();
    let count = 0;
    for (const [type, role] of Object.entries(identities)) {
      if ($('role').value && $('role').value !== role) continue;
      for (const row of data[type]) {
        if (!key([row.name, row.coach, row.manager].join(' ')).includes(search)) continue;
        count++;
        if (count > 120) continue;
        const b = button('', () => choose({ type, row }));
        const text = node('span', row.name);
        const context = [type === 'reps' ? row.coach : '', type !== 'managers' ? row.manager : '', 'KPI row ' + row.row];
        text.append(node('small', context.filter(Boolean).join(' · ')));
        b.append(text, node('span', role, 'role'));
        list.append(b);
      }
    }
    if (!count) list.append(node('p', 'No matches. Try a different name or role.'));
    $('count').textContent = count > 120 ? 'First 120 of ' + count + ' · Type to narrow' : plural(count, 'match');
  }
  $('personName').oninput = $('role').onchange = people;
  $('everyone').onclick = () => choose(null);
  $('who').onclick = pick;

  function choose(selection, previousLevel) {
    excluded.clear();
    person = selection;
    $('people').close();
    $('find').value = '';
    $('level').replaceChildren();
    const types = !person ? ['reps', 'coaches', 'managers'] : person.type === 'managers' ? ['reps', 'coaches'] : ['reps'];
    for (const type of types) $('level').add(new Option(identities[type] + 's', type));
    if (types.includes(previousLevel)) $('level').value = previousLevel;
    $('level').disabled = types.length === 1;
    $('identity').textContent = person ? person.row.name : 'All teams';
    $('roleTitle').textContent = person ? identities[person.type] + '  /  Team scorecard' : 'Organization  /  Team scorecard';
    $('period').textContent = data.period || 'Scorecard export';
    const reps = scoped('reps');
    const coaches = new Set(reps.map(r => JSON.stringify([key(r.manager), key(r.coach)])));
    $('team').textContent = (person && person.type !== 'managers'
      ? (person.type === 'reps' ? 'Coach · ' + person.row.coach : 'Manager · ' + person.row.manager)
      : plural(coaches.size, 'coach')) + '  /  ' + plural(reps.length, 'rep');
    resetColumns();
  }
  function updateCoverage(list) {
    let matched, total;
    if (level === 'managers') {
      matched = list.reduce((n, r) => n + (r.wipersCoverage?.matched || 0), 0);
      total = list.reduce((n, r) => n + (r.wipersCoverage?.total || 0), 0);
    } else {
      matched = list.filter(r => r.wipersRow || r.wipersFromReps).length;
      total = list.length;
    }
    $('review').textContent = 'Wipers · ' + matched + ' / ' + total + (level === 'reps' ? ' reps' : ' coaches') + '  ›';
    $('review').classList.toggle('warning', matched < total);
  }
  function coverageLabel(row) {
    const c = row.wipersCoverage;
    if (c) return 'Wipers · ' + c.matched + '/' + c.total + ' coaches';
    if (row.wipersFromReps) return 'Wipers · From rep counts';
    return row.wipersRow ? 'Wipers row ' + row.wipersRow : row.reason || 'No Wipers match';
  }
  function scoped(type) {
    if (!person) return data[type];
    const { row } = person;
    return data[type].filter(r => key(r.manager) === key(row.manager) &&
      (person.type === 'managers' || key(r.coach) === key(row.coach)));
  }
  function rowFields() {
    const fields = [{ label: identities[level], key: 'name' }];
    if (level === 'reps') fields.push({ label: 'Coach', key: 'coach' });
    if (!person && level !== 'managers') fields.push({ label: 'Manager', key: 'manager' });
    return fields;
  }
  function selected() {
    return metrics.filter(m => settings[mode][m.header].visible);
  }
  function resetColumns() {
    if (level !== $('level').value) excluded.clear();
    level = $('level').value;
    updateCoverage(scoped(level));
    group = selected().some(m => m.rate) ? 'rates' : 'counts';
    sort = { key: 'name', asc: true };
    page = 0;
    render();
  }
  function changeGroup(which) {
    group = which;
    page = 0;
    sort = { key: 'name', asc: true };
    render();
  }
  $('rates').onclick = () => changeGroup('rates');
  $('counts').onclick = () => changeGroup('counts');
  $('level').onchange = resetColumns;
  $('showPairs').onchange = () => { page = 0; save(); render(); };
  $('find').oninput = () => render();
  $('next').onclick = () => { page++; render(); };
  $('prev').onclick = () => { page--; render(); };
  $('jump').onchange = () => { page = Number($('jump').value); render(); };

  const symbols = {
    Commercial: 'M3 21h18M5 21V4h10v17m0-12h4v12M9 8h2m-2 4h2m-2 4h2',
    Consumer: 'M3 11 12 3l9 8M5 10v11h5v-6h4v6h5V10',
    Insurance: 'M12 2 4 5v6q0 7 8 11 8-4 8-11V5zM8 12l3 3 5-6',
    Appt: 'M4 5h16v16H4zM4 10h16M8 3v4m8-4v4M8 15l3 3 5-5',
    Email: 'M3 5h18v14H3zM3 6l9 7 9-7',
    SMS: 'M3 4h18v13H9l-6 4zM7 9h10M7 12h6',
    Wipers: 'M2 8q10-7 20 0l-4 10H6zM12 18l6-8M12 18l-3-6',
    ITAC: 'M4 13v-2a8 8 0 0 1 16 0v6q0 4-8 4M4 11h3v6H4zM20 11h-3v6h3z'
  };
  function symbol(name) {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg'), path = document.createElementNS(ns, 'path');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    path.setAttribute('d', symbols[name.split(' ')[0]]);
    svg.append(path);
    return svg;
  }
  function getGoal(m) {
    const goal = settings[mode][m.header].goal;
    return goal == null ? '' : number.format(goal) + (m.rate ? '%' : '');
  }
  function measure(row, m, ranking) {
    const n = row.stats[m.header], goal = settings[mode][m.header].goal;
    const counts = m.rate && $('showPairs').checked && window.StatShell.rateCounts(row.stats, m.header);
    const pair = counts ? counts.map(v => number.format(v)).join('/') : '';
    return { text: format(n, m), rank: ranking?.get(row) ?? null, pair, met: n == null || goal == null ? null : n >= goal };
  }
  // Track source row objects so a sort, name search or repeated name cannot change a selection.
  function selectionBox(row, content) {
    const wrap = node('div', null, 'name-select');
    const box = node('input', null, 'row-select');
    box.type = 'checkbox';
    box.title = row ? 'Include ' + row.name + ' in export' : 'Select or clear all matching rows for export';
    box.setAttribute('aria-label', box.title);
    const target = row ? [row] : current.rows;
    box.onchange = () => {
      for (const item of target) box.checked ? excluded.delete(item) : excluded.add(item);
      if (!row && current.summary && current.list.length === target.length && box.checked) excluded.delete(current.summary);
      updateSelection();
    };
    if (row) current.checks.set(row, box);
    else current.selectAll = box;
    wrap.append(box, content);
    return wrap;
  }
  function updateSelection() {
    const { rows, list, summary, checks, selectAll } = current;
    const selectedRows = rows.filter(row => !excluded.has(row));
    current.exportRows = selectedRows;
    const count = selectedRows.length;
    current.exportTotal = !!summary && count > 0 && count === list.length && !excluded.has(summary);
    selectAll.checked = count > 0 && count === rows.length;
    selectAll.indeterminate = count > 0 && count < rows.length;
    selectAll.disabled = !rows.length;
    for (const [row, box] of checks) {
      box.disabled = row === summary && count !== list.length;
      box.checked = row === summary ? current.exportTotal : !excluded.has(row);
      if (row === summary) {
        box.title = box.disabled ? 'Team total requires the full team' : 'Include the team total in export';
        box.setAttribute('aria-label', box.title);
      }
      box.closest('tr').classList.toggle('excluded', !box.checked);
    }
    $('caption').textContent = count + ' of ' + rows.length + ' selected';
    $('export').disabled = !count;
    $('export').title = 'Export ' + count + ' ' + level + ' and the visible stats';
  }
  const status = val => val.met == null ? '' : val.met ? 'met' : 'miss';
  function headerCell(field, width) {
    const k = field.header || field.key, active = sort.key === k;
    const cell = node('th', null, field.key ? 'person' : '');
    cell.scope = 'col';
    if (width) cell.style.width = width + 'px';
    cell.setAttribute('aria-sort', !active ? 'none' : sort.asc ? 'ascending' : 'descending');
    const b = button('', () => {
      sort = { key: k, asc: active ? !sort.asc : !field.header };
      render();
    });
    b.title = 'Sort by ' + k;
    if (field.header) b.append(symbol(k));
    const label = node('span', field.label);
    label.append(node('i', !active ? ' ↕' : sort.asc ? ' ↑' : ' ↓'));
    b.append(label);
    if (field.header) b.append(node('small', getGoal(field) ? 'Goal ' + getGoal(field) : 'No goal'));
    cell.append(field.key === 'name' ? selectionBox(null, b) : b);
    return cell;
  }

  function tableRow(row, summary = false) {
    const isMe = row === person?.row && !summary;
    const tr = node('tr', null, summary ? 'total' : isMe ? 'mine' : '');
    for (const field of current.fields) {
      const td = node('td', null, 'person');
      if (field.key === 'name') {
        const name = summary ? 'Team total' : row.name;
        const b = button(name, () => details(row), 'name');
        b.title = row.name + ' · View all selected stats';
        const identity = node('div');
        identity.append(b);
        if (isMe) identity.append(node('small', 'You'));
        if (!summary && current.repeated.has(key(row.name))) identity.append(node('small', 'KPI row ' + row.row));
        if (row.wipersCoverage && current.columns.some(m => m.source === 'wipers')) {
          const partial = row.wipersCoverage.matched < row.wipersCoverage.total;
          identity.append(node('small', coverageLabel(row), partial ? 'coverage' : ''));
        }
        td.append(selectionBox(row, identity));
      } else {
        td.textContent = summary ? row.name : row[field.key];
        td.title = td.textContent;
      }
      tr.append(td);
    }
    for (const m of current.columns) {
      const value = measure(row, m, current.ranks.get(m.header));
      const td = node('td'), box = node('div', null, 'value ' + status(value));
      box.append(node('span', value.text));
      if (value.rank) box.append(node('small', '#' + value.rank, value.rank === 1 ? 'best' : ''));
      if (value.pair) {
        box.classList.add('with-pair');
        box.append(node('span', value.pair, 'pair'));
      }
      td.title = m.header + (value.rank ? ' · Rank ' + value.rank + ' of ' + current.ranks.get(m.header).size : '') +
        (value.met == null ? '' : value.met ? ' · Met goal' : ' · Below goal') +
        (value.pair ? ' · ' + value.pair : '') + (m.source === 'wipers' ? ' · ' + coverageLabel(row) : '');
      td.append(box);
      tr.append(td);
    }
    return tr;
  }

  const collator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });
  function compareRows(value, numeric, asc) {
    return (a, b) => {
      const x = value(a), y = value(b);
      if (x == null || y == null) return (x == null) - (y == null);
      return (asc ? 1 : -1) * (numeric ? x - y : collator.compare(x, y)) ||
        collator.compare(a.name, b.name);
    };
  }

  function render() {
    if (!data) return;
    const fields = rowFields(), list = scoped(level), chosen = selected();
    const all = chosen.filter(m => m.rate === (group === 'rates'));
    const width = $('viewport').clientWidth;
    const withPairs = group === 'rates' && $('showPairs').checked;
    const nameWidth = Math.min(withPairs ? 180 : 225, Math.max(122, Math.floor(width * .16)));
    const otherWidth = Math.min(withPairs ? 148 : 173, Math.max(118, Math.floor(width * .125)));
    const available = width - nameWidth - (fields.length - 1) * otherWidth - 4;
    $('pairControl').hidden = group !== 'rates';
    const statWidth = withPairs ? (level === 'reps' ? 134 : 160) : group === 'rates' ? 108 : 122;
    const capacity = Math.max(1, Math.floor(available / statWidth));
    const pages = Math.ceil(all.length / capacity);
    page = Math.max(0, Math.min(page, pages - 1));
    const start = page * capacity, columns = all.slice(start, start + capacity);
    const needle = key($('find').value);
    const rows = list.filter(r => !needle || [r.name, r.coach, r.manager].some(n => key(n).includes(needle)));
    const numericSort = chosen.some(m => m.header === sort.key);
    rows.sort(compareRows(row => numericSort ? row.stats[sort.key] : row[sort.key], numericSort, sort.asc));
    const seen = new Set(), repeated = new Set();
    for (const row of list) {
      const id = key(row.name);
      if (seen.has(id)) repeated.add(id);
      seen.add(id);
    }
    const summary = person?.type === 'coaches' ? person.row :
      person?.type === 'reps' ? data.coaches.find(c => key(c.coach) === key(person.row.coach) &&
        key(c.manager) === key(person.row.manager)) : null;
    current = { fields, rows, columns, summary, repeated, list, checks: new Map(),
      ranks: new Map(chosen.map(m => [m.header, ranks(list, m.header)])) };
    for (const g of ['rates','counts']) {
      $(g).setAttribute('aria-pressed', group === g);
      $(g).disabled = !chosen.some(m => m.rate === (g === 'rates'));
    }
    $('scope').textContent = mode + ' ' + level;
    $('range').textContent = (start + 1) + '–' + (start + columns.length) + ' of ' + all.length + ' ' + group;
    $('rankNote').textContent = '# Rank within group · Blanks excluded';
    $('prev').disabled = page === 0;
    $('next').disabled = page >= pages - 1;
    $('jump').parentElement.hidden = pages < 2;
    $('jump').replaceChildren();
    for (let i = 0; i < pages; i++) {
      const slice = all.slice(i * capacity, (i + 1) * capacity);
      $('jump').add(new Option((i + 1) + ' / ' + pages + ' · ' + slice[0].label, i));
    }
    $('jump').value = String(page);
    const grid = $('grid');
    grid.replaceChildren();
    grid.style.minWidth = (nameWidth + otherWidth * (fields.length - 1) + 108 * columns.length) + 'px';
    const header = grid.createTHead().insertRow();
    fields.forEach((f, i) => header.append(headerCell(f, i ? otherWidth : nameWidth)));
    columns.forEach(m => header.append(headerCell(m)));
    const body = grid.createTBody();
    if (summary && rows.length) body.append(tableRow(summary, true));
    for (const row of rows) body.append(tableRow(row));
    if (!rows.length) {
      const td = body.insertRow().insertCell();
      td.colSpan = fields.length + columns.length;
      td.textContent = 'No matches in this group.';
    }
    $('viewport').scrollTop = 0;
    const mine = grid.querySelector('.mine');
    if (mine && !$('find').value) mine.scrollIntoView({ block: 'nearest' });
    updateSelection();
  }
  let width = 0;
  new ResizeObserver(entries => {
    const next = Math.round(entries[0].contentRect.width);
    if (next && next !== width) { width = next; render(); }
  }).observe($('viewport'));

  function info(title, text, headers, rows) {
    $('infoTitle').textContent = title;
    $('infoText').textContent = text;
    const table = $('infoGrid');
    table.replaceChildren();
    const head = table.createTHead().insertRow();
    for (const h of headers) head.append(node('th', h));
    const body = table.createTBody();
    for (const row of rows) {
      const tr = body.insertRow();
      for (const value of row) tr.append(value instanceof Element ? value : node('td', value));
    }
    show('info');
  }
  function details(row) {
    const subtitle = [row.manager, row.coach, 'KPI row ' + row.row, coverageLabel(row)].filter(Boolean);
    const pairs = $('showPairs').checked;
    info(row.name, subtitle.join('  ·  '), ['Stat', 'Result', 'Goal', 'Rank', ...(pairs ? ['Counts'] : [])], selected().map(m => {
      const r = current.ranks.get(m.header), v = measure(row, m, r);
      return [m.header, node('td', v.text, status(v)), getGoal(m) || '—', v.rank ? v.rank + ' / ' + r.size : '—',
        ...(pairs ? [v.pair || '—'] : [])];
    }));
  }
  $('review').onclick = () => {
    const missing = metrics.filter(m => !data.headers.includes(m.header)).map(m => m.header);
    const text = roster.matched + ' of ' + roster.reps.length + ' reps linked across both exports by coach and rep name. ' +
      'Repeated names within one team stay separate. Manager Wipers rates use total accepted divided by total offered across linked KPI coaches in the selected group. ' +
      (missing.length ? 'Missing columns · ' + missing.join(', ') : '');
    const wipers = metrics.filter(m => m.source === 'wipers');
    const issues = data.issues.slice().sort((a, b) => b.source.localeCompare(a.source) || a.row - b.row);
    info('Match review · All teams', text + (!issues.length ? ' All rows matched.' : ''),
      ['File', 'Row', 'Name', 'Coach', 'Accepted', 'Offered', 'Rate', 'Reason'],
      issues.map(i => [i.source === 'kpi' ? 'KPI' : 'Wipers', i.row, i.name, i.coach,
        ...wipers.map(m => format(i.stats?.[m.header], m)), i.reason]));
  };

  function report() {
    // Freeze the visible columns, order and full-group ranks when opening the export dialog.
    const { columns, exportRows, exportTotal } = current;
    const hasWipers = columns.some(m => m.source === 'wipers');
    const encode = row => ({ name: row.name, coach: row.coach, manager: row.manager,
      coverage: hasWipers && row.wipersCoverage ? coverageLabel(row) : '',
      values: columns.map(m => ({ ...measure(row, m, current.ranks.get(m.header)), raw: row.stats[m.header] })) });
    return {
      title: $('identity').textContent,
      subtitle: [person ? identities[person.type] : 'Organization',
        exportRows.length + ' of ' + current.list.length + ' ' + level,
        group === 'rates' ? 'Rates' : 'Counts'].join('  ·  '),
      mode, theme, period: data.period, fields: current.fields,
      columns: columns.map(m => ({ header: m.header, label: m.label, goal: getGoal(m) })),
      rows: exportRows.map(encode), rankNote: $('rankNote').textContent,
      summary: exportTotal ? { ...encode(current.summary), name: 'Team total' } : null
    };
  }
  let snapshot;
  const exportSort = $('exportSort'), exportOrder = $('exportOrder');
  exportSort.onchange = () => {
    const key = exportSort.value;
    exportOrder.disabled = !key;
    if (!key) exportOrder.replaceChildren(new Option('As displayed', ''));
    else if (snapshot.columns.some(m => m.header === key)) {
      exportOrder.replaceChildren(new Option('Highest first', 'desc'), new Option('Lowest first', 'asc'));
    } else {
      exportOrder.replaceChildren(new Option('A to Z', 'asc'), new Option('Z to A', 'desc'));
    }
  };
  function orderedRows() {
    const key = exportSort.value;
    if (!key) return snapshot.rows;
    const index = snapshot.columns.findIndex(m => m.header === key);
    const value = index < 0 ? row => row[key] : row => row.values[index].raw;
    return snapshot.rows.slice().sort(compareRows(value, index >= 0, exportOrder.value === 'asc'));
  }
  function sheetCount() {
    const valid = $('sheetLimit').validity.valid;
    const count = valid ? Math.ceil(snapshot.rows.length / $('sheetLimit').valueAsNumber) : 0;
    $('sheetCount').textContent = valid ? plural(count, 'sheet') +
      (snapshot.summary ? ' · Includes team total' : '') : 'Enter a whole number from 1 to 40.';
    formats.forEach(b => b.disabled = !valid);
  }
  $('sheetLimit').oninput = sheetCount;
  $('export').onclick = () => {
    snapshot = report();
    exportSort.replaceChildren(new Option('Current table order', ''));
    for (const field of snapshot.fields) exportSort.add(new Option(field.label, field.key));
    for (const m of snapshot.columns) exportSort.add(new Option(m.label, m.header));
    exportSort.onchange();
    $('sheetLimit').value = rowsPerPage;
    $('exportNote').textContent = mode + ' · ' + snapshot.rows.length + ' ' + level + ' · ' + theme.name;
    $('exportColumns').textContent = snapshot.columns.map(m => m.label).join(' · ') +
      (group === 'rates' && $('showPairs').checked ? ' · Counts after rank' : '');
    sheetCount();
    $('exportStatus').textContent = '';
    show('formats');
  };
  const formats = document.querySelectorAll('[data-format]');
  $('formats').onclose = () => { snapshot = null; };
  for (const b of formats) b.onclick = async () => {
    if (!$('sheetLimit').reportValidity() || !snapshot) return;
    rowsPerPage = $('sheetLimit').valueAsNumber;
    save();
    $('sheetLimit').disabled = exportSort.disabled = exportOrder.disabled = true;
    formats.forEach(btn => btn.disabled = true);
    $('exportStatus').textContent = 'Preparing report…';
    try {
      await window.exportStatShell({ ...snapshot, rows: orderedRows(), rowsPerPage }, b.dataset.format);
      $('formats').close();
    } catch (error) {
      $('exportStatus').textContent = error.code === 'STAT_SHELL_FILE_ACCESS'
        ? 'This browser blocks local artwork. Open the full MyOne3.0 folder or print the table with Ctrl+P.'
        : error.message || 'Could not export this report. Try Print current columns.';
    } finally {
      $('sheetLimit').disabled = exportSort.disabled = false;
      exportOrder.disabled = !exportSort.value;
      formats.forEach(btn => btn.disabled = false);
    }
  };
})();

