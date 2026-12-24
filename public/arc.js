// One way to draw a progress ring, after Apple's: the colour brightens toward the head, both ends are round,
// and the head casts a shadow on whatever lies just ahead of it (the empty track, or the lap below).
const NS = 'http://www.w3.org/2000/svg';
const el = (tag, attrs) => { const n = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v)); return n; };
let shadeId = 0;

// frac: how far round (1 = a full turn, more = extra laps). sweep: the part of a circle the ring uses (0.75 = open gauge).
// color(behind): the colour that far behind the head, from 0 (at the head) to 1 (a full turn back).
export function drawArc(svg, { mid, rad, width, frac, color, start = -90, sweep = 1, detail = 90 }) {
  const total = Math.min(Math.max(0, frac || 0), sweep < 1 ? 1 : 4);
  if (!(total > 0.005)) return;
  const len = 2 * Math.PI * rad;
  const at = (turns) => { const a = (turns * sweep * 360 + start) * (Math.PI / 180); return [(mid + rad * Math.cos(a)).toFixed(2), (mid + rad * Math.sin(a)).toFixed(2)]; };
  const shade = (behind) => color(Math.min(1, behind));
  // A radial gradient for the shadow, not a CSS filter: Safari ignores filters on SVG shapes.
  const gid = `arcs${++shadeId}`;
  const defs = el('defs', {}); const grad = el('radialGradient', { id: gid });
  for (const [o, a] of [[0, 0.8], [0.45, 0.5], [1, 0]]) grad.append(el('stop', { offset: o, 'stop-color': '#000', 'stop-opacity': a }));
  defs.append(grad); svg.append(defs);
  const dot = (turns, cls, r = width / 2) => { const [cx, cy] = at(turns); return el('circle', { class: cls, cx, cy, r: r.toFixed(2) }); };
  const cap = (turns, behind) => { const c = dot(turns, 'arc-cap'); c.style.fill = shade(behind); return c; };
  for (let lap = 0; lap < Math.ceil(total); lap++) {
    const end = Math.min(total, lap + 1);
    const pieces = Math.max(6, Math.round(detail * (end - lap)));
    for (let i = 0; i < pieces; i++) {
      const a = lap + ((end - lap) * i) / pieces; const b = lap + ((end - lap) * (i + 1)) / pieces;
      // Each piece overlaps the next a little, so no seams show between the shades.
      const piece = el('circle', { class: 'arc-seg', cx: mid, cy: mid, r: rad, 'stroke-dasharray': `${((b - a) * sweep * len + (i < pieces - 1 ? rad * 0.027 : 0)).toFixed(2)} ${len.toFixed(2)}`, 'stroke-dashoffset': (-(a - lap) * sweep * len).toFixed(2), transform: `rotate(${start} ${mid} ${mid})` });
      piece.style.stroke = shade(total - (a + b) / 2);
      piece.style.strokeWidth = width; // set on the element so the stylesheet's track widths don't override it
      svg.append(piece);
    }
  }
  // Past one turn the start is buried under the next lap, so it gets no cap of its own.
  if (total <= 1) svg.append(cap(0, total));
  const head = total % 1 || 1;
  const shadow = dot(head + (width * 0.27) / (len * sweep), 'arc-shade', width * 0.78);
  shadow.style.fill = `url(#${gid})`;
  svg.append(shadow, cap(head, 0));
}

// The same light-to-deep run for a ring whose colour is a CSS variable.
export const toneColor = (behind) => `color-mix(in srgb, color-mix(in srgb, var(--tone), #fff ${Math.round(18 * (1 - behind))}%), #000 ${Math.round(16 * behind)}%)`;
