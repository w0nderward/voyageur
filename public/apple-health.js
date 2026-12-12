// Reads the Apple Health "Export All Health Data" file (export.zip, or the export.xml inside it)
// entirely on the device, streaming, and boils it down to daily values and workouts.
// Runs in a Web Worker in the PWA and in Node for tests. No DTD/entity processing is done,
// so the XML cannot trigger entity-expansion or external-entity attacks.

const ASLEEP = new Set([
  'HKCategoryValueSleepAnalysisAsleep',
  'HKCategoryValueSleepAnalysisAsleepUnspecified',
  'HKCategoryValueSleepAnalysisAsleepCore',
  'HKCategoryValueSleepAnalysisAsleepDeep',
  'HKCategoryValueSleepAnalysisAsleepREM',
]);
const RECORD_TYPES = new Set([
  'HKQuantityTypeIdentifierStepCount',
  'HKQuantityTypeIdentifierRestingHeartRate',
  'HKQuantityTypeIdentifierHeartRateVariabilitySDNN',
  'HKQuantityTypeIdentifierBodyMass',
  'HKQuantityTypeIdentifierVO2Max',
  'HKQuantityTypeIdentifierBloodPressureSystolic',
  'HKQuantityTypeIdentifierBloodPressureDiastolic',
  'HKCategoryTypeIdentifierSleepAnalysis',
]);

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const decode = (s) => (s.indexOf('&') < 0 ? s : s.replace(/&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g, (_, e) => {
  if (e[0] !== '#') return ENT[e];
  const cp = e[1] === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
  return cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : '';
}));

const toMeters = (v, u) => ({ km: 1000, m: 1, mi: 1609.344, yd: 0.9144, ft: 0.3048, cm: 0.01 }[u] ?? NaN) * v;
const toKcal = (v, u) => ({ kcal: 1, Cal: 1, cal: 0.001, kJ: 0.239006, J: 0.000239006 }[u] ?? NaN) * v;
const toKg = (v, u) => ({ kg: 1, lb: 0.45359237, g: 0.001, st: 6.35029318 }[u] ?? NaN) * v;
const toSec = (v, u) => ({ min: 60, s: 1, sec: 1, hr: 3600, h: 3600 }[u] ?? NaN) * v;
const finite = (x) => (Number.isFinite(x) ? x : null);
// "2024-01-02 07:13:00 -0600" -> epoch seconds
const epoch = (s) => {
  const m = /^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2}) ([+-]\d{2})(\d{2})$/.exec(s || '');
  return m ? Date.parse(`${m[1]}T${m[2]}${m[3]}:${m[4]}`) / 1000 : NaN;
};

// ---------- ZIP (central directory + zip64), streaming one entry ----------
async function bytes(blob, start, end) {
  return new DataView(await blob.slice(start, end).arrayBuffer());
}
const u64 = (dv, o) => dv.getUint32(o, true) + dv.getUint32(o + 4, true) * 2 ** 32;

