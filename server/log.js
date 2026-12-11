// Strength sessions and activity photos. Only their owner can read them.
import { randomUUID } from 'node:crypto';
import { HttpError } from './security.js';
import { UNNAMED, LEAVE_SETS } from './garmin-sets.js';
import { now } from './db.js';

const bad = (m) => { throw new HttpError(400, m); };
const clean = (v, n) => String(v || '').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, n);

export function parseStrength(b) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(b?.date) || !Number.isFinite(Date.parse(b.date))) bad('Choose the date');
  if (!Array.isArray(b.sets) || !b.sets.length || b.sets.length > 100) bad('Add between 1 and 100 lines');
  const sets = b.sets.map((x) => {
    const exercise = clean(x?.exercise, 60);
    if (!exercise) bad('Name each exercise');
    if (!(Number.isInteger(x.sets) && x.sets >= 1 && x.sets <= 50 && Number.isInteger(x.reps) && x.reps >= 1 && x.reps <= 1000)) bad('Enter sets and reps as whole numbers');
    if (x.weight_kg != null && !(typeof x.weight_kg === 'number' && x.weight_kg >= 0 && x.weight_kg <= 1000)) bad('Weight is out of range');
    // The watch's exercise code stays with an imported line, so a corrected name is used next time.
    const code = /^\d{1,5}:\d{1,5}$/.test(x.code) ? { code: x.code } : {};
    return { exercise, sets: x.sets, reps: x.reps, weight_kg: x.weight_kg ?? null, ...code };
  });
  return { date: b.date, notes: clean(b.notes, 500), sets };
}

const nameKey = (name) => name.toLowerCase().replace(/\s+/g, ' ').trim();

// One entry per exercise, newest first: its best, what each session held, and one chart point a day
// (the heaviest set). Lines the watch could not name are left out, because they mix many exercises.
// `same` lists names the watch recorded with the same exercise code, which are most likely one exercise.
export function exerciseBests(sessions) {
  const out = new Map();
  const byCode = new Map();
  let unnamed = 0;
  for (const s of [...sessions].sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id)) {
    const here = new Map();
    for (const x of s.sets) {
      if (x.exercise === UNNAMED) { unnamed += 1; continue; }
      const key = nameKey(x.exercise);
      const e = out.get(key) || { exercise: x.exercise, best_kg: null, bestDate: null, most_reps: null, mostRepsDate: null, one_rm: null, last: null, days: [], history: [] };
      out.set(key, e);
      if (x.code) byCode.set(x.code, (byCode.get(x.code) || new Map()).set(key, e.exercise));
      const kg = x.weight_kg > 0 ? x.weight_kg : null;
      if (kg !== null && (e.best_kg === null || kg > e.best_kg)) { e.best_kg = kg; e.bestDate = s.date; }
      if (kg === null && (e.most_reps === null || x.reps > e.most_reps)) { e.most_reps = x.reps; e.mostRepsDate = s.date; }
      // Epley's formula, which stops being meaningful for long sets.
      if (kg !== null && x.reps <= 12) {
        const est = x.reps === 1 ? kg : kg * (1 + x.reps / 30);
        if (!e.one_rm || est > e.one_rm.kg) e.one_rm = { kg: Math.round(est * 100) / 100, date: s.date, estimated: x.reps > 1 };
      }
      let d = here.get(key);
      if (!d) { d = { date: s.date, session: s.id, sets: 0, reps_min: x.reps, reps_max: x.reps, kg_min: null, kg_max: null, bodyweight: false }; here.set(key, d); e.days.push(d); }
      d.sets += x.sets;
      d.reps_min = Math.min(d.reps_min, x.reps);
      d.reps_max = Math.max(d.reps_max, x.reps);
      if (kg === null) d.bodyweight = true;
      else { d.kg_min = d.kg_min === null ? kg : Math.min(d.kg_min, kg); d.kg_max = d.kg_max === null ? kg : Math.max(d.kg_max, kg); }
    }
    for (const [key, d] of here) {
      const e = out.get(key);
      e.last = { date: d.date, sets: d.sets, reps: d.reps_max, weight_kg: d.kg_max };
      if (d.kg_max === null) continue;
      const prev = e.history.at(-1);
      if (prev && prev[0] === d.date) prev[1] = Math.max(prev[1], d.kg_max);
      else e.history.push([d.date, d.kg_max]);
    }
  }
  const exercises = [...out.values()].map((e) => ({ ...e, days: e.days.reverse() })).sort((a, b) => b.last.date.localeCompare(a.last.date) || a.exercise.localeCompare(b.exercise));
  const same = [...byCode.values()].filter((names) => names.size > 1).map((names) => [...names.values()].sort());
  return { exercises, same: [...new Map(same.map((n) => [n.join('\n'), n])).values()], unnamed };
}

