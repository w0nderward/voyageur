// Axis titles and tick labels around a chart. They are ordinary text, so a chart that stretches to fit
// the screen doesn't stretch them. `yTicks` run top to bottom and `xTicks` left to right.
export function framed(h, plot, { y, x, yTicks = null, xTicks = null }) {
  const ticks = (cls, list) => h('div', { class: cls, 'aria-hidden': 'true' }, list.map((t) => h('span', {}, t)));
  return h('figure', { class: `axes${yTicks ? ' with-y' : ''}` },
    h('div', { class: 'y-title' }, y),
    yTicks ? ticks('y-ticks', yTicks) : null,
    h('div', { class: 'plot' }, plot),
    xTicks ? ticks('x-ticks', xTicks) : null,
    h('div', { class: 'x-title' }, x));
}

export const tidy = (v) => (Math.abs(v) >= 100 ? Math.round(v) : Math.round(v * 10) / 10).toLocaleString('en-US');

// Round axis ends a step apart (1, 2, 2.5 or 5 times a power of ten), so the labels read 20, 30, 40
// and not 24.9, 37.5, 50.1.
export function niceScale(lo, hi) {
  if (lo === hi) { lo -= 1; hi += 1; }
  for (let raw = (hi - lo) / 2, i = 0; i < 40; i++) {
    const mag = 10 ** Math.floor(Math.log10(raw));
    const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((v) => v >= raw - 1e-9);
    const from = Math.floor(lo / step + 1e-9) * step;
    const fix = (v) => Number(v.toPrecision(12));
    if (from + 2 * step >= hi - 1e-9) return [fix(from), fix(from + 2 * step)];
    raw = step * 1.01;
  }
  return [lo, hi];
}