export async function listZip(blob) {
  const tailStart = Math.max(0, blob.size - 65557);
  const tail = await bytes(blob, tailStart, blob.size);
  let eocd = -1;
  for (let i = tail.byteLength - 22; i >= 0; i--) if (tail.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) {
    const size = blob.size >= 1e6 ? `${(blob.size / 1e6).toFixed(1)} MB` : `${Math.ceil(blob.size / 1000)} KB`;
    throw new Error(`This ZIP looks incomplete: its closing index is missing (the file is ${size}). Save the export again and wait for it to finish, or unzip it in the Files app and choose export.xml instead.`);
  }
  let count = tail.getUint16(eocd + 10, true);
  let cdSize = tail.getUint32(eocd + 12, true);
  let cdOffset = tail.getUint32(eocd + 16, true);
  if (count === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff) {
    const loc = eocd - 20;
    if (loc < 0 || tail.getUint32(loc, true) !== 0x07064b50) throw new Error('Unsupported ZIP64 layout.');
    const z64off = u64(tail, loc + 8);
    const z = await bytes(blob, z64off, z64off + 56);
    if (z.getUint32(0, true) !== 0x06064b50) throw new Error('Corrupt ZIP64 record.');
    count = u64(z, 32);
    cdSize = u64(z, 40);
    cdOffset = u64(z, 48);
  }
  if (cdSize > 256 * 1024 * 1024) throw new Error('ZIP directory is unreasonably large.');
  const cd = await bytes(blob, cdOffset, cdOffset + cdSize);
  const entries = [];
  const dec = new TextDecoder();
  for (let p = 0, n = 0; n < count && p + 46 <= cd.byteLength; n++) {
    if (cd.getUint32(p, true) !== 0x02014b50) break;
    const method = cd.getUint16(p + 10, true);
    let comp = cd.getUint32(p + 20, true);
    let uncomp = cd.getUint32(p + 24, true);
    const nameLen = cd.getUint16(p + 28, true);
    const extraLen = cd.getUint16(p + 30, true);
    const commentLen = cd.getUint16(p + 32, true);
    let offset = cd.getUint32(p + 42, true);
    const name = dec.decode(new Uint8Array(cd.buffer, cd.byteOffset + p + 46, nameLen));
    let e = p + 46 + nameLen;
    const extraEnd = e + extraLen;
    while (e + 4 <= extraEnd) {
      const id = cd.getUint16(e, true);
      const size = cd.getUint16(e + 2, true);
      if (id === 0x0001) {
        let f = e + 4;
        if (uncomp === 0xffffffff) { uncomp = u64(cd, f); f += 8; }
        if (comp === 0xffffffff) { comp = u64(cd, f); f += 8; }
        if (offset === 0xffffffff) { offset = u64(cd, f); f += 8; }
      }
      e += 4 + size;
    }
    entries.push({ name, method, comp, uncomp, offset });
    p = extraEnd + commentLen;
  }
  return entries;
}

export async function openZipEntry(blob, pick) {
  const entry = pick(await listZip(blob));
  if (!entry) throw new Error('Could not find export.xml inside the ZIP. Is this the Apple Health export?');
  return entryData(blob, entry);
}

export async function entryData(blob, entry) {
  const lh = await bytes(blob, entry.offset, entry.offset + 30);
  if (lh.getUint32(0, true) !== 0x04034b50) throw new Error('Corrupt ZIP entry.');
  const dataStart = entry.offset + 30 + lh.getUint16(26, true) + lh.getUint16(28, true);
  if (entry.method !== 0 && entry.method !== 8) throw new Error(`Unsupported ZIP compression method ${entry.method}.`);
  return { raw: blob.slice(dataStart, dataStart + entry.comp), method: entry.method, name: entry.name };
}

const progressCounter = (total, onProgress) => {
  let read = 0;
  return new TransformStream({
    transform(chunk, c) {
      read += chunk.byteLength;
      onProgress(Math.min(1, read / Math.max(1, total)));
      c.enqueue(chunk);
    },
  });
};

export function pickExportXml(entries) {
  const exact = entries.find((e) => /(^|\/)export\.xml$/i.test(e.name));
  if (exact) return exact;
  return entries
    .filter((e) => /\.xml$/i.test(e.name) && !/cda/i.test(e.name))
    .sort((a, b) => b.uncomp - a.uncomp)[0];
}

