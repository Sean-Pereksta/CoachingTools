// Render the report model, including rows outside the scrolling table.
(function (root) {
  'use strict';

  const MARGIN = 26, MAX_ROWS = 40, MAX_COLUMNS = 14;
  // Row pitch includes the space between rows. The same measurement drives pagination.
  const layouts = {
    'Summit':      { style: 'summit', row: 52, label: 'Ivory cards with mountain tabs', sheet: '#123936', rule: '#ba994c' },
    'Rainshine':   { style: 'rain', row: 46, label: 'Teal bands with rank circles', sheet: '#07566b', rule: '#38e2db' },
    'Violet hour': { style: 'violet', row: 60, label: 'Dark tiles with stacked ranks', sheet: '#23173f', rule: '#be99ff' },
    'Golden city': { style: 'city', row: 49, label: 'Gold nameplates and split cells', sheet: '#591f29', rule: '#f4a945' },
    'Field notes': { style: 'notes', row: 42, label: 'Ruled paper with margin marks', sheet: '#12383f', rule: '#ae7432' },
    'Daybreak':    { style: 'day', row: 56, label: 'Blue ribbons with tabbed scores', sheet: '#123868', rule: '#fbb43c' }
  };
  root.StatShellLayouts = layouts;
  const green = { fill: '#def5ea', text: '#096343' };
  const rose = { fill: '#ffe6e7', text: '#a32c43' };

  function download(file, name) {
    const url = URL.createObjectURL(file);
    const link = document.createElement('a');
    link.href = url;
    link.download = name;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }

  function drawPage(report, image, start, end, first, last, page, pages, pdf) {
    const rows = report.rows.slice(start, end);
    const columns = report.columns.slice(first, last);
    const fields = report.fields;
    if (report.summary) rows.unshift(report.summary);
    const { theme } = report;
    const { row: normalPitch, style, sheet, rule } = layouts[theme.name] || layouts.Summit;
    const hasPairs = rows.some(row => row.values.slice(first, last).some(v => v.pair));
    const minStat = hasPairs ? 156 : 128;
    const WIDTH = Math.max(1456, 2 * MARGIN + fields.length * 162 + columns.length * minStat);
    const pageHeight = Math.round(WIDTH * 210 / 297);
    const compact = pdf && 328 + normalPitch * rows.length > pageHeight;
    const HERO = compact ? 102 : 202, HEAD = compact ? 47 : 66, FOOT = compact ? 38 : 60;
    const pitch = compact ? Math.min(40, (pageHeight - HERO - HEAD - FOOT) / rows.length) : normalPitch;
    const height = pdf ? pageHeight : HERO + HEAD + pitch * rows.length + FOOT;
    // Keep the complete roster in one image, even for tall themes on smaller devices.
    const SCALE = Math.min(2, Math.sqrt(15900000 / (WIDTH * height)));
    const canvas = document.createElement('canvas');
    canvas.width = WIDTH * SCALE;
    canvas.height = height * SCALE;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) throw Error('The browser could not create the report image. Try a smaller team.');
    ctx.scale(SCALE, SCALE);
    ctx.textBaseline = 'middle';
    ctx.imageSmoothingQuality = 'high';

    function box(x, y, w, h, color, radius = 0) {
      ctx.fillStyle = color;
      if (!radius) return ctx.fillRect(x, y, w, h);
      ctx.beginPath();
      ctx.roundRect(x, y, w, h, radius);
      ctx.fill();
    }

    function text(value, x, y, width, size, weight, color, align = 'left', wrap = false) {
      const s = String(value ?? '');
      ctx.fillStyle = color;
      ctx.textAlign = align;
      ctx.font = weight + ' ' + size + 'px "Segoe UI", Arial, sans-serif';
      // Keep full names in narrow identity columns. Fit each line to its own cell.
      if (wrap && pitch >= 38 && ctx.measureText(s).width > width && s.includes(' ')) {
        const split = s.lastIndexOf(' ', s.length / 2);
        const at = split > 0 ? split : s.indexOf(' ');
        ctx.font = weight + ' 14px "Segoe UI", Arial, sans-serif';
        ctx.fillText(s.slice(0, at), x, y - 8, width);
        ctx.fillText(s.slice(at + 1), x, y + 8, width);
      } else ctx.fillText(s, x, y, width);
    }

    // Keep the illustration continuous behind the rows and in the open space on a short page.
    const bodyHeight = height - HERO;
    const scale = Math.max(WIDTH / image.naturalWidth, bodyHeight / image.naturalHeight);
    const sw = WIDTH / scale, sh = bodyHeight / scale;
    ctx.drawImage(image, (image.naturalWidth - sw) / 2, (image.naturalHeight - sh) / 2,
      sw, sh, 0, HERO, WIDTH, bodyHeight);
    const wash = ctx.createLinearGradient(0, HERO, 0, height);
    wash.addColorStop(0, sheet + 'cc');
    wash.addColorStop(1, sheet + '66');
    box(0, HERO, WIDTH, bodyHeight, wash);
    box(0, 0, WIDTH, HERO, theme.ink);
    const imageWidth = WIDTH * 0.66;
    const cropHeight = image.naturalWidth * HERO / imageWidth;
    ctx.drawImage(image, 0, (image.naturalHeight - cropHeight) * (theme.position || 0.44), image.naturalWidth,
      cropHeight, WIDTH - imageWidth, 0, imageWidth, HERO);
    const shade = ctx.createLinearGradient(0, 0, WIDTH, 0);
    shade.addColorStop(0.37, theme.ink);
    shade.addColorStop(0.66, theme.ink + '00');
    box(0, 0, WIDTH, HERO, shade);
    [7, 13, 20].forEach((h, i) => box(36 + i * 8, (compact ? 30 : 46) - h, 5, h, theme.accent, 2));
    text('STAT SHELL   /   ' + report.mode.toUpperCase(), 70, compact ? 21 : 36, 485, 16, 700, theme.accent);
    text(report.title, 34, compact ? 51 : 85, 630, compact ? 30 : 42, 700, '#ffffff');
    text(report.subtitle, 36, compact ? 82 : 130, 600, compact ? 16 : 20, 600, '#ffffff');
    text(report.period, compact ? 305 : 36, compact ? 21 : 167, compact ? 300 : 575, compact ? 14 : 17, 500, '#edf6f7');

    const innerWidth = WIDTH - 2 * MARGIN;
    const identityWidth = Math.min(282, (innerWidth - columns.length * minStat) / fields.length);
    const gridStart = MARGIN + identityWidth * fields.length;
    const colWidth = (WIDTH - MARGIN - gridStart) / columns.length;
    const dark = style === 'violet' || style === 'rain';
    const ink = dark ? '#ffffff' : theme.ink;
    const secondary = dark ? '#e5f3ff' : '#415166';
    const head = style === 'notes' ? '#fff8e8' : theme.ink;
    const heading = style === 'notes' ? theme.ink : '#ffffff';
    box(0, HERO, WIDTH, HEAD, head);
    box(0, HERO, WIDTH, 2, theme.accent);
    box(0, HERO + HEAD - 2, WIDTH, 2, rule);
    function fieldStart(i) {
      return MARGIN + identityWidth * i + (!compact && i === 0 && style === 'summit' ? 40 : 10);
    }
    fields.forEach((field, i) => {
      text(field.label, fieldStart(i), HERO + HEAD / 2, identityWidth - 24, 17, 700, heading);
    });
    columns.forEach((col, i) => {
      const x = gridStart + colWidth * (i + 0.5);
      text(col.label, x, HERO + HEAD / 2 - (col.goal ? compact ? 9 : 12 : 0), colWidth - 10, compact ? 15 : 16, 700, heading, 'center');
      if (col.goal) text('Goal ' + col.goal, x, HERO + HEAD / 2 + (compact ? 9 : 12), colWidth - 10, compact ? 13 : 14, 600,
        style === 'notes' ? '#845520' : theme.accent, 'center');
    });

    // Row shapes are independent of cell values, including blanks and team summaries.
    function rowBase(y, index, total) {
      const mid = y + pitch / 2;
      if (compact) {
        const gap = style === 'notes' ? 0 : style === 'rain' ? 1 : 2;
        const height = pitch - gap;
        const top = y + gap / 2;
        if (style === 'violet') {
          box(14, top, gridStart - 17, height, total ? '#695089' : '#281c48f5', 4);
        } else if (style === 'rain') {
          box(0, top, WIDTH, height, total ? '#08675c' : index % 2 ? '#074458ef' : '#082e44ef');
        } else {
          const cream = style === 'notes' || style === 'summit';
          const paper = cream ? ['#fffcf5fa', '#f5f1e5fa'] : ['#fffffff7', '#edf5fcfa'];
          box(14, top, WIDTH - 28, height, total ? '#ffedbd' : paper[index % 2], style === 'summit' ? 6 : 0);
          if (style === 'day') box(14, top, identityWidth + 5, height, theme.ink, 3);
          if (style === 'city') box(14, top, gridStart - 15, height, total ? '#ffc661' : '#ffe7b4', 3);
          if (style === 'notes') {
            box(14, y + pitch - 1, WIDTH - 28, 1, '#b9c6bf');
            for (let c = 0; c < columns.length; c++) box(gridStart + c * colWidth, y, 1, pitch, '#ded5bf');
          }
        }
        box(14, top, total ? 9 : 4, height, rule, 2);
        return;
      }
      switch (style) {
        case 'summit': {
          box(14, y + 4, WIDTH - 28, pitch - 8, total ? '#ffedbd' : '#fffcf3f5', 11);
          box(22, mid - 15, 32, 30, theme.ink, 8);
          // A pair of peaks marks the start of each name card.
          ctx.beginPath();
          ctx.moveTo(26, mid + 7);
          ctx.lineTo(34, mid - 5);
          ctx.lineTo(37, mid);
          ctx.lineTo(42, mid - 8);
          ctx.lineTo(51, mid + 7);
          ctx.fillStyle = total ? theme.accent : '#b1d8cd';
          ctx.fill();
          box(gridStart - 2, y + 11, 1, pitch - 22, '#c7c6ab');
          break;
        }
        case 'rain':
          box(0, y, WIDTH, pitch - 1, total ? '#08675c' : index % 2 ? '#074458e8' : '#082e44e8');
          box(0, y, total ? 11 : 5, pitch - 1, rule);
          box(gridStart - 3, y + 6, 2, pitch - 12, '#77d4d591');
          break;
        case 'violet':
          box(14, y + 3, gridStart - 18, pitch - 6, total ? '#695089' : '#281c48f2', 10);
          box(23, y + 13, 4, pitch - 26, total ? theme.accent : rule, 2);
          break;
        case 'city':
          box(14, y + 3, gridStart - 15, pitch - 6, total ? '#ffc661' : '#ffe7b4', 4);
          box(14, y + 3, 9, pitch - 6, rule, 3);
          box(gridStart + 3, y + 3, WIDTH - gridStart - 17, pitch - 6, '#fffaf2f7', 4);
          break;
        case 'notes':
          box(14, y, WIDTH - 28, pitch, total ? '#f7e0ad' : '#fffaecfa');
          box(14, y + pitch - 1, WIDTH - 28, 1, '#b9c6bf');
          box(25, y, 1, pitch, '#c67457');
          box(gridStart - 1, y, 1, pitch, '#c67457');
          for (let c = 1; c < columns.length; c++) box(gridStart + c * colWidth, y, 1, pitch, '#e1dac7');
          break;
        case 'day':
          box(14, y + 4, WIDTH - 28, pitch - 8, total ? '#fff1c1' : '#f2f9fff7', 8);
          box(14, y + 4, identityWidth + 5, pitch - 8, theme.ink, 8);
          box(14, y + 4, 7, pitch - 8, rule, 3);
          break;
      }
    }

    function stat(value, x, mid, width) {
      const status = value.met == null ? null : value.met ? green : rose;
      const tag = value.rank == null ? '' : '#' + value.rank;
      const tagWidth = tag ? Math.min(50, 14 + tag.length * 7) : 0;
      const startX = x - width / 2;
      const color = status?.text || ink;
      const firstRank = value.rank === 1;
      if (compact || value.pair) {
        // Inline slots keep counts immediately after the original group rank in every theme.
        const h = Math.min(pitch - 4, compact ? 26 : 34);
        const pairWidth = value.pair ? Math.min(width * .46, 14 + value.pair.length * 7) : 0;
        const valueWidth = width - tagWidth - pairWidth;
        const light = style === 'violet';
        const fill = light ? !status ? '#342555fa' : value.met ? '#12463ffa' : '#59213efa'
          : status?.fill || (style === 'rain' ? '#22556c' : style === 'day' ? '#e0edff' : null);
        const fg = light ? !status ? '#efeaff' : value.met ? '#92ffcf' : '#ffb8ce' : color;
        if (style === 'notes' || style === 'city') {
          if (status) box(startX, mid - h / 2, 3, h, color, 1);
        } else if (fill) {
          box(startX, mid - h / 2, width, h, fill, style === 'rain' ? h / 2 : 4);
        }
        text(value.text, startX + valueWidth / 2, mid, valueWidth - 6, compact ? 14 : 17, 700, fg, 'center');
        if (tag) {
          const tx = startX + valueWidth;
          const tagHeight = Math.min(h, 22);
          box(tx, mid - tagHeight / 2, tagWidth, tagHeight, firstRank ? '#ffdf90' : style === 'day' ? theme.ink : '#ffffffea',
            style === 'rain' ? tagHeight / 2 : 4);
          text(tag, tx + tagWidth / 2, mid, tagWidth - 3, compact ? 12 : 13, 700,
            !firstRank && style === 'day' ? '#fff' : theme.ink, 'center');
        }
        if (pairWidth) text(value.pair, startX + width - pairWidth / 2, mid, pairWidth - 4,
          compact ? 13 : 14, 600, fg, 'center');
        return;
      }
      if (style === 'violet') {
        const fill = !status ? '#342555f5' : value.met ? '#12463ff5' : '#59213ef5';
        const light = !status ? '#efeaff' : value.met ? '#92ffcf' : '#ffb8ce';
        box(startX, mid - 27, width, 54, fill, 9);
        text(value.text, x, mid - (tag ? 9 : 0), width - 14, 19, 700, light, 'center');
        if (tag) text(tag, x, mid + 12, width - 16, 14, 650, firstRank ? theme.accent : '#f6f1ff', 'center');
        return;
      }
      if (style === 'rain') {
        box(startX, mid - 16, width, 32, status?.fill || '#22556c', 16);
        if (tag) {
          box(startX + 3, mid - 13, tagWidth, 26, firstRank ? '#ffdb86' : '#ffffffed', 13);
          text(tag, startX + 3 + tagWidth / 2, mid, tagWidth - 5, 13, 700, theme.ink, 'center');
        }
        text(value.text, x + tagWidth / 2, mid, width - tagWidth - 13, 17, 700, color, 'center');
        return;
      }
      if (style === 'notes') {
        if (status) box(startX + 6, mid + 11, width - tagWidth - 17, 3, color, 1);
        text(value.text, x - tagWidth / 2, mid - 1, width - tagWidth - 10, 17, 700, color, 'center');
        if (tag) text(tag, x + width / 2 - 6, mid, tagWidth, 14, 650, firstRank ? '#86570c' : secondary, 'right');
        return;
      }
      if (style === 'city') {
        if (status) box(startX, mid - 15, 5, 30, color, 2);
        text(value.text, startX + 11, mid, width - tagWidth - 16, 17, 700, color);
        if (tag) {
          const tx = startX + width - tagWidth;
          box(tx, mid - 13, tagWidth, 26, firstRank ? '#ffce75' : status?.fill || '#f4e5d6', 4);
          text(tag, tx + tagWidth / 2, mid, tagWidth - 4, 14, 700, firstRank ? theme.ink : color, 'center');
        }
        return;
      }
      if (style === 'day') {
        box(startX, mid - 16, width, 32, status?.fill || '#e0edff', 6);
        if (tag) {
          const tx = startX + width - tagWidth;
          box(tx, mid - 16, tagWidth, 32, firstRank ? theme.accent : theme.ink, 5);
          text(tag, tx + tagWidth / 2, mid, tagWidth - 5, 14, 700, firstRank ? theme.ink : '#fff', 'center');
        }
        text(value.text, x - tagWidth / 2, mid, width - tagWidth - 7, 18, 700, color, 'center');
        return;
      }
      if (status) box(startX, mid - 16, width, 32, status.fill, 7);
      text(value.text, x - tagWidth / 2, mid, width - tagWidth - 10, 17, 700, color, 'center');
      if (tag) {
        const tx = startX + width - tagWidth - 4;
        box(tx, mid - 11, tagWidth, 22, firstRank ? '#ffdf90' : '#ffffffde', 6);
        text(tag, tx + tagWidth / 2, mid, tagWidth - 5, 13, 700, firstRank ? theme.ink : color, 'center');
      }
    }

    rows.forEach((row, index) => {
      const y = HERO + HEAD + pitch * index;
      const mid = y + pitch / 2;
      const summary = row === report.summary;
      rowBase(y, index, summary);
      fields.forEach((field, i) => {
        const left = fieldStart(i);
        const right = MARGIN + (i + 1) * identityWidth - 12;
        const nameInk = style === 'day' ? '#ffffff' : ink;
        const coverage = !i && row.coverage;
        if (coverage && pitch >= 38) {
          text(row[field.key], left, mid - 8, right - left, 15, 700, nameInk);
          text(coverage, left, mid + 8, right - left, 12, 500, nameInk);
        } else {
          text(row[field.key], left, mid, right - left - (coverage ? 112 : 0), compact ? 14 : 16,
            summary || !i ? 700 : 500, i ? secondary : nameInk, 'left', true);
          if (coverage) text(coverage, right, mid, 108, 12, 500, nameInk, 'right');
        }
      });
      columns.forEach((col, i) => {
        const center = gridStart + colWidth * (i + 0.5);
        stat(row.values[first + i], center, mid, Math.min(198, colWidth - 8));
      });
    });
    box(0, height - FOOT, WIDTH, FOOT, theme.ink);
    box(0, height - FOOT, WIDTH, 2, theme.accent);
    const baseline = height - FOOT / 2;
    box(34, baseline - 6, 12, 12, '#85efba', 3);
    text('Met goal', 55, baseline, 90, 15, 600, '#fff');
    box(153, baseline - 6, 12, 12, '#ffabb8', 3);
    text('Below goal', 174, baseline, 100, 15, 600, '#fff');
    text(report.rankNote, 296, baseline, 686, 15, 500, '#edf5ff');
    const detail = 'Rows ' + (start + 1) + '-' + end + ' of ' + report.rows.length;
    text(detail + '    /    Page ' + page + ' of ' + pages, WIDTH - 34, baseline, 400, 15, 600, '#fff', 'right');
    return canvas;
  }

  async function artwork(url) {
    if (location.protocol !== 'file:') return url;
    if (!root.StatShellArt) {
      await new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = '../shared/stat-shell-art.js';
        script.onload = resolve;
        script.onerror = () => reject(Error('Missing offline artwork. Extract the complete CoachTools folder.'));
        document.head.append(script);
      });
    }
    return root.StatShellArt[url] || url;
  }

  root.exportStatShell = async function (report, format) {
    if (!report.rows.length || !report.columns.length) throw Error('Choose a stat and at least one person to export.');
    const pdf = format === 'pdf', print = format === 'print';
    const printPages = print ? document.createElement('section') : null;
    const image = new Image();
    image.src = await artwork(report.theme.url);
    try { await image.decode(); }
    catch { throw Error('Unable to load the background. Check the local artwork and try again.'); }
    await document.fonts?.ready;
    const rowLimit = Number.isInteger(report.rowsPerPage)
      ? Math.min(MAX_ROWS, Math.max(1, report.rowsPerPage)) : MAX_ROWS;
    const groups = Math.ceil(report.columns.length / MAX_COLUMNS);
    const pages = Math.ceil(report.rows.length / rowLimit) * groups;
    const fileName = 'Stat-Shell-' + report.mode + '-' + report.theme.name.replace(/ /g, '-') + '-' + new Date().toISOString().slice(0, 10);
    const doc = pdf ? new root.jspdf.jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' }) : null;
    const zip = !pdf && !print && pages > 1 ? new root.JSZip() : null;
    let page = 0;
    for (let start = 0; start < report.rows.length; start += rowLimit) {
      const end = Math.min(start + rowLimit, report.rows.length);
      for (let first = 0; first < report.columns.length; first += MAX_COLUMNS) {
        const canvas = drawPage(report, image, start, end, first, first + MAX_COLUMNS, ++page, pages, pdf || print);
        try {
          if (print) {
            const sheet = new Image();
            sheet.src = canvas.toDataURL('image/jpeg', 0.96);
            await sheet.decode();
            printPages.append(sheet);
          } else if (doc) {
            if (page > 1) doc.addPage();
            const size = doc.internal.pageSize;
            const quality = 0.96;
            doc.addImage(canvas.toDataURL('image/jpeg', quality), 'JPEG', 0, 0, size.getWidth(), size.getHeight());
          } else {
            const png = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
            if (!png) throw Error('Image creation failed. Try exporting a smaller team.');
            if (zip) zip.file(fileName + '-' + String(page).padStart(3, '0') + '.png', png);
            else download(png, fileName + '.png');
          }
        } catch (error) {
          if (error.name !== 'SecurityError') throw error;
          const blocked = Error('The browser blocked artwork from a local file. Open Stat Shell through MyOne or use Print.');
          blocked.code = 'STAT_SHELL_FILE_ACCESS';
          throw blocked;
        } finally {
          canvas.width = canvas.height = 0;
        }
        if (page < pages) await new Promise(resolve => setTimeout(resolve, 0));
      }
    }
    if (doc) download(doc.output('blob'), fileName + '.pdf');
    if (zip) download(await zip.generateAsync({ type: 'blob' }), fileName + '.zip');
    if (print) {
      printPages.id = 'statShellPrint';
      document.body.append(printPages);
      const cleanup = () => printPages.remove();
      root.addEventListener('afterprint', cleanup, { once: true });
      try { root.print(); }
      catch (error) { cleanup(); throw error; }
    }
  };
})(window);
