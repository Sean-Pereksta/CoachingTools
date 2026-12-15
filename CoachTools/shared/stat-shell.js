/* Local scorecard reader. Only display preferences are written to storage. */
(() => {
  'use strict';
  const { metrics, modes, key, parseWorkbook, join, defaultViews, ranks } = window.StatShell;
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
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey) || '{}');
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
      localStorage.setItem(storageKey, JSON.stringify({ mode, theme: theme.name, settings }));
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
    if (data) resetColumns();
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
  $('configure').onclick = () => { edit(settings); show('options'); };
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
    save('Views and goals saved on this device.');
    $('options').close();
    if (data) resetColumns();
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
      if (imports.kpi && imports.wipers) data = join(imports.kpi, imports.wipers);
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

  function choose(selection) {
    person = selection;
    $('people').close();
    $('find').value = '';
    $('level').replaceChildren();
    const types = !person ? ['reps', 'coaches', 'managers'] : person.type === 'managers' ? ['reps', 'coaches'] : ['reps'];
    for (const type of types) $('level').add(new Option(identities[type] + 's', type));
    $('level').disabled = types.length === 1;
    $('identity').textContent = person ? person.row.name : 'All teams';
    $('roleTitle').textContent = person ? identities[person.type] + '  /  Team scorecard' : 'Organization  /  Team scorecard';
    $('period').textContent = data.period || 'Scorecard export';
    const reps = scoped('reps');
    const coaches = new Set(reps.map(r => JSON.stringify([key(r.manager), key(r.coach)])));
    $('team').textContent = (person && person.type !== 'managers'
      ? (person.type === 'reps' ? 'Coach · ' + person.row.coach : 'Manager · ' + person.row.manager)
      : plural(coaches.size, 'coach')) + '  /  ' + plural(reps.length, 'rep');
    const linked = reps.filter(r => r.wipersRow).length;
    $('review').textContent = 'Wipers linked  ' + linked + ' / ' + reps.length + '  ›';
    $('review').classList.toggle('warning', linked < reps.length);
    resetColumns();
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
    level = $('level').value;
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
    return { text: format(n, m), rank: ranking?.get(row) ?? null, met: n == null || goal == null ? null : n >= goal };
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
    cell.append(b);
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
        td.append(b);
        if (isMe) td.append(node('small', 'You'));
        if (!summary && current.repeated.has(key(row.name))) td.append(node('small', 'KPI row ' + row.row));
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
      td.title = m.header + (value.rank ? ' · Rank ' + value.rank + ' of ' + current.ranks.get(m.header).size : '') +
        (value.met == null ? '' : value.met ? ' · Met goal' : ' · Below goal') +
        (m.source === 'wipers' && !row.wipersRow ? ' · ' + (row.reason || 'No manager total in Wipers') : '');
      td.append(box);
      tr.append(td);
    }
    return tr;
  }

  function render() {
    if (!data) return;
    const fields = rowFields(), list = scoped(level), chosen = selected();
    const all = chosen.filter(m => m.rate === (group === 'rates'));
    const width = $('viewport').clientWidth;
    const nameWidth = Math.min(225, Math.max(122, Math.floor(width * .16)));
    const otherWidth = Math.min(173, Math.max(118, Math.floor(width * .125)));
    const available = width - nameWidth - (fields.length - 1) * otherWidth - 4;
    const capacity = Math.max(1, Math.floor(available / (group === 'rates' ? 108 : 122)));
    const pages = Math.ceil(all.length / capacity);
    page = Math.max(0, Math.min(page, pages - 1));
    const start = page * capacity, columns = all.slice(start, start + capacity);
    const needle = key($('find').value);
    const rows = list.filter(r => !needle || [r.name, r.coach, r.manager].some(n => key(n).includes(needle)));
    const numericSort = chosen.some(m => m.header === sort.key);
    const collator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });
    rows.sort((a, b) => {
      const x = numericSort ? a.stats[sort.key] : a[sort.key];
      const y = numericSort ? b.stats[sort.key] : b[sort.key];
      if (x == null || y == null) return (x == null) - (y == null);
      return (sort.asc ? 1 : -1) * (numericSort ? x - y : collator.compare(x, y)) ||
        collator.compare(a.name, b.name);
    });
    const seen = new Set(), repeated = new Set();
    for (const row of list) {
      const id = key(row.name);
      if (seen.has(id)) repeated.add(id);
      seen.add(id);
    }
    const summary = person?.type === 'coaches' ? person.row :
      person?.type === 'reps' ? data.coaches.find(c => key(c.coach) === key(person.row.coach) &&
        key(c.manager) === key(person.row.manager)) : null;
    current = { fields, rows, columns, summary, repeated, list,
      ranks: new Map(chosen.map(m => [m.header, ranks(list, m.header)])) };
    for (const g of ['rates','counts']) {
      $(g).setAttribute('aria-pressed', group === g);
      $(g).disabled = !chosen.some(m => m.rate === (g === 'rates'));
    }
    $('scope').textContent = mode + ' ' + level;
    $('caption').textContent = (needle ? rows.length + ' of ' : '') + list.length + ' ' + level;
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
    $('export').disabled = !rows.length;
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
    const subtitle = [row.manager, row.coach, row.reason, 'KPI row ' + row.row,
      row.wipersRow && 'Wipers row ' + row.wipersRow].filter(Boolean);
    info(row.name, subtitle.join('  ·  '), ['Stat', 'Result', 'Goal', 'Rank'], selected().map(m => {
      const r = current.ranks.get(m.header), v = measure(row, m, r);
      return [m.header, node('td', v.text, status(v)), getGoal(m) || '—', v.rank ? v.rank + ' / ' + r.size : '—'];
    }));
  }
  $('review').onclick = () => {
    const missing = metrics.filter(m => !data.headers.includes(m.header)).map(m => m.header);
    const text = data.matched + ' of ' + data.reps.length + ' reps linked across both exports by coach and rep name. ' +
      'Repeated names within one team stay separate. Wipers has no manager totals. ' +
      (missing.length ? 'Missing columns · ' + missing.join(', ') : '');
    const wipers = metrics.filter(m => m.source === 'wipers');
    const issues = data.issues.slice().sort((a, b) => b.source.localeCompare(a.source) || a.row - b.row);
    info('Match review · All teams', text + (!issues.length ? ' All rows matched.' : ''),
      ['File', 'Row', 'Name', 'Coach', 'Accepted', 'Offered', 'Rate', 'Reason'],
      issues.map(i => [i.source === 'kpi' ? 'KPI' : 'Wipers', i.row, i.name, i.coach,
        ...wipers.map(m => format(i.stats?.[m.header], m)), i.reason]));
  };

  function report(format) {
    const columns = format === 'pdf' ? selected().sort((a,b) => Number(b.rate) - Number(a.rate)) : current.columns;
    const encode = row => ({ name: row.name, coach: row.coach, manager: row.manager,
      values: columns.map(m => measure(row, m, current.ranks.get(m.header))) });
    return {
      title: $('identity').textContent,
      subtitle: [person ? identities[person.type] : 'Organization', $('team').textContent,
        (level !== 'reps' || $('find').value) && $('caption').textContent + ' shown'].filter(Boolean).join('  ·  '),
      mode, theme, period: data.period, fields: current.fields,
      columns: columns.map(m => ({ header: m.header, label: m.label, goal: getGoal(m) })),
      rows: current.rows.map(encode), rankNote: $('rankNote').textContent,
      summary: current.summary && { ...encode(current.summary), name: 'Team total' }
    };
  }
  $('export').onclick = () => {
    $('exportNote').textContent = mode + ' · ' + $('caption').textContent + ' · ' + theme.name +
      ' · ' + window.StatShellLayouts[theme.name].label;
    $('exportStatus').textContent = '';
    show('formats');
  };
  const formats = document.querySelectorAll('[data-format]');
  for (const b of formats) b.onclick = async () => {
    formats.forEach(btn => btn.disabled = true);
    $('exportStatus').textContent = 'Preparing report…';
    try {
      await window.exportStatShell(report(b.dataset.format), b.dataset.format);
      $('formats').close();
    } catch (error) {
      $('exportStatus').textContent = error.code === 'STAT_SHELL_FILE_ACCESS'
        ? 'This browser blocks local artwork. Open the full MyOne3.0 folder or print the table with Ctrl+P.'
        : error.message || 'Could not export this report. Try Print current columns.';
    } finally { formats.forEach(btn => btn.disabled = false); }
  };
})();

