/* Weekly Data Builder · on-device batch import and export. */
(function (root) {
  'use strict';
  const C = root.WeeklyCore;
  const $ = id => document.getElementById(id);
  const fmt = n => n.toLocaleString('en-US');
  const pause = () => new Promise(resolve => setTimeout(resolve, 0));
  const pageSize = 25;
  function element(tag, text, className) {
    const node = document.createElement(tag);
    if (text != null) node.textContent = text;
    if (className) node.className = className;
    return node;
  }

  // Keep signed numbers numeric. Neutralize spreadsheet commands in arbitrary
  // uploaded text, including header cells, before passing a table to Excel.
  function safeCell(value) {
    const s = C.text(value);
    if (!/^\s*[=+\-@]/.test(s) && !/^[\t\r\n]/.test(s)) return s;
    if (/^[+-](?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?%?$/i.test(s)) return s;
    return "'" + s;
  }

  // Project only the requested rows. The combined data stays sparse even if
  // a late file adds columns, and changing the date never rewrites source cells.
  function tableFor(batch, iso) {
    const header = batch.header.map(safeCell);
    const stamp = iso ? C.dateInfo(iso).us : '';
    if (stamp) {
      const names = new Set(header.map(C.norm));
      let label = 'Publication date', suffix = 2;
      while (names.has(C.norm(label))) label = 'Publication date ' + suffix++;
      header.push(label);
    }
    function row(index) {
      const source = batch.rows[index];
      const cells = batch.header.map((_, i) => safeCell(source[i]));
      if (stamp) cells.push(stamp);
      return cells;
    }
    return { header, row, count: batch.rows.length };
  }

  async function outputTable(table, asCSV, progress) {
    const parts = asCSV ? [C.csv([table.header])] : [table.header];
    const size = Math.max(1, Math.min(4096, Math.floor(65536 / table.header.length)));
    for (let start = 0; start < table.count; start += size) {
      const end = Math.min(start + size, table.count);
      const chunk = [];
      for (let i = start; i < end; i++) chunk.push(table.row(i));
      if (asCSV) parts.push(new Blob([C.csv(chunk).slice(1)])); // One BOM per file.
      else for (const row of chunk) parts.push(row);
      progress(end / table.count);
      if (end < table.count) await pause();
    }
    return asCSV ? new Blob(parts, { type: 'text/csv;charset=utf-8;' }) : parts;
  }

  function mount({ checkReportFile, parseTextInWorker, downloadBlob, useCombinedSource, iconUpload, lastSaturday, setPublicationDate }) {
    const keys = ['stitchFirst','stitchSecond','stitchThird'].map($);
    const queue = [];
    let batch = null, job = null, pasteNumber = 0, page = 0;
    const drop = $('stitchDrop'), files = $('stitchFiles'), paste = $('stitchPaste');
    const stamp = $('stitchStamp'), date = $('stitchDate');
    const invalidDate = () => stamp.checked && (!date.value || !date.validity.valid);
    const headers = () => keys.map(input => C.tidy(input.value)).filter(Boolean);

    function switchWorkspace(combine) {
      $('weeklyWorkspace').hidden = combine;
      $('stitchWorkspace').hidden = !combine;
      $('openWeekly').setAttribute('aria-pressed', String(!combine));
      $('openStitch').setAttribute('aria-pressed', String(combine));
    }
    function notice(message = '', type = '') {
      const node = $('stitchStatus');
      node.textContent = message;
      node.className = 'notice global-status ' + type;
      node.hidden = !message;
    }
    function sync() {
      const busy = !!job;
      const hasKeys = keys.slice(0, 2).every(input => C.tidy(input.value));
      const count = queue.length;
      $('stitchCount').textContent = count ? fmt(count) + (count === 1 ? ' report' : ' reports') : 'No reports yet';
      $('stitchHint').textContent = !hasKeys ? 'Enter the first two headers to get started.' :
        !count && !paste.value.trim() ? 'Add files or paste a table to continue.' :
        batch ? 'Change the headers or selection and combine again to update the table.' :
        'Reports are processed one at a time on this device.';
      $('stitchBuild').disabled = busy || !hasKeys || (!count && !paste.value.trim());
      $('stitchCancel').hidden = $('stitchProgress').hidden = !busy;
      $('stitchAddPaste').disabled = busy || !paste.value.trim();
      for (const node of [...keys, drop, files, paste, stamp, date, $('stitchSaturday'), $('stitchReset'),
        $('stitchTarget'), $('openWeekly'), ...$('stitchList').querySelectorAll('button,input')]) node.disabled = busy;
      $('stitchExport').disabled = $('stitchUse').disabled = busy || !batch || invalidDate();
    }
    function invalidate(clearReports = false) {
      batch = null;
      $('stitchResult').hidden = true;
      $('stitchTable').replaceChildren();
      if (clearReports) {
        for (const item of queue) item.details = [];
        renderQueue();
      }
      notice();
      sync();
    }
    function renderQueue() {
      const list = $('stitchList');
      list.replaceChildren();
      for (const item of queue) {
        const block = element('div', null, 'stitch-item');
        const head = element('div', null, 'stitch-file');
        const remove = element('button', 'Remove', 'small ghost');
        remove.type = 'button';
        remove.setAttribute('aria-label', 'Remove ' + item.file.name);
        remove.addEventListener('click', () => {
          queue.splice(queue.indexOf(item), 1);
          invalidate(true);
        });
        head.append(element('span', item.file.name), remove);
        block.append(head);
        item.detailsNode = element('div');
        block.append(item.detailsNode);
        list.append(block);
        for (const detail of item.details) renderDetail(item, detail);
      }
    }
    function renderDetail(item, { sheet, report, error, excluded }) {
      const warning = error || excluded || report.message;
      const line = element('div', null, 'stitch-sheet' + (error ? ' error' : warning ? ' warn' : ''));
      if (sheet) {
        const label = element('label'), toggle = element('input');
        toggle.type = 'checkbox';
        toggle.checked = !excluded;
        toggle.disabled = !!job;
        toggle.addEventListener('change', () => {
          if (toggle.checked) item.excluded.delete(sheet);
          else item.excluded.add(sheet);
          invalidate();
          notice('Worksheet selection changed. Combine again to apply it.');
        });
        label.append(toggle, element('strong', sheet));
        line.append(label);
      }
      const parts = [];
      if (error) parts.push('Skipped · ' + error);
      else if (excluded) parts.push('Excluded');
      else {
        if (report.headerRow) parts.push('Header row ' + fmt(report.headerRow));
        parts.push(fmt(report.added) + ' rows');
        if (report.repeated) parts.push(fmt(report.repeated) + ' repeated headers removed');
        if (report.blanks) parts.push(fmt(report.blanks) + ' blank rows removed');
        if (report.message) parts.push(report.message);
      }
      line.append(element('span', parts.join(' · ')));
      item.detailsNode.append(line);
    }
    function enqueue(selection) {
      if (job || !selection.length) return;
      for (const file of selection) queue.push({ file, excluded: new Set(), details: [] });
      invalidate(true);
    }
    function addPaste() {
      if (!paste.value.trim() || job) return;
      const file = new File([paste.value], 'Pasted table ' + ++pasteNumber + '.txt', {type:'text/plain'});
      paste.value = '';
      enqueue([file]);
    }
    function renderTable() {
      if (!batch) return;
      $('stitchDateGroup').hidden = $('stitchDateHint').hidden = !stamp.checked;
      const grid = $('stitchTable');
      grid.replaceChildren();
      if (invalidDate()) {
        $('stitchSummary').textContent = 'Choose a publication date from 1900 to 9999.';
        $('stitchPage').textContent = '';
        $('stitchPrev').disabled = $('stitchNext').disabled = true;
        return;
      }
      const table = tableFor(batch, stamp.checked ? date.value : '');
      $('stitchSummary').textContent = fmt(table.count) + ' rows · ' + fmt(table.header.length) + ' columns';
      const start = page * pageSize, end = Math.min(table.count, start + pageSize);
      const head = element('thead'), body = element('tbody'), tr = element('tr');
      for (const label of table.header) tr.append(element('th', label));
      head.append(tr);
      for (let i = start; i < end; i++) {
        const row = element('tr');
        for (const cell of table.row(i)) row.append(element('td', cell));
        body.append(row);
      }
      grid.append(head, body);
      $('stitchPage').textContent = fmt(start + 1) + '–' + fmt(end) + ' of ' + fmt(table.count);
      $('stitchPrev').disabled = !page;
      $('stitchNext').disabled = end === table.count;
      $('stitchScroll').scrollTop = 0;
    }

    async function run(work) {
      if (job) return;
      const controller = new AbortController();
      job = controller;
      $('stitchProgress').value = 0;
      sync();
      function progress(value, label) {
        controller.signal.throwIfAborted();
        $('stitchProgress').value = value;
        if (label) notice(label);
      }
      try {
        await work(progress);
      } catch (err) {
        notice(controller.signal.aborted ? 'Canceled. Your files are still in the queue.' : err.message, 'error');
      } finally {
        job = null;
        sync();
      }
    }

    async function combine() {
      if (job) return;
      addPaste();
      invalidate(true);
      await run(async progress => {
        const names = headers();
        const result = root.WeeklyStitch.create(names);
        let used = 0, issues = 0, excluded = 0;
        for (const [index, item] of queue.entries()) {
          const { file } = item;
          const label = 'Reading ' + (index + 1) + ' of ' + queue.length + ' · ' + file.name;
          const update = fraction => progress((index + fraction) / queue.length, label);
          const record = detail => {
            item.details.push(detail);
            renderDetail(item, detail);
            if (detail.excluded) excluded++;
            else if (detail.error || detail.report.message) issues++;
            if (detail.report?.added) used++;
          };
          update(0);
          try {
            const ext = checkReportFile(file);
            const buffer = await file.arrayBuffer();
            update(0);
            const book = ext === 'xlsx' ? await root.LocalXLSX.readWorkbook(buffer, {cacheSheets:false}) : null;
            const sheets = book ? book.sheets.filter(sheet => !sheet.hidden) : [{name:''}];
            if (!sheets.length) throw new Error('No visible worksheets.');
            for (const [sheetIndex, {name:sheet}] of sheets.entries()) {
              const step = fraction => update((sheetIndex + fraction) / sheets.length);
              step(0);
              if (item.excluded.has(sheet)) {
                record({sheet, excluded:true});
                continue;
              }
              try {
                const rows = book ? await book.rows(sheet) : (await parseTextInWorker(buffer, names)).rows;
                step(0);
                const report = await result.addAsync(rows, (done, total) => step(total ? done / total : 1));
                record({sheet, report});
              } catch (err) {
                if (job.signal.aborted) throw err;
                record({sheet, error:err.message || 'Could not read this table.'});
              }
            }
          } catch (err) {
            if (job.signal.aborted) throw err;
            record({error:err.message || 'Could not read this file.'});
          }
          update(1);
          await pause();
        }
        progress(1);
        if (!result.rows.length) {
          notice('No data matched. Check the header names, column order and report details above.', 'error');
          return;
        }
        batch = result;
        page = 0;
        $('stitchResult').hidden = false;
        renderTable();
        notice(fmt(used) + (used === 1 ? ' table included.' : ' tables included.') +
          (excluded ? ' ' + fmt(excluded) + ' excluded.' : '') +
          (issues ? ' Review ' + fmt(issues) + ' skipped or partial table(s) above before exporting.' : '') +
          ' Nonblank totals and footers are kept.', issues ? '' : 'success');
      });
    }

    async function deliver(asCSV) {
      if (!batch || job || invalidDate()) return;
      await run(async progress => {
        const table = tableFor(batch, stamp.checked ? date.value : '');
        const filename = 'Combined_Data' + (stamp.checked ? '_' + date.value : '') + '.csv';
        const data = await outputTable(table, asCSV, progress);
        if (asCSV) {
          downloadBlob(data, filename);
          notice('Prepared ' + filename + ' with ' + fmt(table.count) + ' data rows.', 'success');
        } else if (useCombinedSource($('stitchTarget').value, data)) {
          switchWorkspace(false);
          $('openWeekly').focus();
        }
      });
    }

    $('openWeekly').onclick = () => switchWorkspace(false);
    $('openStitch').onclick = () => switchWorkspace(true);
    for (const key of keys) key.addEventListener('input', () => invalidate(true));
    keys[0].addEventListener('paste', event => {
      const line = event.clipboardData?.getData('text/plain').trim();
      if (!line || /[\n\r]/.test(line) || !line.includes('\t')) return;
      const cells = line.split('\t');
      if (cells.length > keys.length) return;
      event.preventDefault();
      keys.forEach((input, i) => input.value = cells[i] || '');
      invalidate(true);
    });
    drop.querySelector('.upload-icon').innerHTML = iconUpload;
    drop.onclick = () => files.click();
    files.onchange = () => { enqueue(files.files); files.value = ''; };
    for (const type of ['dragenter','dragover','dragleave','drop']) drop.addEventListener(type, event => {
      event.preventDefault();
      drop.classList.toggle('drag', !job && (type === 'dragenter' || type === 'dragover'));
      if (type === 'drop') enqueue(event.dataTransfer.files);
    });
    paste.oninput = () => invalidate();
    $('stitchAddPaste').onclick = addPaste;
    $('stitchBuild').onclick = combine;
    $('stitchCancel').onclick = () => job?.abort();
    $('stitchPrev').onclick = () => { page--; renderTable(); };
    $('stitchNext').onclick = () => { page++; renderTable(); };
    $('stitchExport').onclick = () => deliver(true);
    $('stitchUse').onclick = () => deliver(false);
    stamp.onchange = () => { renderTable(); sync(); };
    date.value = $('publicationDate').value;
    date.oninput = () => setPublicationDate(date.value);
    $('stitchSaturday').onclick = () => setPublicationDate(lastSaturday());
    $('publicationDate').addEventListener('input', () => {
      if (date.value !== $('publicationDate').value) date.value = $('publicationDate').value;
      if (stamp.checked) { renderTable(); sync(); }
    });
    $('stitchReset').onclick = () => {
      queue.length = 0;
      pasteNumber = 0;
      for (const key of keys) key.value = '';
      paste.value = '';
      $('stitchPastePanel').open = stamp.checked = false;
      $('stitchTarget').value = 'appointments';
      invalidate(true);
    };
    sync();
    $('builderSwitch').hidden = false;
  }
  root.WeeklyStitchUI = { mount };
})(globalThis);
