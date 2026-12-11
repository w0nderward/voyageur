// Things people write down themselves: a daily journal, how a workout felt, blood pressure, lab
// results and cycle days. All of it is private to its owner and never appears in the friends feed.
import { HttpError, readJson } from './security.js';
import { dayNum, iso } from './streaks.js';
import { now } from './db.js';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const bad = (m) => { throw new HttpError(400, m); };
const clean = (v, n) => String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, n);
const mean = (a) => a.reduce((s, v) => s + v, 0) / a.length;
const validDate = (d) => DATE_RE.test(d) && Number.isFinite(Date.parse(`${d}T00:00:00Z`)) && d >= '1990-01-01' && d <= '2100-12-31';

// What can go in the journal. A count is a number of the unit shown, a flag is yes or no.
// Each habit sits in a group on the Journal page. Only some of them nudge your scores (see journal-scores.js):
// the rest are there so the patterns on "What your nights say" can pick them up.
export const GROUPS = [['daytime', 'Daytime'], ['body', 'How your body feels'], ['recovery', 'Recovery'], ['evening', 'Evening'], ['life', 'Life']];
export const HABITS = [
  { key: 'water', label: 'Water', group: 'daytime', kind: 'count', unit: 'cups', max: 40, on: 8 },
  { key: 'alcohol', label: 'Alcohol', group: 'daytime', kind: 'count', unit: 'drinks', max: 30, on: 1 },
  { key: 'caffeine', label: 'Caffeine', group: 'daytime', kind: 'count', unit: 'cups', max: 20, on: 1 },
  { key: 'nicotine', label: 'Nicotine', group: 'daytime', kind: 'flag' },
  { key: 'added_sugar', label: 'Added sugar', group: 'daytime', kind: 'flag' },
  { key: 'long_fast', label: 'Fasting window over 14 h', group: 'daytime', kind: 'flag' },
  { key: 'ill', label: 'Feeling ill', group: 'body', kind: 'flag' },
  { key: 'soreness', label: 'Muscle soreness', group: 'body', kind: 'count', unit: '0 to 5', max: 5, on: 1 },
  { key: 'injury', label: 'Injury or pain', group: 'body', kind: 'flag' },
  { key: 'headache', label: 'Headache', group: 'body', kind: 'flag' },
  { key: 'poor_appetite', label: 'Poor appetite', group: 'body', kind: 'flag' },
  { key: 'heavy_legs', label: 'Heavy legs', group: 'body', kind: 'flag' },
  { key: 'stretching', label: 'Stretching or mobility', group: 'recovery', kind: 'flag' },
  { key: 'meditation', label: 'Meditation', group: 'recovery', kind: 'flag' },
  { key: 'nap', label: 'Nap', group: 'recovery', kind: 'flag' },
  { key: 'sauna', label: 'Sauna', group: 'recovery', kind: 'flag' },
  { key: 'cold_plunge', label: 'Cold plunge', group: 'recovery', kind: 'flag' },
  { key: 'massage', label: 'Massage or foam rolling', group: 'recovery', kind: 'flag' },
  { key: 'late_caffeine', label: 'Caffeine after 2 pm', group: 'evening', kind: 'flag' },
  { key: 'late_meal', label: 'Late meal', group: 'evening', kind: 'flag' },
  { key: 'screens_late', label: 'Screens before bed', group: 'evening', kind: 'flag' },
  { key: 'sleep_aid', label: 'Sleep aid or medication', group: 'evening', kind: 'flag' },
  { key: 'room_disturbed', label: 'Room too warm or noisy', group: 'evening', kind: 'flag' },
  { key: 'travel', label: 'Travel', group: 'life', kind: 'flag' },
  { key: 'stressful_day', label: 'Stressful day', group: 'life', kind: 'flag' },
  { key: 'long_day_on_feet', label: 'Long day on your feet', group: 'life', kind: 'flag' },
  { key: 'sunlight', label: 'Morning daylight', group: 'life', kind: 'flag' },
  { key: 'supplements', label: 'Supplements taken', group: 'life', kind: 'flag' },
];
const HABIT = new Map(HABITS.map((h) => [h.key, h]));