// Bests for each lift: heaviest weight, estimated one-rep max, most weight moved in a session and,
// for bodyweight work, most reps in a set. A tie keeps the earlier date.
export function liftRecords(sessions) {
  const out = new Map();
  for (const s of [...sessions].sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id)) {
    const volume = new Map();
    for (const x of s.sets) {
      if (x.exercise === UNNAMED) continue;
      const key = x.exercise.toLowerCase().replace(/\s+/g, ' ');
      const e = out.get(key) || { exercise: x.exercise, sessions: new Set(), heaviest: null, oneRm: null, volume: null, reps: null };
      out.set(key, e);
      e.sessions.add(s.id);
      const at = { date: s.date, session: s.id };
      const keep = (field, value, extra) => { if (value > 0 && (!e[field] || value > e[field].value)) e[field] = { ...at, value, ...extra }; };
      if (x.weight_kg > 0) {
        keep('heaviest', x.weight_kg, { reps: x.reps });
        // Epley's formula, which stops being meaningful for long sets.
        if (x.reps <= 12) keep('oneRm', x.reps === 1 ? x.weight_kg : x.weight_kg * (1 + x.reps / 30), { estimated: x.reps > 1 });
        volume.set(key, (volume.get(key) || 0) + x.sets * x.reps * x.weight_kg);
      } else keep('reps', x.reps);
    }
    for (const [key, value] of volume) {
      const e = out.get(key);
      if (!e.volume || value > e.volume.value) e.volume = { date: s.date, session: s.id, value };
    }
  }
  return [...out.values()].map((e) => ({ ...e, sessions: e.sessions.size })).sort((a, b) => b.sessions - a.sessions || a.exercise.localeCompare(b.exercise));
}

// Drops everything but the picture itself, so no location or camera details are ever stored.
export function stripJpeg(buf) {
  const fail = () => bad('Only JPEG pictures can be added');
  if (buf.length < 100 || buf[0] !== 0xff || buf[1] !== 0xd8) fail();
  const keep = [buf.subarray(0, 2)];
  let at = 2;
  while (at + 4 <= buf.length) {
    if (buf[at] !== 0xff) fail();
    const marker = buf[at + 1];
    if (marker === 0xda) { keep.push(buf.subarray(at)); return Buffer.concat(keep); }
    const end = at + 2 + buf.readUInt16BE(at + 2);
    if (end > buf.length) fail();
    const metadata = (marker >= 0xe1 && marker <= 0xef) || marker === 0xfe;
    if (!metadata) keep.push(buf.subarray(at, end));
    at = end;
  }
  return fail();
}

