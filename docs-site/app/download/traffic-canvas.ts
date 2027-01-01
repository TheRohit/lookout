// Pre-render the character palette once per resize. Each frame only copies glyphs.
export function drawTraffic(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext('2d');
  const atlas = document.createElement('canvas');
  const pen = atlas.getContext('2d');
  if (!ctx || !pen) return;
  let paused = false;
  let width = 0,
    historyTime = 0,
    last = 0,
    frame = 0,
    visible = false;
  const { sin, cos, min, floor, round, exp, PI } = Math;
  const symbols = '  .·:-=+<>01#%';
  let cell = 10,
    ax = 0,
    ay = 0,
    cols = 0,
    rows = 0,
    dx = 0,
    dy = 0,
    stretch = 1;
  const paint = () => {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    // Two moving bands determine the character and opacity of each cell.
    const t = historyTime,
      scale = width < 580 ? 1.22 : width < 900 ? 1.76 : 2.7;
    for (let j = 0; j < cols; j++) {
      const u = (j + 0.5) / cols,
        x = (u - 0.5) * scale * PI * 2;
      const flow = x - t * 0.62;
      const mid =
        0.49 + 0.19 * sin(flow) + 0.118 * sin(1.68 * x + t * 0.45) + 0.035 * sin(3.9 * x - 0.85 * t);
      const cur = 0.5 - 0.235 * cos(0.88 * x + t * 0.5) + 0.125 * sin(1.56 * x - 0.32 * t);
      const band = 0.118 + 0.058 * cos(1.87 * x - 0.44 * t);
      const intensity = 0.75 + 0.25 * sin(2.3 * x - t);

      for (let i = 0; i < rows; i++) {
        // Keep the wave's proportions when the canvas is taller than the wave.
        const v = 0.5 + ((i + 0.5) / rows - 0.46) * stretch;
        const d = v - mid - 0.025 * cos(v * 12 + x * 1.7 - 0.54 * t),
          e = v - cur;
        const fold = 0.5 + 0.5 * cos(d * 21 - 2.1 * x + 0.74 * t);
        const hash =
          ((Math.imul(37767, j + 11) ^ Math.imul(171717, i + 3) ^ Math.imul(i + 2, j * 1139)) & 1023) /
          1024;
        let lum =
          0.026 +
          exp((-d * d) / (band * band)) * (0.33 + 0.47 * fold) * intensity +
          0.5 * exp(-e * e * 87) * (0.58 + 0.42 * cos(e * 22 + x - t * 0.4)) +
          0.28 * exp(-((d - 0.19) ** 2) * 91) +
          0.14 * (1 + sin(2.9 * x + v * 11 + t * 0.45)) * 0.5;
        lum = lum * (0.82 + 0.34 * hash);
        let tone = min(23, floor(lum * 24));
        if (tone < 1) continue;
        let k = min(symbols.length - 1, 1 + floor(lum * 10 + hash * 2.9));
        if (k >= 8 && k < 12) k = 8 + ((j + 13 * i + floor(t * 0.9 + hash * 4)) % 4);
        ctx.drawImage(atlas, k * ax, tone * ay, ax, ay, round(j * dx) - 1, round(i * dy) - 1, ax, ay);
      }
    }
  };

  const size = () => {
    width = canvas.clientWidth;
    const ratio = min(window.devicePixelRatio || 1, 2);
    canvas.width = round(width * ratio);
    canvas.height = round(canvas.clientHeight * ratio);
    if (!canvas.width || !canvas.height) return;

    cell = width < 600 ? 7 : width < 1000 ? 8 : 9;
    cols = Math.ceil(width / cell);
    rows = Math.ceil(canvas.clientHeight / (cell * 1.26));
    stretch = Math.max(1, canvas.clientHeight / Math.max(440, width * 0.44));
    dx = canvas.width / cols;
    dy = canvas.height / rows;
    ax = Math.ceil(dx) + 2;
    ay = Math.ceil(dy) + 2;
    atlas.width = ax * symbols.length;
    atlas.height = ay * 24;
    pen.font = '500 ' + round(1.13 * cell * ratio) + 'px ui-monospace,Menlo,monospace';
    pen.textAlign = 'center';
    pen.textBaseline = 'middle';
    for (let a = 0; a < 24; a++) {
      pen.fillStyle = 'rgba(241,238,222,' + (0.065 + 0.9 * (a / 23)) + ')';
      for (let k = 0; k < symbols.length; k++) pen.fillText(symbols[k], ax * (k + 0.5), ay * (a + 0.54));
    }

    paint();
  };
  function tick(now: number) {
    if (now - last >= 1000 / 24) {
      historyTime += min(0.075, (now - last) / 1000);
      last = now;
      paint();
    }
    frame = requestAnimationFrame(tick);
  }
  function sync() {
    cancelAnimationFrame(frame);
    if (visible && !document.hidden && !paused) {
      last = performance.now();
      frame = requestAnimationFrame(tick);
    }
  }
  const visibility = new IntersectionObserver(([item]) => {
    visible = item.isIntersecting;
    sync();
  });
  const resize = new ResizeObserver(size);
  visibility.observe(canvas);
  resize.observe(canvas);
  document.addEventListener('visibilitychange', sync);
  return {
    setPaused(value: boolean) {
      paused = value;
      sync();
    },
    dispose() {
      cancelAnimationFrame(frame);
      resize.disconnect();
      visibility.disconnect();
      document.removeEventListener('visibilitychange', sync);
    },
  };
}
