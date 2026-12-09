export function workbookArt() {
  const canvas = document.createElement('canvas');
  canvas.width = 860;
  canvas.height = 450;
  const brush = canvas.getContext('2d');
  if (!brush) return {};
  function polygon(points, fill, stroke) {
    brush.beginPath();
    points.forEach(([x, y], index) => index ? brush.lineTo(x, y) : brush.moveTo(x, y));
    brush.closePath();
    brush.fillStyle = fill;
    brush.fill();
    if (stroke) { brush.strokeStyle = stroke; brush.lineWidth = 1; brush.stroke(); }
  }
  const glow = brush.createRadialGradient(527, 225, 22, 527, 225, 310);
  glow.addColorStop(0, '#20978085');
  glow.addColorStop(0.48, '#187c6640');
  glow.addColorStop(1, '#125a5700');
  brush.fillStyle = glow;
  brush.fillRect(0, 0, 860, 450);
  let seed = 5491;
  function random() { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; }
  for (let index = 0; index < 19000; index++) {
    const x = 110 + random() * 705;
    const y = 30 + random() * 390;
    const fade = Math.max(0, 1 - Math.hypot((x - 500) / 360, (y - 232) / 214));
    brush.fillStyle = index % 5 ? `rgba(86,186,163,${random() * fade * 0.13})` : `rgba(255,209,110,${random() * fade * 0.2})`;
    brush.fillRect(x, y, 1 + random() * 2, 1 + random() * 2);
  }
  function panel(x, y, scale, fill) {
    const p = (u, v) => [x + (u * 0.88 - v * 0.46) * scale, y + (u * 0.22 + v * 0.62) * scale];
    const corners = [p(0, 0), p(328, 0), p(328, 226), p(0, 226)];
    polygon(corners.map(([a, b]) => [a, b + 7 * scale]), '#092625', '#3b8a7b8a');
    polygon(corners, fill, '#82cebca8');
    return p;
  }
  panel(453, 155, 1.04, '#1b594ec4');
  panel(434, 137, 1.04, '#286f62d9');
  const sheetFill = brush.createLinearGradient(290, 120, 672, 306);
  sheetFill.addColorStop(0, '#e1fff1');
  sheetFill.addColorStop(1, '#81c6b5');
  const point = panel(413, 112, 1.04, sheetFill);
  polygon([point(0, 0), point(328, 0), point(328, 44), point(0, 44)], '#188571');
  for (let row = 0; row < 7; row++) for (let col = 0; col < 6; col++) {
    const x = 12 + col * 50;
    const y = 53 + row * 22;
    const alpha = 0.3 + random() * 0.26;
    polygon([point(x, y), point(x + 46, y), point(x + 46, y + 17), point(x, y + 17)], col === 3 ? `rgba(240,180,77,${alpha})` : `rgba(28,111,93,${alpha * 0.5})`);
    if (random() > 0.22) polygon([point(x + 5, y + 7), point(x + 16 + random() * 19, y + 7), point(x + 19, y + 10), point(x + 5, y + 10)], 'rgba(15,83,72,.53)');
  }
  for (const [x, y, size, text, color] of [[593, 75, 76, 'ƒx', '#d8b268'], [272, 199, 62, '↗', '#7de6c4'], [683, 306, 62, 'Σ', '#80e3c2']]) {
    brush.fillStyle = '#0b382fef';
    brush.strokeStyle = color;
    brush.lineWidth = 1.3;
    brush.beginPath();
    brush.roundRect(x, y, size, size * 0.83, 10);
    brush.fill();
    brush.stroke();
    brush.fillStyle = color;
    brush.font = `bold ${Math.round(size * 0.4)}px system-ui`;
    brush.textAlign = 'center';
    brush.textBaseline = 'middle';
    brush.fillText(text, x + size / 2, y + size * 0.43);
  }
  return { hero: canvas.toDataURL('image/png') };
}
