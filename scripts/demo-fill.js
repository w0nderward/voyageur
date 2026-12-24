// Fills the gaps in the demo data so every part of the app shows something, including today.
// Safe to run again and again: it only adds what is missing, and only touches the demo person and made-up friends.
import { pathToFileURL } from 'node:url';
import { openDb } from '../server/db.js';

export function fillDemo(db) {
const user = db.prepare("SELECT id FROM users WHERE iss = 'dev' AND sub = 'dev-user'").get();
if (!user) return;
const uid = user.id;
const now = Math.floor(Date.now() / 1000);
let seed = 7;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const pad = (n) => String(n).padStart(2, '0');
const local = (back) => { const d = new Date(Date.now() - back * 86400_000); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };

// Daily numbers for the last 45 days up to today, only where a day has none.
const put = db.prepare('INSERT OR IGNORE INTO daily_values (user_id, date, metric, source, value, updated_at) VALUES (?,?,?,?,?,?)');
for (let back = 45; back >= 0; back--) {
  const date = local(back);
  const fit = (45 - back) / 45;
  const rows = [
    ['steps', 'apple', 7000 + rnd() * 6000], ['steps', 'garmin', 7200 + rnd() * 6000],
    ['resting_hr', 'garmin', 51 + rnd() * 4], ['hrv_rmssd', 'garmin', 48 + 10 * fit + rnd() * 14], ['hrv_sdnn', 'apple', 42 + rnd() * 14],
    ['sleep_s', 'apple', (6.4 + rnd() * 1.8) * 3600], ['weight_kg', 'apple', 80 - 1.5 * fit + rnd() * 0.6],
    ['vo2max', 'garmin', 47 + 2 * fit + rnd()], ['stress', 'garmin', 22 + rnd() * 30], ['active_kcal', 'apple', 380 + rnd() * 520],
    ['intake_kcal', 'apple', 2000 + rnd() * 700], ['protein_g', 'apple', 105 + rnd() * 45], ['carbs_g', 'apple', 230 + rnd() * 90],
    ['fat_g', 'apple', 62 + rnd() * 24], ['fiber_g', 'apple', 22 + rnd() * 12],
  ];
  for (const [m, s, v] of rows) put.run(uid, date, m, s, Math.round(v * 10) / 10, now);
}

// A run today, and a map on the last few runs that have none.
const hasToday = db.prepare('SELECT 1 FROM activities WHERE user_id = ? AND local_date = ? LIMIT 1').get(uid, local(0));
const cols = db.prepare('PRAGMA table_info(activities)').all().map((c) => c.name);
if (!hasToday && cols.includes('local_time')) {
  const d = local(0);
  const start = Math.floor(Date.parse(`${d}T07:00:00`) / 1000);
  const row = { user_id: uid, sport: 'run', sport_raw: 'running', name: 'Morning run', start_utc: start, end_utc: start + 2700, duration_s: 2700, distance_m: 8200, elevation_m: 74, avg_hr: 148, kcal: 540, local_date: d, local_time: '07:00:00', sources: 'garmin', updated_at: now };
  const use = Object.keys(row).filter((k) => cols.includes(k));
  try { db.prepare(`INSERT INTO activities (${use.join(',')}) VALUES (${use.map(() => '?').join(',')})`).run(...use.map((k) => row[k])); } catch (e) { console.log('Skipped today’s run:', e.message); }
}
const loop = (i, n) => { const a = (i / n) * Math.PI * 2; return [41.88 + 0.012 * Math.sin(a) + 0.003 * Math.sin(3 * a), -87.63 + 0.016 * (Math.cos(a) - 1) + 0.002 * Math.cos(4 * a)]; };
// Routes are stored as [seconds from the start, lat, lon, distance, elevation, heart rate]. Drop any made in the wrong shape by an earlier run.
db.prepare("DELETE FROM activity_tracks WHERE user_id = ? AND (points LIKE '[{%' OR json_extract(points, '$[0][0]') > 1000000000)").run(uid);
const runs = db.prepare("SELECT id, start_utc, duration_s, distance_m FROM activities WHERE user_id = ? AND sport = 'run' AND hidden = 0 AND id NOT IN (SELECT activity_id FROM activity_tracks) ORDER BY start_utc DESC LIMIT 6").all(uid);
const addTrack = db.prepare("INSERT OR IGNORE INTO activity_tracks (activity_id, user_id, points, efforts, updated_at, source) VALUES (?,?,?,?,?,'file')");
for (const r of runs) {
  const n = 120; const pts = [];
  for (let i = 0; i <= n; i++) { const [lat, lon] = loop(i, n); pts.push([Math.round((r.duration_s * i) / n), lat, lon, Math.round(((r.distance_m || 5000) * i) / n), Math.round(180 + 12 * Math.sin(i / 9)), 138 + Math.round(14 * Math.sin(i / 14) + rnd() * 4)]); }
  addTrack.run(r.id, uid, JSON.stringify(pts), '{}', now);
}

// Journal for the last ten days.
const jr = db.prepare('INSERT OR IGNORE INTO journal (user_id, date, data, updated_at) VALUES (?,?,?,?)');
const flags = ['stretching', 'meditation', 'sauna', 'late_meal', 'sunlight', 'supplements', 'stressful_day', 'screens_late'];
for (let back = 0; back < 10; back++) {
  const habits = { water: 5 + Math.floor(rnd() * 5), caffeine: Math.floor(rnd() * 3), alcohol: rnd() < 0.2 ? 1 : 0 };
  for (const f of flags) if (rnd() < 0.35) habits[f] = true;
  jr.run(uid, local(back), JSON.stringify({ habits, mood: 3 + Math.floor(rnd() * 3), note: back === 0 ? 'Legs felt good on the hills.' : '', off: [], overrides: {} }), now);
}

// Blood pressure, lab results.
if (!db.prepare('SELECT 1 FROM bp_readings WHERE user_id = ? LIMIT 1').get(uid)) {
  for (let back = 0; back < 14; back += 2) db.prepare('INSERT INTO bp_readings (user_id, date, time, systolic, diastolic, pulse, note, created_at) VALUES (?,?,?,?,?,?,?,?)').run(uid, local(back), '07:30', 114 + Math.floor(rnd() * 14), 70 + Math.floor(rnd() * 10), 56 + Math.floor(rnd() * 8), null, now);
}
if (!db.prepare('SELECT 1 FROM lab_results WHERE user_id = ? LIMIT 1').get(uid)) {
  const labs = [['LDL cholesterol', 96, 'mg/dL', 0, 100], ['HDL cholesterol', 58, 'mg/dL', 40, 100], ['Ferritin', 74, 'ng/mL', 30, 300], ['Vitamin D', 41, 'ng/mL', 30, 100], ['Fasting glucose', 88, 'mg/dL', 70, 99]];
  for (const [name, value, unit, low, high] of labs) for (const back of [120, 20]) db.prepare('INSERT INTO lab_results (user_id, date, name, value, unit, low, high, note, created_at) VALUES (?,?,?,?,?,?,?,?,?)').run(uid, local(back), name, Math.round(value * (back > 100 ? 1.08 : 1)), unit, low, high, null, now);
}

// Strength sessions, so the Strength screen has something to show.
if (!db.prepare('SELECT 1 FROM strength WHERE user_id = ? LIMIT 1').get(uid)) {
  const lift = (exercise, sets, reps, weight_kg) => ({ exercise, sets, reps, weight_kg });
  for (const [back, sets] of [[0, [lift('Squat', 4, 5, 84), lift('Romanian deadlift', 3, 8, 70), lift('Walking lunge', 3, 10, 20)]], [3, [lift('Bench press', 4, 6, 61), lift('Bent-over row', 4, 8, 52), lift('Pull-up', 3, 6, null)]], [8, [lift('Squat', 4, 5, 82), lift('Overhead press', 3, 8, 38)]], [15, [lift('Squat', 4, 5, 79), lift('Bench press', 4, 6, 59)]]])
    db.prepare('INSERT INTO strength (user_id, date, data, created_at) VALUES (?,?,?,?)').run(uid, local(back), JSON.stringify({ sets, notes: '' }), now);
}

// A race to train for, so the Plan screen has a plan.
const mine = JSON.parse(db.prepare('SELECT settings FROM users WHERE id = ?').get(uid).settings || '{}');
if (!mine.races?.length) db.prepare('UPDATE users SET settings = ? WHERE id = ?').run(JSON.stringify({ ...mine, races: [{ name: 'Spring Half', date: local(-80), distance_m: 21097.5, goal_s: 6600, priority: 'A' }] }), uid);

// Three made-up friends, one challenge, a feeling note on the latest run.
const people = [['Maya Okafor', 'maya', 52, 'run'], ['Jonas Lind', 'jonas', 38, 'run'], ['Priya Nair', 'priya', 61, 'run']];
const friendIds = [];
for (const [name, sub] of people) {
  const email = `${sub}@demo.invalid`;
  const id = db.prepare("INSERT INTO users (iss, sub, email, name, is_admin, created_at) VALUES ('demo', ?, ?, ?, 0, ?) ON CONFLICT(iss, sub) DO UPDATE SET name = name RETURNING id").get(sub, email, name, now).id;
  friendIds.push(id);
  const [a, b] = uid < id ? [uid, id] : [id, uid];
  db.prepare('INSERT OR IGNORE INTO friendships (user_a, user_b, created_at) VALUES (?,?,?)').run(a, b, now);
}
for (const [i, id] of friendIds.entries()) {
  if (db.prepare('SELECT 1 FROM activities WHERE user_id = ? LIMIT 1').get(id)) continue;
  for (let k = 0; k < 8; k++) {
    const d = local(1 + k * 3 + i); const start = Math.floor(Date.parse(`${d}T0${6 + i}:30:00`) / 1000); const dur = 1900 + Math.floor(rnd() * 1800); const dist = Math.round(dur * (2.8 + rnd() * 0.5));
    db.prepare("INSERT INTO activities (user_id, start_utc, end_utc, local_date, local_time, sport, sport_raw, name, duration_s, distance_m, elevation_m, avg_hr, kcal, sources, updated_at) VALUES (?,?,?,?,?,'run','running',?,?,?,?,?,?,'demo',?)").run(id, start, start + dur, d, `0${6 + i}:30:00`, ['Easy run', 'Tempo run', 'Long run', 'Hill repeats'][k % 4], dur, dist, 30 + Math.floor(rnd() * 120), 140 + Math.floor(rnd() * 20), Math.round(dur / 6), now);
  }
}
for (const id of friendIds) {
  db.prepare("DELETE FROM activity_tracks WHERE user_id = ? AND json_extract(points, '$[0][0]') > 1000000000").run(id);
  db.prepare("UPDATE users SET settings = ? WHERE id = ? AND iss = 'demo' AND COALESCE(settings, '{}') = '{}'").run(JSON.stringify({ share: { splits: true } }), id);
  for (const r of db.prepare('SELECT id, start_utc, duration_s, distance_m FROM activities WHERE user_id = ? AND id NOT IN (SELECT activity_id FROM activity_tracks) ORDER BY start_utc DESC LIMIT 8').all(id)) {
    const n = 200; const pts = []; let t = 0;
    const paces = Array.from({ length: n }, (_, i) => 1 + 0.08 * Math.sin(i / 11) + 0.05 * (rnd() - 0.5));
    const sum = paces.reduce((s, p) => s + p, 0);
    for (let i = 0; i <= n; i++) { const [lat, lon] = loop(i, n); pts.push([Math.round(t), lat, lon, Math.round((r.distance_m * i) / n), Math.round(180 + 14 * Math.sin(i / 16) + 6 * Math.sin(i / 7)), 140]); t += (r.duration_s * (paces[i] ?? 1)) / sum; }
    addTrack.run(r.id, id, JSON.stringify(pts), '{}', now);
  }
}
if (!db.prepare('SELECT 1 FROM challenges WHERE creator_id = ? LIMIT 1').get(uid)) {
  try {
    const m = local(0).slice(0, 7);
    const ch = db.prepare('INSERT INTO challenges (creator_id, title, metric, sport, month, created_at) VALUES (?,?,?,?,?,?) RETURNING id').get(uid, 'December miles', 'distance', 'run', m, now).id;
    for (const id of [uid, ...friendIds]) db.prepare('INSERT OR IGNORE INTO challenge_members (challenge_id, user_id, joined_at) VALUES (?,?,?)').run(ch, id, now);
  } catch (e) { console.log('Skipped the challenge:', e.message); }
}
const latest = db.prepare('SELECT id FROM activities WHERE user_id = ? AND hidden = 0 ORDER BY start_utc DESC LIMIT 1').get(uid);
if (latest) db.prepare('INSERT OR IGNORE INTO reflections (user_id, activity_id, feel, note, updated_at) VALUES (?,?,?,?,?)').run(uid, latest.id, 4, 'Easy pace, strong finish.', now);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const db = openDb(process.env.DATA_DIR || './data');
  fillDemo(db);
  db.close();
  console.log('Demo data filled in.');
}