import { dayMeasures, MEASURE_KEYS } from './day-measures.js';
export function parseJournal(b) {
  if (!validDate(b?.date)) bad('Choose the date');
  const habits = {};
  for (const [k, v] of Object.entries(b.habits || {})) {
    const h = HABIT.get(k);
    if (!h) bad(`Unknown habit: ${clean(k, 30)}`);
    if (h.kind === 'flag') { if (typeof v !== 'boolean') bad(`${h.label} is yes or no`); if (v) habits[k] = true; } else {
      if (!Number.isInteger(v) || v < 0 || v > h.max) bad(`${h.label} must be a whole number from 0 to ${h.max}`);
      if (v > 0) habits[k] = v;
    }
  }
  const mood = b.mood == null ? null : b.mood;
  if (mood !== null && !(Number.isInteger(mood) && mood >= 1 && mood <= 5)) bad('Mood is 1 to 5');
  // Habits the app suggested from your data that you unticked, so they stay off.
  const off = [...new Set(Array.isArray(b.off) ? b.off : [])].filter((k) => HABIT.get(k)?.kind === 'flag' && AUTO_KEYS.includes(k));
  // Measures set by hand (true or false); a measure not listed is automatic.
  const overrides = {};
  for (const [k, v] of Object.entries(b.overrides && typeof b.overrides === 'object' ? b.overrides : {})) {
    if (!MEASURE_KEYS.includes(k) || typeof v !== 'boolean') bad('Unknown automatic habit');
    overrides[k] = v;
  }
  return { date: b.date, habits, mood, note: clean(b.note, 500), off, overrides };
}

// Habits the app can work out from what it already has, so they come ticked: yoga or stretching logged that
// day, an outdoor workout early in the morning, a high all-day stress reading from the watch.
// Caffeine after 2 pm is worked out in the page from the time you add a cup.
export const AUTO_KEYS = ['stretching', 'sunlight', 'stressful_day'];
const OUTDOOR = new Set(['run', 'ride', 'walk', 'hike', 'ski']);
const INDOOR = /indoor|treadmill|virtual|trainer|stationary|spin|gym|elliptical/i;
export function detectHabits(acts, stress) {
  const out = {};
  const yoga = acts.find((a) => a.sport === 'yoga');
  if (yoga) out.stretching = `${yoga.name || 'Yoga'}${yoga.duration_s ? `, ${Math.max(1, Math.round(yoga.duration_s / 60))} min` : ''}`;
  const early = acts.find((a) => OUTDOOR.has(a.sport) && a.local_time && a.local_time < '10:00' && !INDOOR.test(`${a.sport_raw || ''} ${a.name || ''}`));
  if (early) out.sunlight = `Outdoor ${early.sport} at ${early.local_time}`;
  if (stress != null && stress >= 51) out.stressful_day = `Watch stress averaged ${Math.round(stress)}`;
  return out;
}

// The nights after days with a habit, against the nights after days without it. A pattern, not a cause.
export function habitEffects(entries, daily) {
  const val = (date, m) => daily[date]?.[m]?.value ?? null;
  const next = (date) => iso(dayNum(date) + 1);
  const out = [];
  for (const h of HABITS) {
    const present = (e) => (h.kind === 'flag' ? e.habits[h.key] === true : (e.habits[h.key] || 0) >= h.on);
    const yes = entries.filter(present);
    const no = entries.filter((e) => !present(e));
    const col = (list, m) => list.map((e) => val(next(e.date), m)).filter((v) => v != null);
    const row = { key: h.key, label: h.label, days: yes.length, without: no.length };
    let any = false;
    for (const [m, name] of [['sleep_s', 'sleep'], ['resting_hr', 'resting_hr'], ['hrv_rmssd', 'hrv'], ['hrv_sdnn', 'hrv']]) {
      if (row[name] != null) continue;
      const a = col(yes, m);
      const b = col(no, m);
      if (a.length >= 4 && b.length >= 4) { row[name] = { with: mean(a), without: mean(b), diff: mean(a) - mean(b) }; any = true; }
    }
    if (any) out.push(row);
  }
  // The habit with the biggest effect on sleep first.
  return out.sort((x, y) => Math.abs(y.sleep?.diff || 0) - Math.abs(x.sleep?.diff || 0));
}

// Blood pressure bands used by the American Heart Association. A guide, not a diagnosis.
export function bpBand(sys, dia) {
  if (sys >= 180 || dia >= 120) return { key: 'crisis', label: 'Very high: get medical advice now' };
  if (sys >= 140 || dia >= 90) return { key: 'stage2', label: 'High (stage 2)' };
  if (sys >= 130 || dia >= 80) return { key: 'stage1', label: 'High (stage 1)' };
  if (sys >= 120) return { key: 'elevated', label: 'Elevated' };
  return { key: 'normal', label: 'Normal' };
}

