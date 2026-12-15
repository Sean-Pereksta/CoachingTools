// Render the report model, including rows outside the scrolling table.
(function (root) {
  'use strict';

  const WIDTH = 1456, PDF_HEIGHT = 1030, SCALE = 2;
  const HERO = 202, HEAD = 66, ROW = 41, FOOT = 60, MARGIN = 26;
  const ink = '#17363d', muted = '#536974';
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
    const height = pdf ? PDF_HEIGHT : HERO + HEAD + ROW * rows.length + FOOT;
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
      if (wrap && ctx.measureText(s).width > width && s.includes(' ')) {
        const split = s.lastIndexOf(' ', s.length / 2);
        const at = split > 0 ? split : s.indexOf(' ');
        ctx.font = weight + ' 14px "Segoe UI", Arial, sans-serif';
        ctx.fillText(s.slice(0, at), x, y - 8, width);
        ctx.fillText(s.slice(at + 1), x, y + 8, width);
      } else ctx.fillText(s, x, y, width);
    }

    box(0, 0, WIDTH, height, '#ffffff');
    const { theme } = report;
    box(0, 0, WIDTH, HERO, theme.ink);
    const imageWidth = WIDTH * 0.66;
    const cropHeight = image.naturalWidth * HERO / imageWidth;
    ctx.drawImage(image, 0, (image.naturalHeight - cropHeight) * (theme.position || 0.44), image.naturalWidth,
      cropHeight, WIDTH - imageWidth, 0, imageWidth, HERO);
    const shade = ctx.createLinearGradient(0, 0, WIDTH, 0);
    shade.addColorStop(0.37, theme.ink);
    shade.addColorStop(0.66, theme.ink + '00');
    box(0, 0, WIDTH, HERO, shade);
    [7, 13, 20].forEach((h, i) => box(36 + i * 8, 46 - h, 5, h, theme.accent, 2));
    text('STAT SHELL   /   ' + report.mode.toUpperCase(), 70, 36, 485, 16, 700, theme.accent);
    text(report.title, 34, 85, 630, 42, 700, '#ffffff');
    text(report.subtitle, 36, 130, 600, 20, 600, '#ffffff');
    text(report.period, 36, 167, 575, 17, 500, '#edf6f7');

    const innerWidth = WIDTH - 2 * MARGIN;
    const identityWidth = Math.min(282, (innerWidth - columns.length * 128) / fields.length);
    const gridStart = MARGIN + identityWidth * fields.length;
    const colWidth = (WIDTH - MARGIN - gridStart) / columns.length;
    box(0, HERO, WIDTH, HEAD, '#f0f5f5');
    fields.forEach((field, i) => {
      text(field.label, MARGIN + identityWidth * i + 8, HERO + HEAD / 2, identityWidth - 16, 17, 700, ink);
    });
    columns.forEach((col, i) => {
      const x = gridStart + colWidth * (i + 0.5);
      text(col.label, x, HERO + (col.goal ? 21 : 33), colWidth - 10, 16, 700, ink, 'center');
      if (col.goal) text('Goal ' + col.goal, x, HERO + 45, colWidth - 10, 14, 600, muted, 'center');
    });
    rows.forEach((row, index) => {
      const y = HERO + HEAD + ROW * index;
      const mid = y + ROW / 2;
      const summary = row === report.summary;
      if (summary || index % 2) box(0, y, WIDTH, ROW, summary ? '#ddecef' : '#f7fafa');
      if (summary) box(0, y, 6, ROW, theme.ink);
      fields.forEach((field, i) => {
        text(row[field.key], MARGIN + i * identityWidth + 8, mid, identityWidth - 16, 16,
          summary || !i ? 700 : 500, !i ? ink : muted, 'left', true);
      });
      columns.forEach((col, i) => {
        const value = row.values[first + i];
        const status = value.met == null ? null : value.met ? green : rose;
        const color = status?.text || ink;
        const width = Math.min(168, colWidth - 8);
        const x = gridStart + colWidth * (i + 0.5) - width / 2;
        if (status) box(x, y + 4, width, ROW - 8, status.fill, 7);
        const tag = value.rank == null ? 0 : Math.min(48, 20 + String(value.rank).length * 7);
        text(value.text, x + (width - tag) / 2, mid, width - tag - 10, 17, 700, color, 'center');
        if (tag) {
          const tx = x + width - tag - 3;
          box(tx, mid - 11, tag, 22, status ? '#ffffffb8' : '#e7eff2', 6);
          text('#' + value.rank, tx + tag / 2, mid, tag - 5, 13, 700, color, 'center');
        }
      });
    });
    box(gridStart - 2, HERO, 1, HEAD + rows.length * ROW, '#d1e0e1');
    box(0, height - FOOT, WIDTH, 1, '#d1e0e1');
    const baseline = height - FOOT / 2;
    box(34, baseline - 6, 12, 12, green.text, 3);
    text('Met goal', 55, baseline, 90, 15, 600, green.text);
    box(153, baseline - 6, 12, 12, rose.text, 3);
    text('Below goal', 174, baseline, 100, 15, 600, rose.text);
    text(report.rankNote, 296, baseline, 686, 15, 500, muted);
    const detail = 'Rows ' + (start + 1) + '–' + end + ' of ' + report.rows.length;
    text(detail + '    /    Page ' + page + ' of ' + pages, WIDTH - 34, baseline, 400, 15, 600, ink, 'right');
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
    const pdf = format === 'pdf';
    const image = new Image();
    image.src = await artwork(report.theme.url);
    try { await image.decode(); }
    catch { throw Error('Unable to load the background. Check the local artwork and try again.'); }
    await document.fonts?.ready;
    // Keep every raster under 16 megapixels, including when the manager has hundreds of reps.
    const rowLimit = pdf ? Math.floor((PDF_HEIGHT - HERO - HEAD - FOOT) / ROW) - Number(!!report.summary) : 48;
    const groups = Math.ceil(report.columns.length / 7);
    const pages = Math.ceil(report.rows.length / rowLimit) * groups;
    const fileName = 'Stat-Shell-' + report.mode + '-' + new Date().toISOString().slice(0, 10);
    const doc = pdf ? new root.jspdf.jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' }) : null;
    const zip = !pdf && pages > 1 ? new root.JSZip() : null;
    let page = 0;
    for (let start = 0; start < report.rows.length; start += rowLimit) {
      const end = Math.min(start + rowLimit, report.rows.length);
      for (let first = 0; first < report.columns.length; first += 7) {
        const canvas = drawPage(report, image, start, end, first, first + 7, ++page, pages, pdf);
        try {
          if (doc) {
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
  };
})(window);
