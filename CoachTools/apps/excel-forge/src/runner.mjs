function element(tag, className, content) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (content != null) node.textContent = String(content);
  return node;
}

function button(label, action, kind = '') {
  const target = element('button', `btn forge-run-button ${kind}`, label);
  target.type = 'button';
  target.addEventListener('click', action);
  return target;
}

function bytesLabel(value) {
  if (value < 1024) return `${value} B`;
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`;
  return `${(value / (1024 * 1024)).toFixed(1)} MB`;
}

function download(name, bytes, type) {
  const url = URL.createObjectURL(new Blob([bytes], { type: type || 'application/octet-stream' }));
  const anchor = element('a');
  anchor.href = url;
  anchor.download = name;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 20000);
}

function dataTable(payload) {
  const wrapper = element('div', 'forge-run-table');
  const table = element('table');
  const head = element('thead');
  const line = element('tr');
  for (const header of (payload.headers || []).slice(0, 32)) line.append(element('th', '', header));
  head.append(line);
  table.append(head);
  const body = element('tbody');
  table.append(body);
  wrapper.append(table);
  const rows = payload.rows || [];
  const total = payload.totalRows || rows.length;
  const pageSize = 80;
  const pages = Math.ceil(rows.length / pageSize);
  function showPage(page) {
    const start = page * pageSize;
    const visible = rows.slice(start, start + pageSize);
    body.replaceChildren(...visible.map(row => {
      const tr = element('tr');
      for (const value of row.slice(0, 32)) tr.append(element('td', '', value ?? ''));
      return tr;
    }));
    wrapper.scrollTop = 0;
  }
  if (!payload.paginate || pages < 2) {
    showPage(0);
    const displayed = Math.min(rows.length, pageSize);
    if (total > displayed) wrapper.append(element('p', 'muted forge-run-sample', `Showing ${displayed.toLocaleString()} of ${total.toLocaleString()} rows.`));
    return wrapper;
  }

  const review = element('section', 'forge-run-review');
  const navigation = element('div', 'forge-run-pagination');
  const count = element('span', 'muted');
  count.setAttribute('aria-live', 'polite');
  let page = 0;
  const previous = button('Previous rows', () => changePage(page - 1));
  const next = button('Next rows', () => changePage(page + 1));
  function changePage(index) {
    page = Math.max(0, Math.min(index, pages - 1));
    showPage(page);
    previous.disabled = page === 0;
    next.disabled = page === pages - 1;
    const start = (page * pageSize + 1).toLocaleString();
    const end = Math.min((page + 1) * pageSize, rows.length).toLocaleString();
    count.textContent = `Rows ${start}–${end} of ${total.toLocaleString()}`;
  }
  navigation.append(previous, count, next);
  review.append(wrapper, navigation);
  if (total > rows.length) review.append(element('p', 'muted forge-run-sample', `The first ${rows.length.toLocaleString()} rows are available here. The report contains all ${total.toLocaleString()} rows.`));
  changePage(0);
  return review;
}

function numericField(field, input) {
  input.step = 'any';
  if (field.min !== '' && field.min != null) input.min = field.min;
  if (field.max !== '' && field.max != null) input.max = field.max;
  return () => input.value === '' ? null : input.valueAsNumber;
}

function renderField(field, form, error) {
  const wrapper = element('label', 'forge-run-field');
  const label = element('span', 'forge-run-field-label', field.label || field.key);
  const options = Array.isArray(field.options) ? field.options : [];
  const normalized = options.map(option => Array.isArray(option) ? option : [option, option]);
  wrapper.append(label);
  form.append(wrapper);
  if (field.type === 'checklist') {
    const choices = element('div', 'forge-run-choices');
    wrapper.replaceWith(choices);
    choices.append(label);
    const boxes = normalized.map(([value, option]) => {
      const item = element('label', 'forge-run-choice');
      const box = element('input');
      box.type = 'checkbox';
      box.checked = Array.isArray(field.default) && field.default.includes(value);
      item.append(box, element('span', '', option));
      choices.append(item);
      return { box, value };
    });
    return () => {
      const chosen = boxes.filter(item => item.box.checked).map(item => item.value);
      if (field.required && !chosen.length) { error.textContent = `Select at least one option for ${field.label}.`; throw new Error(error.textContent); }
      return chosen;
    };
  }
  const input = element(field.type === 'select' ? 'select' : field.type === 'textarea' ? 'textarea' : 'input');
  if (input.tagName === 'INPUT') input.type = ['date', 'number', 'email'].includes(field.type) ? field.type : 'text';
  input.required = Boolean(field.required);
  if (field.type === 'select') {
    for (const [value, option] of normalized) {
      const choice = element('option', '', option);
      choice.value = String(value);
      input.append(choice);
    }
  }
  if (field.default != null && field.default !== '') input.value = String(field.default);
  else if (field.value != null) input.value = String(field.value);
  if (field.placeholder) input.placeholder = String(field.placeholder);
  wrapper.append(input);
  return field.type === 'number' ? numericField(field, input) : () => input.value;
}

function attachPrompt(parent, payload, answer) {
  const title = element('h2', '', payload.title || 'Input required');
  const form = element('form', 'forge-run-form');
  const error = element('p', 'forge-run-error');
  error.setAttribute('role', 'alert');
  parent.replaceChildren(title);
  if (payload.description) parent.append(element('p', 'forge-run-description', payload.description));
  if (/^data:image\/(?:png|jpe?g|webp);base64,[A-Za-z0-9+/=\s]+$/i.test(payload.image || '')) {
    const img = element('img', 'forge-run-instruction-image');
    img.src = payload.image;
    img.alt = 'Illustration for this workflow step';
    parent.append(img);
  }
  if (payload.headers?.length) parent.append(dataTable(payload));
  if (payload.metrics) parent.append(element('p', 'muted', `${payload.metrics.filesProcessed || 0} files · ${payload.metrics.processed || 0} records processed · ${payload.metrics.warningCount || 0} warnings`));
  parent.append(form);
  let read = () => true;
  if (payload.kind === 'files') {
    const input = element('input');
    input.type = 'file';
    input.accept = '.xlsx,.csv,.tsv';
    input.multiple = Boolean(payload.multiple);
    if (payload.folder) input.setAttribute('webkitdirectory', '');
    input.required = !payload.optional;
    const picker = element('label', 'forge-run-file');
    picker.append(element('span', '', payload.folder ? 'Select folder' : payload.multiple ? 'Select files' : 'Select workbook'), input, element('small', 'muted', payload.example ? `Example: ${payload.example}` : 'XLSX, CSV, or TSV'));
    form.append(picker);
    read = async () => {
      const listed = [...input.files];
      let files = listed.filter(file => /\.(xlsx|csv|tsv)$/i.test(file.name) && !file.name.startsWith('~$'));
      const pattern = String(payload.pattern ?? '').trim().toLowerCase();
      if (pattern) files = files.filter(file => file.name.toLowerCase().includes(pattern));
      if (!files.length) throw new Error(pattern ? `Select a supported workbook whose filename contains “${payload.pattern}”.` : 'Select an XLSX, CSV, or TSV workbook.');
      if (files.length > 300) throw new Error('Select up to 300 files per request.');
      if (files.reduce((sum, file) => sum + file.size, 0) > 500 * 1024 * 1024) throw new Error('Select up to 500 MB per request. Split larger batches across multiple steps.');
      const buffers = [];
      for (const file of files) buffers.push({ name: file.name, bytes: await file.arrayBuffer() });
      return buffers;
    };
  } else if (payload.kind === 'form') {
    const readers = (payload.fields || []).map(field => [field.key, renderField(field, form, error)]);
    read = () => {
      const response = Object.fromEntries(readers.map(([key, get]) => [key, get()]));
      if (payload.dateRange && response.start > response.end) throw new Error('The end date must be on or after the start date.');
      return response;
    };
  }
  form.append(error);
  const toolbar = element('div', 'forge-run-actions');
  const submit = element('button', 'btn forge-run-button primary', payload.kind === 'confirm' ? 'Yes' : payload.kind === 'review' ? 'Approve and continue' : payload.kind === 'files' ? 'Load and continue' : 'Continue');
  submit.type = 'submit';
  toolbar.append(submit);
  let answered = false;
  function complete(value) {
    if (answered) return;
    answered = true;
    answer(value);
  }
  if (payload.kind === 'confirm' || payload.kind === 'review') toolbar.append(button(payload.kind === 'confirm' ? 'No' : 'Decline', () => complete(false)));
  if (payload.optional) toolbar.append(button('Skip this prompt', () => complete(null)));
  form.append(toolbar);
  form.addEventListener('submit', async event => {
    event.preventDefault();
    error.textContent = '';
    const buttons = [...toolbar.querySelectorAll('button')];
    buttons.forEach(control => { control.disabled = true; });
    try { complete(await read()); }
    catch (problem) { error.textContent = problem.message; buttons.forEach(control => { control.disabled = false; }); }
  });
  form.querySelector('input, select, button')?.focus();
}

export function mountRunner(container, { flow, createRun, mode = 'run', throughStepId, stepIds, breakpoints, settings, onResult, onExit }) {
  const stage = element('section', 'run-stage');
  const header = element('header', 'forge-run-header');
  const heading = element('div');
  heading.append(element('span', 'forge-run-kicker', mode === 'test' ? 'Workflow test' : 'Run flow'), element('h1', '', flow.name));
  const stop = button('Stop run', () => runtime?.stop());
  header.append(heading, stop);
  const status = element('div', 'forge-run-status');
  status.setAttribute('aria-live', 'polite');
  const stepName = element('strong', '', 'Starting background worker');
  const counts = element('span', 'muted');
  const branchStatus = element('span', 'muted');
  branchStatus.hidden = true;
  status.append(stepName, counts, branchStatus);
  const bar = element('progress', 'run-progress');
  bar.max = 1;
  bar.value = 0;
  const panel = element('section', 'run-panel');
  panel.append(element('p', 'muted', 'Preparing the workbook processing environment…'));
  const details = element('details', 'run-log');
  details.append(element('summary', '', 'Execution log'));
  const log = element('ol', 'forge-run-log-list');
  details.append(log);
  stage.append(header, status, bar, panel, details);
  container.replaceChildren(stage);
  let runtime;
  let done = false;
  let progress = 0;
  const visitedBranches = [];
  let decisionsVisited = 0;
  function onEvent(event) {
    counts.textContent = `${(event.processed || 0).toLocaleString()} records processed · ${event.filesProcessed || 0} files · ${event.warningCount || 0} warnings`;
    if (event.type === 'step') {
      stepName.textContent = `Step ${event.index + 1} of ${event.total} · ${event.title}`;
      progress = Math.max(progress, event.index / event.total);
      bar.value = progress;
      panel.replaceChildren(element('h2', '', event.title), element('p', 'muted', event.description || 'Processing in the background…'));
    }
    if (event.type === 'progress') {
      const proportion = event.workTotal ? Math.min(1, event.done / event.workTotal) : 0;
      progress = Math.max(progress, (event.index + proportion) / event.total);
      bar.value = progress;
      if (event.message) panel.lastElementChild.textContent = event.message;
    }
    if (event.type === 'branch') {
      decisionsVisited++;
      if (visitedBranches.length < 200) visitedBranches.push(event);
      branchStatus.hidden = false;
      branchStatus.textContent = event.pathId ? `Path taken: ${event.label}` : event.label;
    }
    if (event.type === 'log') {
      const item = element('li', `forge-run-log-${event.level}`, `${event.message}${event.elapsed == null ? '' : ` (${event.elapsed} ms)`}`);
      log.append(item);
      if (log.children.length > 300) log.firstChild.remove();
      if (event.level === 'error') details.open = true;
    }
  }
  function finish(result) {
    if (done) return;
    done = true;
    stop.replaceWith(button(mode === 'test' ? 'Back to editor' : 'Close run', onExit));
    const labels = { tested: 'Test complete', completed: 'Run complete', failed: 'Run failed', stopped: 'Run stopped' };
    const label = labels[result.status] || 'Run finished';
    stepName.textContent = label;
    if (result.status === 'completed' || result.status === 'tested') bar.value = 1;
    panel.replaceChildren(element('h2', '', label));
    if (result.message) panel.append(element('p', result.status === 'failed' ? 'forge-run-error' : 'muted', result.message));
    branchStatus.hidden = true;
    const branches = result.branchSelections ?? visitedBranches;
    if (branches.length) {
      const decisions = element('details', 'run-branch-details');
      decisions.open = mode === 'test';
      const total = result.branchSelectionCount ?? decisionsVisited;
      decisions.append(element('summary', '', `Decision results (${total.toLocaleString()})`));
      const list = element('ul', 'run-branch-list');
      for (const outcome of branches) {
        const row = element('li', '');
        row.append(element('strong', '', outcome.label));
        const skipped = outcome.skipped ? `${outcome.skipped} ${outcome.skipped === 1 ? 'path' : 'paths'} skipped` : '';
        row.append(element('div', 'muted', [outcome.reason, skipped].filter(Boolean).join(' · ')));
        list.append(row);
      }
      decisions.append(list);
      if (branches.length < total) decisions.append(element('p', 'muted', `Showing the first ${branches.length} decisions.`));
      panel.append(decisions);
    }
    if (result.outputs?.length) {
      const list = element('ul', 'forge-run-outputs');
      for (const output of result.outputs) {
        const row = element('li');
        const info = element('div');
        const description = [bytesLabel(output.size ?? output.bytes.byteLength), output.sheets == null ? '' : `${output.sheets} sheets`, output.records == null ? '' : `${output.records.toLocaleString()} records`].filter(Boolean).join(' · ');
        info.append(element('strong', '', output.name), element('small', 'muted', description));
        row.append(info, button('Download', () => download(output.name, output.bytes, output.type), 'primary'));
        list.append(row);
      }
      panel.append(list);
    } else if (!result.message) panel.append(element('p', 'muted', 'This run produced no downloadable files.'));
    if (mode === 'test' && result.inspector?.books?.length) {
      const sample = result.inspector.books.at(-1).sheets.at(-1);
      if (sample?.headers.length) panel.append(element('h3', '', sample.name), dataTable(sample));
    }
    panel.append(button('Download run log', () => {
      const stepLines = (result.steps || []).map(item => `${item.level} | ${item.title || ''} | ${item.message}`);
      const branchLines = branches.map(item => `decision | ${item.label} | ${item.reason}`);
      const lines = [`${flow.name} · ${label}`, result.startedAt, ...stepLines, ...branchLines];
      download('Excel-Forge-Run-Log.txt', lines.join('\n'), 'text/plain');
    }));
    onResult?.(result);
  }
  try {
    runtime = createRun(flow, { mode, throughStepId, stepIds, breakpoints, settings: { ...flow.settings, ...settings }, onEvent, onPrompt: payload => attachPrompt(panel, payload, value => {
      if (done) return;
      panel.replaceChildren(element('h2', '', 'Processing'), element('p', 'muted', 'Applying your response…'));
      runtime.answer(value);
    }) });
    runtime.result.then(finish, error => finish({ status: 'failed', message: error.message, flowName: flow.name, flowId: flow.id, errorCount: 1, steps: [], outputs: [] }));
  } catch (error) {
    finish({ status: 'failed', message: error.message, flowName: flow.name, flowId: flow.id, errorCount: 1, steps: [], outputs: [] });
  }
  return () => runtime?.stop();
}