export function parseBp(b) {
  if (!validDate(b?.date)) bad('Choose the date');
  const time = b.time == null || b.time === '' ? null : b.time;
  if (time !== null && !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) bad('Time is hours and minutes, like 07:30');
  const int = (v, lo, hi, what) => { if (!(Number.isInteger(v) && v >= lo && v <= hi)) bad(`${what} must be a whole number from ${lo} to ${hi}`); return v; };
  const systolic = int(b.systolic, 50, 260, 'Top number');
  const diastolic = int(b.diastolic, 30, 160, 'Bottom number');
  if (diastolic >= systolic) bad('The top number is the larger one');
  const pulse = b.pulse == null || b.pulse === '' ? null : int(b.pulse, 20, 250, 'Pulse');
  return { date: b.date, time, systolic, diastolic, pulse, note: clean(b.note, 200) };
}

export function parseLab(b) {
  if (!validDate(b?.date)) bad('Choose the date');
  const name = clean(b.name, 60);
  if (!name) bad('Name the test');
  const num = (v, what, req) => {
    if (v == null || v === '') { if (req) bad(`${what} is needed`); return null; }
    const n = typeof v === 'string' ? Number(v.replace(',', '.')) : v;
    if (typeof n !== 'number' || !Number.isFinite(n) || Math.abs(n) > 1e9) bad(`${what} must be a number`);
    return n;
  };
  const value = num(b.value, 'The result', true);
  const low = num(b.low, 'The lower limit');
  const high = num(b.high, 'The upper limit');
  if (low !== null && high !== null && low > high) bad('The lower limit is above the upper one');
  return { date: b.date, name, value, unit: clean(b.unit, 20), low, high, note: clean(b.note, 200) };
}

// Rows pasted as "date, test, result, unit, low, high". The first row may be a header.
export function parseLabCsv(text) {
  const out = [];
  const rejected = [];
  const rows = String(text || '').split(/\r?\n/).map((r) => r.trim()).filter(Boolean).slice(0, 501);
  if (rows.length > 500) bad('Paste at most 500 rows at a time');
  for (const [i, row] of rows.entries()) {
    const cells = row.split(/[,\t;]/).map((c) => c.trim());
    if (i === 0 && !validDate(cells[0])) continue;
    try { out.push(parseLab({ date: cells[0], name: cells[1], value: cells[2], unit: cells[3], low: cells[4], high: cells[5] })); } catch (e) { rejected.push(`Row ${i + 1}: ${e.message}`); }
  }
  return { rows: out, rejected };
}

const flagOf = (r) => (r.low != null && r.value < r.low ? 'low' : r.high != null && r.value > r.high ? 'high' : r.low != null || r.high != null ? 'ok' : null);

// Period days to start dates, the usual cycle length and when the next one is due.
export function cycleSummary(days, today) {
  const sorted = [...days].sort();
  const starts = [];
  for (const d of sorted) if (!starts.length || dayNum(d) - dayNum(sorted[sorted.indexOf(d) - 1]) > 1) starts.push(d);
  const lengths = starts.slice(1).map((d, i) => dayNum(d) - dayNum(starts[i])).filter((n) => n >= 15 && n <= 60);
  const recent = lengths.slice(-6);
  const avg = recent.length >= 2 ? Math.round(mean(recent)) : null;
  const periods = starts.map((s) => { let n = 1; while (days.includes(iso(dayNum(s) + n))) n++; return n; }).slice(-6);
  const last = starts[starts.length - 1] || null;
  const day = last ? dayNum(today) - dayNum(last) + 1 : null;
  return { starts: starts.slice(-12), avgCycle: avg, avgPeriod: periods.length ? Math.round(mean(periods)) : null, last, day: day != null && day <= 90 ? day : null, next: last && avg ? iso(dayNum(last) + avg) : null };
}

