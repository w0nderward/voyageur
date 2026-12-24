// Reads activity files (GPX, TCX, FIT, optionally gzipped, or a Strava export ZIP) on the device.
// Only a summary and a thinned-out track are uploaded.
import { listZip, entryData } from './apple-health.js';

const RACES = [['5k', 5000], ['10k', 10000], ['half', 21097.5], ['marathon', 42195]];
const MAX_POINTS = 1500;
const FIT_EPOCH = 631065600;

const metres = (a, b) => {
  const rad = Math.PI / 180;
  const h = Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((b.lon - a.lon) * rad) / 2) ** 2;
  return 12742000 * Math.asin(Math.min(1, Math.sqrt(h)));
};
const number = (s) => (s === undefined || s === null || s === '' || !Number.isFinite(Number(s)) ? null : Number(s));
const tag = (xml, name) => xml.match(new RegExp(`<(?:[\\w-]+:)?${name}(?:\\s[^>]*)?>([^<]*)<`))?.[1]?.trim();
const unescape = (s) => s?.replace(/<!\[CDATA\[|\]\]>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');

export function sportOf(raw) {
  const k = String(raw || '').toLowerCase();
  if (/run|^9$/.test(k)) return 'run';
  if (/rid|bik|cycl|^1$/.test(k)) return 'ride';
  if (/hik/.test(k)) return 'hike';
  if (/walk/.test(k)) return 'walk';
  if (/swim/.test(k)) return 'swim';
  if (/row|kayak|paddl/.test(k)) return 'row';
  if (/ski|snow/.test(k)) return 'ski';
  return 'other';
}

export function parseGpx(xml) {
  const points = [];
  for (const m of xml.matchAll(/<trkpt\b([^>]*?)(?:\/>|>([\s\S]*?)<\/trkpt>)/g)) {
    const lat = number(m[1].match(/\blat=["']([^"']+)/)?.[1]);
    const lon = number(m[1].match(/\blon=["']([^"']+)/)?.[1]);
    const t = Date.parse(tag(m[2] || '', 'time') || '') / 1000;
    if (Number.isFinite(t)) points.push({ t, lat, lon, ele: number(tag(m[2], 'ele')), hr: number(tag(m[2], 'hr')) });
  }
  const trk = xml.slice(xml.indexOf('<trk'));
  const head = trk.slice(0, Math.max(0, trk.indexOf('<trkseg')));
  return { points, sport: tag(head, 'type'), name: unescape(head.match(/<name>([\s\S]*?)<\/name>/)?.[1]?.trim()) };
}

export function parseTcx(xml) {
  const points = [];
  for (const m of xml.matchAll(/<Trackpoint\b[^>]*>([\s\S]*?)<\/Trackpoint>/g)) {
    const b = m[1];
    const t = Date.parse(tag(b, 'Time') || '') / 1000;
    if (!Number.isFinite(t)) continue;
    points.push({ t, lat: number(tag(b, 'LatitudeDegrees')), lon: number(tag(b, 'LongitudeDegrees')), ele: number(tag(b, 'AltitudeMeters')), dist: number(tag(b, 'DistanceMeters')), hr: number(b.match(/<HeartRateBpm[^>]*>\s*<Value>(\d+)/)?.[1]) });
  }
  const kcal = [...xml.matchAll(/<Calories>(\d+)<\/Calories>/g)].reduce((s, m) => s + Number(m[1]), 0);
  return { points, sport: xml.match(/<Activity\s+Sport=["']([^"']+)/)?.[1], kcal: kcal || null };
}

// The FIT binary format: definition messages describe the layout of the data messages that follow.
export function parseFit(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length < 14 || String.fromCharCode(...bytes.subarray(8, 12)) !== '.FIT') throw new Error('Not a FIT file');
  let at = bytes[0];
  const end = Math.min(bytes.length, at + view.getUint32(4, true));
  const defs = new Map();
  const points = [];
  const out = { points, sport: null, kcal: null, sets: [], titles: [] };
  let lastTime = 0;
  const read = (offset, size, little, signed) => {
    if (size === 1) return signed ? view.getInt8(offset) : view.getUint8(offset);
    if (size === 2) return signed ? view.getInt16(offset, little) : view.getUint16(offset, little);
    return signed ? view.getInt32(offset, little) : view.getUint32(offset, little);
  };
  const SPORTS = { 1: 'run', 2: 'ride', 5: 'swim', 11: 'walk', 15: 'row', 17: 'hike', 12: 'ski', 13: 'ski' };
  while (at < end) {
    const header = bytes[at++];
    const compressed = (header & 0x80) !== 0;
    if (!compressed && header & 0x40) {
      const little = bytes[at + 1] === 0;
      const global = view.getUint16(at + 2, little);
      const n = bytes[at + 4];
      at += 5;
      const fields = [];
      for (let i = 0; i < n; i++, at += 3) fields.push({ num: bytes[at], size: bytes[at + 1] });
      let extra = 0;
      if (header & 0x20) { const d = bytes[at++]; for (let i = 0; i < d; i++, at += 3) extra += bytes[at + 1]; }
      defs.set(header & 0x0f, { global, little, fields, extra });
      continue;
    }
    const def = defs.get(compressed ? (header >> 5) & 3 : header & 0x0f);
    if (!def) throw new Error('This FIT file is damaged');
    const v = {};
    for (const f of def.fields) {
      if (at + f.size > end) return out;
      const text = def.global === 264 && f.num === 2; // the name of a custom exercise
      const list = def.global === 225 && (f.num === 7 || f.num === 8); // best guess first
      if (text) {
        v[f.num] = new TextDecoder().decode(bytes.subarray(at, at + f.size)).split('\0')[0].trim();
      } else if (list && f.size >= 2) {
        const x = view.getUint16(at, def.little);
        if (x !== 0xffff) v[f.num] = x;
      } else if ([1, 2, 4].includes(f.size)) {
        const signed = def.global === 20 && (f.num === 0 || f.num === 1);
        const x = read(at, f.size, def.little, signed);
        const invalid = signed ? 0x7fffffff : f.size === 1 ? 0xff : f.size === 2 ? 0xffff : 0xffffffff;
        if (x !== invalid) v[f.num] = x;
      }
      at += f.size;
    }
    at += def.extra;
    let time = v[253];
    if (compressed) { const offset = header & 0x1f; time = lastTime + ((offset - (lastTime & 0x1f) + 32) & 0x1f); }
    if (time !== undefined) lastTime = time;
    if (def.global === 20 && time !== undefined) {
      const alt = v[78] ?? v[2];
      points.push({ t: time + FIT_EPOCH, lat: v[0] === undefined ? null : v[0] * (180 / 2 ** 31), lon: v[1] === undefined ? null : v[1] * (180 / 2 ** 31), dist: v[5] === undefined ? null : v[5] / 100, ele: alt === undefined ? null : alt / 5 - 500, hr: v[3] ?? null });
    } else if (def.global === 225) {
      out.sets.push({ active: v[5] === 1, reps: v[3] ?? null, kg: v[4] === undefined ? null : v[4] / 16, category: v[7] ?? null, name: v[8] ?? null });
    } else if (def.global === 264) {
      out.titles.push({ category: v[0] ?? null, name: v[1] ?? null, title: v[2] || null });
    } else if (def.global === 18) {
      out.sport = SPORTS[v[5]] || 'other';
      out.kcal = v[11] ?? null;
    }
  }
  return out;
}

// Shortest time covering each race distance anywhere inside the activity.
export function bestEfforts(points) {
  const out = {};
  for (const [key, target] of RACES) {
    let best = Infinity;
    for (let i = 0, j = 1; j < points.length; j++) {
      while (i < j && points[j].dist - points[i + 1].dist >= target) i += 1;
      const covered = points[j].dist - points[i].dist;
      if (covered < target) continue;
      // Trim the part of the first step that is beyond the distance.
      const step = points[i + 1].dist - points[i].dist;
      const trim = step > 0 ? ((covered - target) / step) * (points[i + 1].t - points[i].t) : 0;
      best = Math.min(best, points[j].t - points[i].t - trim);
    }
    // Faster than 2:30 per km means a GPS jump, not a record.
    if (Number.isFinite(best) && best >= (target / 1000) * 150) out[key] = Math.round(best);
  }
  return out;
}

export function summarise({ points: raw, sport, name, kcal }) {
  const points = raw.filter((p, i) => i === 0 || p.t > raw[i - 1].t);
  if (points.length < 2) return null;
  let total = 0;
  let moving = 0;
  let climb = 0;
  let floor = null;
  let last = null;
  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    const prev = points[i - 1];
    if (p.lat === 0 && p.lon === 0) { p.lat = null; p.lon = null; }
    if (p.dist == null) {
      if (p.lat != null && last) total += metres(last, p);
      p.dist = total;
    } else total = Math.max(total, p.dist);
    p.dist = total;
    if (p.lat != null) last = p;
    // Long gaps in the recording are pauses.
    if (prev && p.t - prev.t <= 30) moving += p.t - prev.t;
    if (p.ele != null) {
      if (floor === null || p.ele < floor) floor = p.ele;
      else if (p.ele - floor >= 3) { climb += p.ele - floor; floor = p.ele; }
    }
  }
  const first = points[0];
  const elapsed = points[points.length - 1].t - first.t;
  const start = new Date(first.t * 1000);
  const pad = (n) => String(n).padStart(2, '0');
  const hr = points.filter((p) => p.hr > 0);
  const kind = sportOf(sport);
  const every = Math.max(1, Math.ceil(points.length / MAX_POINTS));
  const round = (v, d) => (v == null ? null : Math.round(v * 10 ** d) / 10 ** d);
  return {
    sport: kind,
    name: name || null,
    start_utc: Math.round(first.t),
    elapsed_s: Math.round(elapsed),
    local_date: `${start.getFullYear()}-${pad(start.getMonth() + 1)}-${pad(start.getDate())}`,
    local_time: `${pad(start.getHours())}:${pad(start.getMinutes())}`,
    duration_s: Math.round(moving || elapsed),
    distance_m: total > 0 ? Math.round(total) : null,
    elevation_m: points.some((p) => p.ele != null) ? Math.round(climb) : null,
    avg_hr: hr.length ? Math.round(hr.reduce((s, p) => s + p.hr, 0) / hr.length) : null,
    kcal: kcal || null,
    points: points.filter((_, i) => i % every === 0 || i === points.length - 1).map((p) => [Math.round(p.t - first.t), round(p.lat, 5), round(p.lon, 5), Math.round(p.dist), round(p.ele, 1), p.hr || null]),
    efforts: kind === 'run' ? bestEfforts(points) : {},
  };
}

const inflate = async (bytes, format) => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream(format))).arrayBuffer());

async function readOne(name, bytes, extra = {}) {
  let n = name.toLowerCase();
  if (n.endsWith('.gz')) { bytes = await inflate(bytes, 'gzip'); n = n.slice(0, -3); }
  if (bytes.length > 60 * 1024 * 1024) throw new Error('File is too large');
  const text = () => new TextDecoder().decode(bytes).trimStart();
  const parsed = n.endsWith('.fit') ? parseFit(bytes) : n.endsWith('.gpx') ? parseGpx(text()) : n.endsWith('.tcx') ? parseTcx(text()) : null;
  if (!parsed) throw new Error('Not a GPX, TCX or FIT file');
  return summarise({ ...parsed, name: extra.name || parsed.name, sport: extra.sport || parsed.sport });
}

export function parseCsv(text) {
  const rows = [[]];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch !== '"') cell += ch; else if (text[i + 1] === '"') { cell += '"'; i += 1; } else quoted = false;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') { rows.at(-1).push(cell); cell = ''; }
    else if (ch === '\n') { rows.at(-1).push(cell.replace(/\r$/, '')); cell = ''; rows.push([]); }
    else cell += ch;
  }
  if (cell || rows.at(-1).length) rows.at(-1).push(cell); else rows.pop();
  return rows;
}

// Lists a ZIP's files; each is only unpacked when asked for.
async function zipEntries(file) {
  const slice = async (from, to) => new Uint8Array(await file.slice(from, to).arrayBuffer());
  const tail = await slice(Math.max(0, file.size - 66000), file.size);
  let e = tail.length - 22;
  while (e >= 0 && !(tail[e] === 0x50 && tail[e + 1] === 0x4b && tail[e + 2] === 5 && tail[e + 3] === 6)) e -= 1;
  if (e < 0) throw new Error('This ZIP looks incomplete. Download it again.');
  const end = new DataView(tail.buffer, tail.byteOffset + e);
  const size = end.getUint32(12, true);
  const offset = end.getUint32(16, true);
  if (offset === 0xffffffff) throw new Error('This ZIP is too large. Unzip it and choose the activity files instead.');
  const dir = await slice(offset, offset + size);
  const v = new DataView(dir.buffer);
  const out = [];
  for (let at = 0; at + 46 <= dir.length && v.getUint32(at, true) === 0x02014b50;) {
    const method = v.getUint16(at + 10, true);
    const packed = v.getUint32(at + 20, true);
    const nameLen = v.getUint16(at + 28, true);
    const local = v.getUint32(at + 42, true);
    const name = new TextDecoder().decode(dir.subarray(at + 46, at + 46 + nameLen));
    out.push({ name, read: async () => {
      const h = new DataView((await slice(local, local + 30)).buffer);
      const from = local + 30 + h.getUint16(26, true) + h.getUint16(28, true);
      const data = await slice(from, from + packed);
      return method === 0 ? data : inflate(data, 'deflate-raw');
    } });
    at += 46 + nameLen + v.getUint16(at + 30, true) + v.getUint16(at + 32, true);
  }
  return out;
}

// The routes inside an Apple Health export, for the workouts that have one.
export async function* readAppleRoutes(file, workouts) {
  // The Health export can be very large (ZIP64), which the export reader already handles.
  const entries = new Map((await listZip(file)).filter((x) => /\.gpx$/i.test(x.name)).map((x) => [x.name.split('/').pop(), x]));
  for (const { route, ...workout } of workouts) {
    const entry = entries.get(route.split('/').pop());
    if (!entry) continue;
    try {
      const { raw, method } = await entryData(file, entry);
      const data = new Uint8Array(await raw.arrayBuffer());
      const activity = await readOne(entry.name, method === 0 ? data : await inflate(data, 'deflate-raw'), { sport: workout.type });
      if (activity) yield { workout, track: { points: activity.points, efforts: activity.efforts } };
    } catch { /* one unreadable route does not stop the rest */ }
  }
}

// Yields { name, activity } or { name, error } for every activity file in the chosen files.
export async function* readActivityFiles(files) {
  for (const file of files) {
    let jobs = [{ name: file.name, read: async () => new Uint8Array(await file.arrayBuffer()) }];
    if (file.name.toLowerCase().endsWith('.zip')) {
      try {
        const entries = await zipEntries(file);
        const index = new Map();
        const csv = entries.find((x) => /(^|\/)activities\.csv$/.test(x.name));
        if (csv) {
          const [head, ...rows] = parseCsv(new TextDecoder().decode(await csv.read()));
          const col = (label) => head.indexOf(label);
          for (const r of rows) index.set(r[col('Filename')], { name: r[col('Activity Name')], sport: r[col('Activity Type')] });
        }
        jobs = entries.filter((x) => /\.(gpx|tcx|fit)(\.gz)?$/i.test(x.name)).map((x) => ({ name: x.name, read: x.read, extra: index.get(x.name) }));
        if (!jobs.length) throw new Error('No GPX, TCX or FIT files inside');
      } catch (e) { yield { name: file.name, error: e.message }; continue; }
    }
    for (const j of jobs) {
      try {
        const activity = await readOne(j.name, await j.read(), j.extra);
        yield activity ? { name: j.name, activity } : { name: j.name, error: 'No recorded track points' };
      } catch (e) { yield { name: j.name, error: e.message }; }
    }
  }
}

// Seconds taken for each whole `unit` metres of a track of [seconds, latitude, longitude, metres] points.
export function splits(points, unit) {
  const out = [];
  let from = 0;
  let mark = unit;
  for (let i = 1; i < points.length; i++) {
    while (points[i][3] >= mark) {
      const [a, b] = [points[i - 1], points[i]];
      const t = a[0] + ((mark - a[3]) / (b[3] - a[3] || 1)) * (b[0] - a[0]);
      out.push(t - from);
      from = t;
      mark += unit;
    }
  }
  return out;
}