export function createLog(db) {
  const q = {
    // An imported session goes with its Garmin activity, and is out of sight while that is removed.
    sessions: db.prepare(`SELECT s.id, s.date, s.data, s.external_id, a.id AS activity_id FROM strength s
      LEFT JOIN activity_sources x ON x.user_id = s.user_id AND x.source = 'garmin' AND x.external_id = s.external_id
      LEFT JOIN activities a ON a.id = x.activity_id AND a.hidden = 0
      WHERE s.user_id = ? AND (s.external_id IS NULL OR a.id IS NOT NULL) ORDER BY s.date DESC, s.id DESC`),
    update: db.prepare('UPDATE strength SET date = ?, data = ? WHERE id = ? AND user_id = ?'),
    rows: db.prepare('SELECT id, date, data, external_id FROM strength WHERE user_id = ?'),
    one: db.prepare('SELECT data, external_id FROM strength WHERE id = ? AND user_id = ?'),
    // A session read from a Garmin file that the person changed is not read from the file again.
    leave: db.prepare('INSERT INTO set_tries (user_id, external_id, tries) VALUES (?,?,?) ON CONFLICT(user_id, external_id) DO UPDATE SET tries = excluded.tries'),
    count: db.prepare('SELECT count(*) AS n FROM strength WHERE user_id = ?'),
    add: db.prepare('INSERT INTO strength (user_id, date, data, created_at) VALUES (?,?,?,?) RETURNING id'),
    del: db.prepare('DELETE FROM strength WHERE id = ? AND user_id = ?'),
    activity: db.prepare('SELECT id FROM activities WHERE id = ? AND user_id = ?'),
    photos: db.prepare('SELECT token FROM photos WHERE activity_id = ? AND user_id = ? ORDER BY id'),
    photoCount: db.prepare('SELECT count(*) AS n, count(*) FILTER (WHERE activity_id = ?) AS here FROM photos WHERE user_id = ?'),
    addPhoto: db.prepare('INSERT INTO photos (token, user_id, activity_id, data, created_at) VALUES (?,?,?,?,?)'),
    photo: db.prepare('SELECT data FROM photos WHERE token = ? AND user_id = ?'),
    delPhoto: db.prepare('DELETE FROM photos WHERE token = ? AND user_id = ?'),
    allPhotos: db.prepare('SELECT activity_id, created_at, data FROM photos WHERE user_id = ?'),
  };
  const sessions = (userId) => q.sessions.all(userId).map((r) => ({ id: r.id, date: r.date, ...JSON.parse(r.data), ...(r.external_id ? { garmin: true, activity_id: r.activity_id } : {}) }));
  const missing = (what) => { throw new HttpError(404, `${what} not found`); };
  const leave = (userId, externalId) => { if (externalId) q.leave.run(userId, externalId, LEAVE_SETS); };
  return {
    sessions,
    strength(userId) { const all = sessions(userId); return { sessions: all, ...exerciseBests(all) }; },
    // `workouts` are the person's activities, so a lift can open the watch's recording of that day.
    lifts(userId, workouts) {
      const onDay = new Map(workouts.filter((a) => a.sport === 'strength').map((a) => [a.local_date, a.id]));
      const all = sessions(userId);
      const recorded = new Map(all.filter((s) => s.activity_id).map((s) => [s.id, s.activity_id]));
      const lifts = liftRecords(all);
      for (const lift of lifts) for (const r of [lift.heaviest, lift.oneRm, lift.volume, lift.reps]) if (r) r.activity = recorded.get(r.session) ?? onDay.get(r.date);
      return lifts;
    },
    addSession(userId, body) {
      const s = parseStrength(body);
      if (q.count.get(userId).n >= 3000) bad('The log is full');
      const sets = s.sets.map((x) => (x.code ? { ...x, named: true } : x));
      return q.add.get(userId, s.date, JSON.stringify({ notes: s.notes, sets }), now()).id;
    },
    // A line keeps the watch's code. Its name counts as one the person chose unless it is the name the line
    // already had and that name was not theirs.
    editSession(userId, id, body) {
      const s = parseStrength(body);
      const old = q.one.get(id, userId) || missing('Session');
      const before = new Map(JSON.parse(old.data).sets.filter((x) => x.code).map((x) => [`${x.code}|${x.exercise}`, x.named]));
      const sets = s.sets.map((x) => {
        if (!x.code) return x;
        const was = before.get(`${x.code}|${x.exercise}`);
        return before.has(`${x.code}|${x.exercise}`) ? (was === undefined ? x : { ...x, named: was }) : { ...x, named: true };
      });
      if (!q.update.run(s.date, JSON.stringify({ notes: s.notes, sets }), id, userId).changes) missing('Session');
      leave(userId, old.external_id);
    },
    // Renames an exercise everywhere, which also joins it to another of the new name. With `code`, only the
    // lines the watch recorded with that exercise code change. The new name is remembered for later imports
    // only when every line renamed has the same code; a name given to several watch exercises at once is not.
    rename(userId, body) {
      const from = nameKey(clean(body?.from, 60));
      const to = clean(body?.to, 60);
      const code = /^\d{1,5}:\d{1,5}$/.test(body?.code) ? body.code : null;
      if (!from || !to) bad('Name the exercise');
      const rows = q.rows.all(userId).map((row) => ({ row, data: JSON.parse(row.data) }))
        .map((r) => ({ ...r, hits: r.data.sets.filter((x) => nameKey(x.exercise) === from && (!code || x.code === code)) })).filter((r) => r.hits.length);
      if (!rows.length) missing('Exercise');
      const codes = new Set(rows.flatMap((r) => r.hits.map((x) => x.code).filter(Boolean)));
      for (const { row, data, hits } of rows) {
        for (const x of hits) {
          x.exercise = to;
          if (x.code) x.named = codes.size === 1;
        }
        q.update.run(row.date, JSON.stringify(data), row.id, userId);
        leave(userId, row.external_id);
      }
    },
    forActivity: (userId, activityId) => sessions(userId).filter((s) => s.activity_id === activityId),
    removeSession(userId, id) {
      const old = q.one.get(id, userId);
      if (!q.del.run(id, userId).changes) missing('Session');
      leave(userId, old.external_id);
    },
    photos: (userId, activityId) => q.photos.all(activityId, userId).map((r) => r.token),
    addPhoto(userId, activityId, base64) {
      if (!q.activity.get(activityId, userId)) missing('Activity');
      const data = stripJpeg(Buffer.from(String(base64 || ''), 'base64'));
      if (data.length > 900_000) bad('That picture is too large');
      const n = q.photoCount.get(activityId, userId);
      if (n.here >= 8) bad('Up to 8 pictures an activity');
      if (n.n >= 500) bad('Up to 500 pictures in total');
      const token = randomUUID();
      q.addPhoto.run(token, userId, activityId, data, now());
      return token;
    },
    photo: (userId, token) => q.photo.get(token, userId)?.data ?? missing('Picture'),
    removePhoto(userId, token) { if (!q.delPhoto.run(token, userId).changes) missing('Picture'); },
    exportPhotos: (userId) => q.allPhotos.all(userId).map((r) => ({ activity_id: r.activity_id, added_at: r.created_at, jpeg_base64: Buffer.from(r.data).toString('base64') })),
  };
}