export function createWellbeing({ db }) {
  const q = {
    getJournal: db.prepare('SELECT date, data FROM journal WHERE user_id = ? AND date = ?'),
    rangeJournal: db.prepare('SELECT date, data FROM journal WHERE user_id = ? AND date >= ? AND date <= ? ORDER BY date'),
    putJournal: db.prepare('INSERT INTO journal (user_id, date, data, updated_at) VALUES (?,?,?,?) ON CONFLICT(user_id, date) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at'),
    delJournal: db.prepare('DELETE FROM journal WHERE user_id = ? AND date = ?'),
    acts: db.prepare('SELECT local_date, local_time, sport, sport_raw, name, duration_s FROM activities WHERE user_id = ? AND hidden = 0 AND local_date >= ? AND local_date <= ? ORDER BY start_utc'),
    activity: db.prepare('SELECT id FROM activities WHERE id = ? AND user_id = ?'),
    getRefl: db.prepare('SELECT feel, note FROM reflections WHERE user_id = ? AND activity_id = ?'),
    rangeRefl: db.prepare('SELECT r.activity_id, r.feel, r.note FROM reflections r JOIN activities a ON a.id = r.activity_id WHERE r.user_id = ? AND a.hidden = 0 AND a.local_date = ?'),
    putRefl: db.prepare('INSERT INTO reflections (user_id, activity_id, feel, note, updated_at) VALUES (?,?,?,?,?) ON CONFLICT(user_id, activity_id) DO UPDATE SET feel = excluded.feel, note = excluded.note, updated_at = excluded.updated_at'),
    delRefl: db.prepare('DELETE FROM reflections WHERE user_id = ? AND activity_id = ?'),
    addBp: db.prepare('INSERT INTO bp_readings (user_id, date, time, systolic, diastolic, pulse, note, created_at) VALUES (?,?,?,?,?,?,?,?)'),
    hasBp: db.prepare('SELECT 1 FROM bp_readings WHERE user_id = ? AND date = ? AND COALESCE(time, \'\') = COALESCE(?, \'\') AND systolic = ? AND diastolic = ?'),
    bp: db.prepare('SELECT id, date, time, systolic, diastolic, pulse, note FROM bp_readings WHERE user_id = ? AND date >= ? ORDER BY date DESC, COALESCE(time, \'\') DESC, id DESC LIMIT 500'),
    bpDay: db.prepare('SELECT id, date, time, systolic, diastolic, pulse FROM bp_readings WHERE user_id = ? AND date = ? ORDER BY COALESCE(time, \'\')'),
    delBp: db.prepare('DELETE FROM bp_readings WHERE id = ? AND user_id = ?'),
    bpCount: db.prepare('SELECT count(*) AS n FROM bp_readings WHERE user_id = ?'),
    addLab: db.prepare('INSERT INTO lab_results (user_id, date, name, value, unit, low, high, note, created_at) VALUES (?,?,?,?,?,?,?,?,?)'),
    labs: db.prepare('SELECT id, date, name, value, unit, low, high, note FROM lab_results WHERE user_id = ? ORDER BY name COLLATE NOCASE, date'),
    delLab: db.prepare('DELETE FROM lab_results WHERE id = ? AND user_id = ?'),
    labCount: db.prepare('SELECT count(*) AS n FROM lab_results WHERE user_id = ?'),
    cycle: db.prepare('SELECT date FROM cycle_days WHERE user_id = ? ORDER BY date'),
    addCycle: db.prepare('INSERT OR IGNORE INTO cycle_days (user_id, date) VALUES (?,?)'),
    delCycle: db.prepare('DELETE FROM cycle_days WHERE user_id = ? AND date = ?'),
  };
  const entry = (r) => ({ date: r.date, ...JSON.parse(r.data) });
  const withMeasures = (s, e, dm, zone2) => ({ ...e, measures: dayMeasures({ date: e.date, acts: q.acts.all(s.userId, e.date, e.date), daily: dm, settings: s.settings, zone2Seconds: zone2 ? zone2(s, e.date) : null, overrides: e.overrides || {} }) });

  const journalDay = (userId, date) => { const r = q.getJournal.get(userId, date); return r ? entry(r) : null; };
  const journalRange = (userId, from, to) => q.rangeJournal.all(userId, from, to).map(entry);

  // An entry with the suggested habits ticked (unless you unticked them), and where each came from.
  function withAuto(userId, from, to, dailyMap) {
    const byDate = new Map();
    for (const a of q.acts.all(userId, from, to)) { if (!byDate.has(a.local_date)) byDate.set(a.local_date, []); byDate.get(a.local_date).push(a); }
    const merge = (date, e) => {
      const auto = detectHabits(byDate.get(date) || [], dailyMap?.[date]?.stress?.value ?? null);
      const off = e.off || [];
      const habits = { ...e.habits };
      for (const k of Object.keys(auto)) { if (off.includes(k)) delete auto[k]; else habits[k] = true; }
      return { ...e, habits, auto };
    };
    return { merge };
  }

  // Date to habits for every day with a saved entry (the suggested ones included), for the scores.
  function habitMap(userId, from, to, dailyMap) {
    const { merge } = withAuto(userId, from, to, dailyMap);
    return Object.fromEntries(journalRange(userId, from, to).map((e) => [e.date, merge(e.date, e).habits]));
  }

  function addBpMany(userId, list) {
    let added = 0;
    for (const r of list || []) {
      if (q.hasBp.get(userId, r.date, r.time ?? null, r.systolic, r.diastolic)) continue;
      if (q.bpCount.get(userId).n >= 20000) break;
      q.addBp.run(userId, r.date, r.time ?? null, r.systolic, r.diastolic, r.pulse ?? null, r.note || null, now());
      added++;
    }
    return added;
  }

  function bpSummary(userId, today) {
    const from = iso(dayNum(today) - 90);
    const rows = q.bp.all(userId, from);
    const last30 = rows.filter((r) => r.date >= iso(dayNum(today) - 30));
    const avg = last30.length ? { systolic: Math.round(mean(last30.map((r) => r.systolic))), diastolic: Math.round(mean(last30.map((r) => r.diastolic))), n: last30.length } : null;
    return { readings: rows.map((r) => ({ ...r, band: bpBand(r.systolic, r.diastolic).key })), average: avg ? { ...avg, band: bpBand(avg.systolic, avg.diastolic) } : null };
  }

  function labGroups(userId) {
    const groups = new Map();
    for (const r of q.labs.all(userId)) {
      const key = r.name.toLowerCase();
      if (!groups.has(key)) groups.set(key, { name: r.name, unit: r.unit, results: [] });
      const g = groups.get(key);
      g.unit = r.unit || g.unit;
      g.results.push({ ...r, flag: flagOf(r) });
    }
    return [...groups.values()].map((g) => {
      const last = g.results[g.results.length - 1];
      const prev = g.results[g.results.length - 2];
      return { ...g, latest: last, change: prev ? last.value - prev.value : null };
    });
  }

  async function route(req, res, url, { send, requireSession, mutating, todayOf, daily, zone2 }) {
    const p = url.pathname;
    const m = req.method;
    if (!p.startsWith('/api/journal') && !p.startsWith('/api/reflections') && !p.startsWith('/api/bp') && !p.startsWith('/api/labs') && !p.startsWith('/api/cycle')) return false;
    const ok = (body = { ok: true }, status = 200) => { send(res, status, body); return true; };
    const dateParam = (name = 'date') => { const d = url.searchParams.get(name); if (!validDate(d)) throw new HttpError(400, 'Choose the date'); return d; };

    if (p === '/api/journal' && m === 'GET') {
      const s = requireSession(req);
      const today = todayOf(url);
      const from = iso(dayNum(today) - 120);
      const dm = daily(s.userId, today);
      const { merge } = withAuto(s.userId, from, today, dm);
      const entries = journalRange(s.userId, from, today).map((e) => merge(e.date, e));
      return ok({ habits: HABITS, groups: GROUPS, today: withMeasures(s, merge(today, journalDay(s.userId, today) || { date: today, habits: {}, mood: null, note: '' }), dm, zone2), recent: entries.slice(-14).reverse(), effects: habitEffects(entries, dm), days: entries.length });
    }
    if (p === '/api/journal/day' && m === 'GET') {
      const s = requireSession(req);
      const d = dateParam();
      const { merge } = withAuto(s.userId, d, d, daily(s.userId, d));
      const dmDay = daily(s.userId, d);
      return ok(withMeasures(s, merge(d, journalDay(s.userId, d) || { date: d, habits: {}, mood: null, note: '' }), dmDay, zone2));
    }
    if (p === '/api/journal' && m === 'PUT') {
      const s = mutating(req);
      const e = parseJournal(await readJson(req, 4096));
      const hasOver = Object.keys(e.overrides).length > 0;
      if (!Object.keys(e.habits).length && e.mood === null && !e.note && !e.off.length && !hasOver) q.delJournal.run(s.userId, e.date);
      else q.putJournal.run(s.userId, e.date, JSON.stringify({ habits: e.habits, mood: e.mood, note: e.note, ...(e.off.length ? { off: e.off } : {}), ...(hasOver ? { overrides: e.overrides } : {}) }), now());
      return ok();
    }

    const refl = p.match(/^\/api\/reflections\/(\d{1,12})$/);
    if (refl) {
      const id = Number(refl[1]);
      if (m === 'GET') { const s = requireSession(req); if (!q.activity.get(id, s.userId)) throw new HttpError(404, 'Not found'); return ok(q.getRefl.get(s.userId, id) || { feel: null, note: '' }); }
      if (m === 'PUT') {
        const s = mutating(req);
        if (!q.activity.get(id, s.userId)) throw new HttpError(404, 'Not found');
        const b = await readJson(req, 2048);
        const feel = b.feel == null ? null : b.feel;
        if (feel !== null && !(Number.isInteger(feel) && feel >= 1 && feel <= 5)) bad('How it felt is 1 to 5');
        const note = clean(b.note, 500);
        if (feel === null && !note) q.delRefl.run(s.userId, id); else q.putRefl.run(s.userId, id, feel, note, now());
        return ok();
      }
    }

    if (p === '/api/bp' && m === 'GET') { const s = requireSession(req); return ok(bpSummary(s.userId, todayOf(url))); }
    if (p === '/api/bp' && m === 'POST') {
      const s = mutating(req);
      const r = parseBp(await readJson(req, 1024));
      if (q.bpCount.get(s.userId).n >= 20000) throw new HttpError(400, 'That is a lot of readings. Remove some first.');
      q.addBp.run(s.userId, r.date, r.time, r.systolic, r.diastolic, r.pulse, r.note || null, now());
      return ok({ ok: true, band: bpBand(r.systolic, r.diastolic) }, 201);
    }
    const bpId = p.match(/^\/api\/bp\/(\d{1,12})$/);
    if (bpId && m === 'DELETE') { const s = mutating(req); q.delBp.run(Number(bpId[1]), s.userId); return ok(); }

    if (p === '/api/labs' && m === 'GET') { const s = requireSession(req); return ok({ tests: labGroups(s.userId) }); }
    if (p === '/api/labs' && m === 'POST') {
      const s = mutating(req);
      const r = parseLab(await readJson(req, 1024));
      if (q.labCount.get(s.userId).n >= 5000) throw new HttpError(400, 'That is a lot of results. Remove some first.');
      q.addLab.run(s.userId, r.date, r.name, r.value, r.unit || null, r.low, r.high, r.note || null, now());
      return ok({ ok: true }, 201);
    }
    if (p === '/api/labs/import' && m === 'POST') {
      const s = mutating(req);
      const { rows, rejected } = parseLabCsv((await readJson(req, 128 * 1024)).text);
      if (q.labCount.get(s.userId).n + rows.length > 5000) throw new HttpError(400, 'That would be more than 5,000 results. Remove some first.');
      for (const r of rows) q.addLab.run(s.userId, r.date, r.name, r.value, r.unit || null, r.low, r.high, r.note || null, now());
      return ok({ ok: true, added: rows.length, rejected });
    }
    const labId = p.match(/^\/api\/labs\/(\d{1,12})$/);
    if (labId && m === 'DELETE') { const s = mutating(req); q.delLab.run(Number(labId[1]), s.userId); return ok(); }

    if (p === '/api/cycle' && m === 'GET') {
      const s = requireSession(req);
      const days = q.cycle.all(s.userId).map((r) => r.date);
      return ok({ days: days.slice(-400), ...cycleSummary(days, todayOf(url)) });
    }
    if (p === '/api/cycle' && m === 'PUT') {
      const s = mutating(req);
      const b = await readJson(req, 4096);
      const list = (k) => { const v = b[k] ?? []; if (!Array.isArray(v) || v.length > 60 || !v.every(validDate)) bad(`${k} must be up to 60 dates`); return v; };
      for (const d of list('add')) q.addCycle.run(s.userId, d);
      for (const d of list('remove')) q.delCycle.run(s.userId, d);
      return ok();
    }
    return false;
  }

  return { route, journalDay, journalRange, habitMap, bpDay: (u, d) => q.bpDay.all(u, d), reflectionsOn: (u, d) => q.rangeRefl.all(u, d), addBpMany, bpSummary, labGroups, habitEffects };
}