// ---------- Streaming XML tag scanner ----------
// Calls onTag(name, attrs, selfClosing) for start tags and onClose(name) for end tags.
export function createScanner({ wants, onTag, onClose }) {
  let buf = '';
  const attrRe = /\s*([^\s=/>]+)\s*=\s*(["'])/y;
  const endRe = /["'>]/g;

  // Returns the index just past the closing '>' of a tag starting at i, or -1 if incomplete.
  function skipTag(i) {
    endRe.lastIndex = i;
    for (;;) {
      const m = endRe.exec(buf);
      if (!m) return -1;
      if (m[0] === '>') return m.index + 1;
      const close = buf.indexOf(m[0], m.index + 1);
      if (close < 0) return -1;
      endRe.lastIndex = close + 1;
    }
  }

  function step() {
    let pos = 0;
    for (;;) {
      const lt = buf.indexOf('<', pos);
      if (lt < 0) { buf = ''; return; }
      pos = lt;
      const c1 = buf[lt + 1];
      if (c1 === undefined) break;
      if (c1 === '!') {
        if (buf.length < lt + 9) break;
        let end;
        if (buf.startsWith('<!--', lt)) { const e = buf.indexOf('-->', lt + 4); end = e < 0 ? -1 : e + 3; }
        else if (buf.startsWith('<![CDATA[', lt)) { const e = buf.indexOf(']]>', lt + 9); end = e < 0 ? -1 : e + 3; }
        else {
          const gt = buf.indexOf('>', lt);
          const br = buf.indexOf('[', lt);
          if (br >= 0 && (gt < 0 || br < gt)) {
            const m = /\]\s*>/g;
            m.lastIndex = br;
            const r = m.exec(buf);
            end = r ? r.index + r[0].length : -1;
          } else end = gt < 0 ? -1 : gt + 1;
        }
        if (end < 0) break;
        pos = end;
        continue;
      }
      if (c1 === '?') { const e = buf.indexOf('?>', lt); if (e < 0) break; pos = e + 2; continue; }
      if (c1 === '/') {
        const e = buf.indexOf('>', lt);
        if (e < 0) break;
        onClose(buf.slice(lt + 2, e).trim());
        pos = e + 1;
        continue;
      }
      // start tag
      let j = lt + 1;
      while (j < buf.length && !/[\s/>]/.test(buf[j])) j++;
      if (j >= buf.length) break;
      const name = buf.slice(lt + 1, j);
      const want = wants(name);
      if (!want) {
        const e = skipTag(j);
        if (e < 0) break;
        pos = e;
        continue;
      }
      const attrs = {};
      let ok = false;
      let selfClosing = false;
      let k = j;
      let skipped = false;
      for (;;) {
        while (k < buf.length && /\s/.test(buf[k])) k++;
        if (k >= buf.length) break;
        if (buf[k] === '>') { ok = true; k += 1; break; }
        if (buf[k] === '/' && buf[k + 1] === '>') { ok = true; selfClosing = true; k += 2; break; }
        if (buf[k] === '/') break; // need more data
        attrRe.lastIndex = k;
        const m = attrRe.exec(buf);
        if (!m) break;
        const vStart = attrRe.lastIndex;
        const vEnd = buf.indexOf(m[2], vStart);
        if (vEnd < 0) break;
        attrs[m[1]] = decode(buf.slice(vStart, vEnd));
        k = vEnd + 1;
        if (typeof want === 'function' && m[1] === 'type' && !want(attrs.type)) {
          const e = skipTag(k);
          if (e < 0) break;
          // A non-selfclosing uninteresting element: its children are still scanned, which is harmless.
          ok = true; skipped = true; k = e;
          break;
        }
      }
      if (!ok) break;
      if (!skipped) onTag(name, attrs, selfClosing);
      pos = k;
    }
    buf = buf.slice(pos);
    if (buf.length > 16 * 1024 * 1024) throw new Error('XML element too large');
  }

  return {
    push(text) { buf += text; step(); },
    end() { step(); },
  };
}

// ---------- Aggregation ----------
export function createAggregator({ since = '' } = {}) {
  const steps = new Map(); // date -> Map(source -> sum)
  const rhr = new Map();
  const hrv = new Map();
  const weight = new Map();
  const vo2 = new Map();
  const pressure = new Map(); // 'date time' -> { systolic, diastolic }
  const sleep = new Map(); // source -> [[start, end, local date of the end], ...]
  const workouts = [];
  let current = null;
  let recordCount = 0;

  const add = (m, d, v) => { const a = m.get(d); if (a) a.push(v); else m.set(d, [v]); };

  function onRecord(a) {
    const date = (a.startDate || '').slice(0, 10);
    if (!date || date < since) return;
    recordCount++;
    const v = parseFloat(a.value);
    switch (a.type) {
      case 'HKQuantityTypeIdentifierStepCount': {
        if (!Number.isFinite(v)) return;
        let m = steps.get(date);
        if (!m) steps.set(date, (m = new Map()));
        const src = a.sourceName || '?';
        m.set(src, (m.get(src) || 0) + v);
        return;
      }
      case 'HKQuantityTypeIdentifierRestingHeartRate': if (Number.isFinite(v)) add(rhr, date, v); return;
      case 'HKQuantityTypeIdentifierHeartRateVariabilitySDNN': if (Number.isFinite(v)) add(hrv, date, v); return;
      case 'HKQuantityTypeIdentifierBodyMass': { const kg = toKg(v, a.unit); if (Number.isFinite(kg)) weight.set(date, kg); return; }
      case 'HKQuantityTypeIdentifierVO2Max': if (Number.isFinite(v)) vo2.set(date, v); return;
      case 'HKQuantityTypeIdentifierBloodPressureSystolic':
      case 'HKQuantityTypeIdentifierBloodPressureDiastolic': {
        if (!Number.isFinite(v)) return;
        const at = (a.startDate || '').slice(0, 16);
        const o = pressure.get(at) || {};
        o[a.type.endsWith('Systolic') ? 'systolic' : 'diastolic'] = Math.round(v);
        pressure.set(at, o);
        return;
      }
      case 'HKCategoryTypeIdentifierSleepAnalysis': {
        if (!ASLEEP.has(a.value)) return;
        const s = epoch(a.startDate);
        const e = epoch(a.endDate);
        if (!(e > s) || e - s > 24 * 3600) return;
        // Kept per source and put into nights at the end, so a night is not split at midnight.
        const src = a.sourceName || '?';
        const list = sleep.get(src);
        const seg = [s, e, (a.endDate || '').slice(0, 10)];
        if (list) list.push(seg); else sleep.set(src, [seg]);
        return;
      }
      default:
    }
  }

  function finishWorkout(w) {
    if (!w || (w.startDate || '').slice(0, 10) < since) return;
    const out = {
      start: w.startDate,
      end: w.endDate,
      type: w.workoutActivityType || 'other',
      source_name: w.sourceName || null,
      duration_s: finite(toSec(parseFloat(w.duration), w.durationUnit)),
      distance_m: finite(toMeters(parseFloat(w.totalDistance), w.totalDistanceUnit)),
      kcal: finite(toKcal(parseFloat(w.totalEnergyBurned), w.totalEnergyBurnedUnit)),
      avg_hr: null,
      elevation_m: null,
    };
    for (const s of w.stats) {
      if (s.type?.startsWith('HKQuantityTypeIdentifierDistance')) {
        const d = finite(toMeters(parseFloat(s.sum), s.unit));
        if (d && (!out.distance_m || d > out.distance_m)) out.distance_m = d;
      } else if (s.type === 'HKQuantityTypeIdentifierActiveEnergyBurned' && !out.kcal) {
        out.kcal = finite(toKcal(parseFloat(s.sum), s.unit));
      } else if (s.type === 'HKQuantityTypeIdentifierHeartRate') {
        out.avg_hr = finite(parseFloat(s.average));
      }
    }
    if (w.elevation) {
      const m = /^([\d.]+)\s*(\w+)$/.exec(w.elevation);
      if (m) out.elevation_m = finite(toMeters(parseFloat(m[1]), m[2]));
    }
    for (const k of Object.keys(out)) if (out[k] === 0 && k !== 'type') out[k] = null;
    if (w.indoor) out.indoor = true;
    if (w.route) out.route = w.route; // a GPX file inside the export
    workouts.push(out);
  }

  const wants = (name) => {
    if (name === 'Record') return (type) => RECORD_TYPES.has(type);
    return name === 'Workout' || (current && (name === 'WorkoutStatistics' || name === 'MetadataEntry' || name === 'FileReference'));
  };

  function onTag(name, a, selfClosing) {
    if (name === 'Record') return onRecord(a);
    if (name === 'Workout') {
      current = { ...a, stats: [], elevation: null };
      if (selfClosing) { finishWorkout(current); current = null; }
      return;
    }
    if (!current) return;
    if (name === 'WorkoutStatistics') current.stats.push(a);
    else if (name === 'FileReference') current.route = a.path;
    else if (name === 'MetadataEntry' && a.key === 'HKElevationAscended') current.elevation = a.value;
    else if (name === 'MetadataEntry' && a.key === 'HKIndoorWorkout') current.indoor = a.value === '1';
  }
  function onClose(name) {
    if (name === 'Workout' && current) { finishWorkout(current); current = null; }
  }

  function result() {
    const daily = new Map();
    const day = (d) => { let o = daily.get(d); if (!o) daily.set(d, (o = { date: d })); return o; };
    const avg = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
    // iPhone and Watch both count steps; Apple dedups by device priority. Taking the single
    // biggest source for the day avoids double counting.
    for (const [d, m] of steps) day(d).steps = Math.round(Math.max(...m.values()));
    for (const [d, xs] of rhr) day(d).resting_hr = Math.round(avg(xs));
    for (const [d, xs] of hrv) day(d).hrv_sdnn = Math.round(avg(xs) * 10) / 10;
    for (const [d, v] of weight) day(d).weight_kg = Math.round(v * 10) / 10;
    for (const [d, v] of vo2) day(d).vo2max = Math.round(v * 10) / 10;
    // Each source's segments make sessions: a segment that starts less than two hours after the last one ended
    // belongs to the same sleep. A session counts on the day its last segment ends, and a source's sessions
    // that end on one day add up. The source with the most sleep on a day is used for that day.
    const slept = new Map(); // date -> Map(source -> seconds)
    for (const [src, list] of sleep) {
      list.sort((x, y) => x[0] - y[0]);
      let session = null;
      const close = () => {
        if (!session || session.day < since) return;
        let m = slept.get(session.day);
        if (!m) slept.set(session.day, (m = new Map()));
        m.set(src, (m.get(src) || 0) + session.total + (session.ce - session.cs));
      };
      for (const [s, e, day] of list) {
        if (session && s - session.end < 2 * 3600) {
          if (s <= session.ce) session.ce = Math.max(session.ce, e);
          else { session.total += session.ce - session.cs; session.cs = s; session.ce = e; }
          if (e >= session.end) { session.end = e; session.day = day; }
        } else {
          close();
          session = { cs: s, ce: e, total: 0, end: e, day };
        }
      }
      close();
    }
    for (const [d, m] of slept) {
      const best = Math.max(...m.values());
      if (best > 0) day(d).sleep_s = Math.round(best);
    }
    const bp = [...pressure].filter(([, o]) => o.systolic && o.diastolic).map(([at, o]) => ({ date: at.slice(0, 10), time: at.slice(11, 16), ...o })).sort((a, b) => (`${a.date}${a.time}` < `${b.date}${b.time}` ? -1 : 1));
    return { daily: [...daily.values()].sort((a, b) => (a.date < b.date ? -1 : 1)), workouts, bp, recordCount };
  }

  return { wants, onTag, onClose, result };
}

export async function parseAppleExport(file, { since = '', onProgress = () => {} } = {}) {
  const head = new Uint8Array(await file.slice(0, 4).arrayBuffer());
  const isZip = head[0] === 0x50 && head[1] === 0x4b && head[2] === 0x03 && head[3] === 0x04;
  let stream;
  if (isZip) {
    const entry = await openZipEntry(file, pickExportXml);
    stream = entry.raw.stream().pipeThrough(progressCounter(entry.raw.size, onProgress));
    if (entry.method === 8) stream = stream.pipeThrough(new DecompressionStream('deflate-raw'));
  } else {
    stream = file.stream().pipeThrough(progressCounter(file.size, onProgress));
  }
  const agg = createAggregator({ since });
  const scanner = createScanner(agg);
  const reader = stream.pipeThrough(new TextDecoderStream()).getReader();
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    scanner.push(value);
  }
  scanner.end();
  onProgress(1);
  return agg.result();
}
