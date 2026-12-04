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
