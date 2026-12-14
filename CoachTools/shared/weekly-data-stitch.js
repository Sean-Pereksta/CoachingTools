/* Combine arbitrary tables locally, independently of weekly KPI and name matching. */
(function (root) {
  'use strict';
  const commonJS = typeof module !== 'undefined' && module.exports;
  const { tidy, colLabel, describeColumns, metricOf, dimKey } = commonJS ? require('./weekly-data-builder-core.js') : root.WeeklyCore;
  const key = value => tidy(value).normalize('NFKC').toLowerCase();
  const CHUNK = 8192;

  // This function also runs in the text worker. Delimiter frequency is
  // misleading for tabular exports with commas in names or dollar amounts.
  function headerDelimiter(core, text, headers) {
    if (/^sep=.\r?\n/i.test(text)) return;
    const normalize = v => core.tidy(v).normalize('NFKC').toLowerCase();
    const names = headers.map(normalize);
    for (const [line] of text.matchAll(/[^\r\n]+/g)) {
      if (!normalize(line).includes(names[0])) continue;
      for (const delimiter of ['\t', ',', ';', '|']) {
        if (!line.includes(delimiter)) continue;
        let row;
        try { row = core.parseDelimited(line, delimiter).rows[0]; }
        catch (_) { continue; } // A physical line can be part of a quoted field.
        let i = 0;
        for (const cell of row || []) {
          if (normalize(cell) === names[i] && ++i === names.length) return delimiter;
        }
      }
    }
    // WeeklyCore's normal detection remains the fallback for multiline
    // headings and files with no matching table.
  }

  // Match a subsequence of whole cells. Recognize a wrong-order table separately
  // so its rows cannot accidentally flow into a preceding valid table.
  function classify(row, wanted) {
    let matched = 0, empty = true;
    for (const value of row) {
      const name = key(value);
      if (!name) continue;
      empty = false;
      if (name === wanted[matched] && ++matched === wanted.length) return 'header';
    }
    if (empty) return 'blank';
    if (matched) {
      const remaining = wanted.slice();
      for (const value of row) {
        const at = remaining.indexOf(key(value));
        if (at >= 0) remaining.splice(at, 1);
        if (!remaining.length) return 'unordered';
      }
    }
    return 'data';
  }

  // Resolve split appointment headers only after matching the original cells.
  // Inside a table, a group band must consist entirely of segment headings
  // over metric columns. A record mentioning "Consumer" is still a record.
  function headings(source, index, previous) {
    const raw = source[index], labels = raw.map(tidy);
    const metricAt = c => /^(commercial|consumer|insurance|total)\./.test(metricOf(raw[c]));
    const bands = source.slice(Math.max(0, index - 3, (previous?.index ?? -1) + 1), index).filter(row =>
      row.some((v, c) => /^(commercial|consumer|insurance)$/i.test(tidy(v)) && metricAt(c)) &&
      (!previous || row.every((v, c) => !tidy(v) || (/^(commercial|consumer|insurance|total|overall)$/i.test(tidy(v)) && metricAt(c))))
    );
    if (bands.length) {
      const columns = describeColumns([...bands, raw], bands.length);
      for (const col of columns) {
        if (col.raw && col.label !== col.raw && /^(commercial|consumer|insurance)\./.test(col.key)) {
          labels[col.index] = col.label.replace(' \u00b7 ', ' ');
        }
      }
    } else if (previous && raw.length === previous.raw.length && raw.every((v, c) => key(v) === key(previous.raw[c]))) {
      return { labels: previous.labels, bands };
    }
    // Match the two unlabeled Opportunity layouts supported by WeeklyCore.
    // Identify these before dropping blank spacers so the old and new layouts
    // align on the same coach, representative and period, even in one batch.
    const first = labels.findIndex(Boolean);
    if ((first === 3 || first === 4) && !labels.some(v => dimKey(v) === 'name') &&
        /\.opportunities$/.test(metricOf(labels[first])) && labels.some(v => /\.appointments$/.test(metricOf(v)))) {
      const identity = first === 4 ? ['Manager','Coach','Name','Period'] : ['Coach','Name','Period'];
      labels.splice(0, first, ...identity);
    }
    return { labels, bands };
  }

  // Duplicate labels align by occurrence. Anchor unnamed columns to their
  // neighbors so a report shifted right by blank padding still lines up.
  function columnMap(section, register) {
    const used = section.labels.map(Boolean);
    for (const row of section.data) {
      for (let c = 0; c < row.length; c++) {
        if (!used[c] && tidy(row[c])) used[c] = true;
      }
    }
    const counts = new Map();
    const ids = section.labels.map(label => {
      if (!label) return null;
      const name = key(label), occurrence = (counts.get(name) || 0) + 1;
      counts.set(name, occurrence);
      return JSON.stringify([name, occurrence]);
    });
    const mapping = [];
    let left = -1, right = 0;
    for (let i = 0; i < used.length; i++) {
      if (ids[i]) {
        mapping[i] = register(ids[i], section.labels[i]);
        left = i;
      } else if (used[i]) {
        right = Math.max(right, i + 1);
        while (right < ids.length && !ids[right]) right++;
        const id = JSON.stringify([ids[left], ids[right], left < 0 ? i - right : i - left]);
        mapping[i] = register(id, 'Column ' + colLabel(i));
      }
    }
    return mapping;
  }

  function create(headers) {
    if (!Array.isArray(headers) || headers.length < 2 || headers.some(h => typeof h !== 'string' || !key(h))) {
      throw new Error('Enter at least two nonblank header names in order.');
    }
    const wanted = headers.map(key), header = [], rows = [];
    let columns = new Map(), busy = false;

    // Stage one sheet at a time. Keep only references in the first pass, then
    // map populated columns. Earlier rows never need rewriting as columns grow.
    function* stage(source) {
      if (!Array.isArray(source)) throw new Error('Expected a table of rows.');
      const report = { headerRow: null, added: 0, repeated: 0, blanks: 0, newColumns: 0, message: '' };
      const sections = [];
      let section = null, unordered = false, skipped = 0;
      for (let i = 0; i < source.length; i++) {
        const row = source[i];
        if (!Array.isArray(row)) throw new Error('Invalid data on row ' + (i + 1) + '.');
        const kind = classify(row, wanted);
        if (kind === 'header') {
          if (report.headerRow === null) report.headerRow = i + 1;
          else report.repeated++;
          const { labels, bands } = headings(source, i, section);
          // A repeated group band was provisionally included in the previous
          // block before the matching header identified it as metadata.
          if (section) for (const band of bands) {
            const at = section.data.lastIndexOf(band);
            if (at >= 0) {
              section.data.splice(at, 1);
              report.added--;
            }
          }
          section = { labels, raw: row, index: i, data: [] };
        } else if (kind === 'unordered') {
          unordered = true;
          section = null;
        } else if (kind === 'blank') {
          if (section) report.blanks++;
        } else if (section) {
          if (!section.data.length) sections.push(section);
          section.data.push(row);
          report.added++;
        } else if (unordered) {
          skipped++;
        }
        if ((i + 1) % CHUNK === 0) yield Math.floor((i + 1) / 2);
      }
      if (report.headerRow === null) {
        report.message = unordered ? 'The headers were found in a different order.' : 'No row contains all the requested headers in order.';
      } else if (!report.added) {
        report.message = 'No data rows followed the matching header.';
      } else if (skipped) {
        report.message = 'Skipped ' + skipped + ' row(s) under out-of-order headers.';
      }

      const next = new Map(columns), labels = [], pending = [];
      function register(id, label) {
        if (!next.has(id)) {
          next.set(id, next.size);
          labels.push(label);
        }
        return next.get(id);
      }
      for (const block of sections) {
        if (!block.data.length) continue;
        const mapping = columnMap(block, register);
        for (const row of block.data) {
          const output = [];
          for (let c = 0; c < row.length; c++) {
            if (mapping[c] !== undefined) output[mapping[c]] = row[c] ?? '';
          }
          pending.push(output);
          if (pending.length % CHUNK === 0) yield Math.floor((source.length + pending.length) / 2);
        }
      }
      yield source.length;
      report.newColumns = labels.length;
      for (const label of labels) header.push(label);
      for (const row of pending) rows.push(row);
      columns = next;
      return report;
    }

    function add(source) {
      if (busy) throw new Error('Wait for the previous table to finish.');
      const job = stage(source);
      let step;
      do { step = job.next(); } while (!step.done);
      return step.value;
    }

    async function addAsync(source, onProgress) {
      if (busy) throw new Error('Wait for the previous table to finish.');
      busy = true;
      try {
        const job = stage(source);
        let step = job.next();
        while (!step.done) {
          onProgress?.(step.value, source.length);
          if (step.value < source.length) await new Promise(resolve => setTimeout(resolve, 0));
          step = job.next();
        }
        return step.value;
      } finally {
        busy = false;
      }
    }
    // Missing cells are sparse. Read row[index] ?? '' up to header.length.
    return { header, rows, add, addAsync };
  }

  if (commonJS) module.exports = { create, headerDelimiter };
  else root.WeeklyStitch = { create, headerDelimiter };
})(globalThis);
