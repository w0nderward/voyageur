// The de-duplication engine.
//
// Activities: every incoming record is kept in activity_sources, keyed by (source, external_id),
// so re-syncing the same record only updates it. A new record is attached to an existing
// canonical activity when the two overlap in time and have compatible sports; otherwise it
// becomes a new canonical activity. Canonical fields are filled from the linked records in
// source-priority order (Garmin first by default).
//
// Daily values (steps, sleep, resting HR ...) are stored per source and the dashboard picks one
// source per day and metric. Values from different sources are never added together.
import { randomUUID } from 'node:crypto';
import { now, tx } from './db.js';
import { sportsCompatible, KINDS, kindOf, normalizeSport } from './sports.js';

export const SOURCES = ['garmin', 'apple', 'strava', 'google_health', 'oura', 'polar', 'whoop', 'withings'];
export const METRICS = {
  steps: { min: 0, max: 200000 },
  resting_hr: { min: 20, max: 150 },
  hrv_rmssd: { min: 1, max: 300 }, // Garmin overnight HRV (RMSSD)
  hrv_sdnn: { min: 1, max: 300 }, // Apple HRV (SDNN) - a different measure, kept separate
  sleep_s: { min: 0, max: 86400 },
  weight_kg: { min: 20, max: 400 },
  vo2max: { min: 10, max: 100 },
  stress: { min: 0, max: 100 },
  // Calories burned from moving over the whole day (not only in workouts).
  active_kcal: { min: 0, max: 20000 },
  // Food eaten that day, from Apple Health or a food app.
  intake_kcal: { min: 0, max: 30000 },
  protein_g: { min: 0, max: 1500 },
  carbs_g: { min: 0, max: 3000 },
  fat_g: { min: 0, max: 1500 },
  fiber_g: { min: 0, max: 600 },
};
const FIELDS = ['name', 'duration_s', 'distance_m', 'elevation_m', 'avg_hr', 'kcal'];
const MATCH_WINDOW = 120; // seconds between start times that always counts as the same session
const MIN_OVERLAP = 0.6; // share of the shorter activity that must overlap

export function overlapScore(a, b) {
  const overlap = Math.max(0, Math.min(a.end_utc, b.end_utc) - Math.max(a.start_utc, b.start_utc));
  const shorter = Math.max(1, Math.min(a.end_utc - a.start_utc, b.end_utc - b.start_utc));
  return { ratio: overlap / shorter, startDelta: Math.abs(a.start_utc - b.start_utc) };
}

// A recording many times longer than another (a watch left running) covers other workouts without
// being a copy of any of them. Nor is one under a quarter of the other's length (a recording started by
// accident for a minute or two), however close their starts.
const differentLengths = (a, b) => {
  const [short, long] = [a.end_utc - a.start_utc, b.end_utc - b.start_utc].sort((x, y) => x - y);
  return 4 * Math.max(1, short) < long || (long > 3 * Math.max(1, short) && long - short > 3600);
};

export function isSameSession(a, b) {
  if (!sportsCompatible(a.sport, b.sport) || differentLengths(a, b)) return false;
  const { ratio, startDelta } = overlapScore(a, b);
  return ratio >= MIN_OVERLAP || startDelta <= MATCH_WINDOW;
}

// Garmin Connect never holds two copies of one workout from one device, so two Garmin records belong
// together only when both name their device and the devices differ (a watch and a bike computer, say).
const sameGarminDevice = (a, b) => a == null || b == null || String(a) === String(b);

export function priorityOf(settings) {
  const p = Array.isArray(settings?.priority) ? settings.priority.filter((s) => SOURCES.includes(s)) : [];
  for (const s of SOURCES) if (!p.includes(s)) p.push(s);
  return p;
}

// Hand-entered records rank after every synced source.
const rankOf = (priority, source) => (priority.includes(source) ? priority.indexOf(source) : priority.length);

// Fields the user may override on any activity.
export const EDITABLE = ['name', 'sport', 'kind', 'distance_m', 'duration_s', 'elevation_m'];

export function createStore(db) {
  const q = {
    findLink: db.prepare('SELECT id, activity_id FROM activity_sources WHERE user_id = ? AND source = ? AND external_id = ?'),
    linkData: db.prepare('SELECT data FROM activity_sources WHERE id = ?'),
    updateLink: db.prepare('UPDATE activity_sources SET data = ?, updated_at = ? WHERE id = ?'),
    insertLink: db.prepare('INSERT INTO activity_sources (user_id, activity_id, source, external_id, data, updated_at, batch) VALUES (?,?,?,?,?,?,?)'),
    addTrackIfNone: db.prepare('INSERT OR IGNORE INTO activity_tracks (activity_id, user_id, points, efforts, updated_at) VALUES (?,?,?,?,?)'),
    addBatch: db.prepare('INSERT OR IGNORE INTO import_batches (id, user_id, kind, at) VALUES (?,?,?,?)'),
    batches: db.prepare(`SELECT b.id, b.kind, b.at, (SELECT COUNT(*) FROM activity_sources s WHERE s.user_id = b.user_id AND s.batch = b.id) AS n,
        (SELECT COUNT(*) FROM daily_batch d WHERE d.user_id = b.user_id AND d.batch = b.id) AS days
      FROM import_batches b WHERE b.user_id = ? AND b.at >= ? ORDER BY b.at DESC LIMIT 10`),
    batchLinks: db.prepare('SELECT id, activity_id, source FROM activity_sources WHERE user_id = ? AND batch = ?'),
    linkCount: db.prepare('SELECT COUNT(*) AS n FROM activity_sources WHERE activity_id = ?'),
    deleteLink: db.prepare('DELETE FROM activity_sources WHERE id = ?'),
    deleteActivity: db.prepare('DELETE FROM activities WHERE id = ? AND user_id = ?'),
    dropSrcTrack: db.prepare('DELETE FROM source_tracks WHERE activity_id = ? AND source = ?'),
    dropMainTrack: db.prepare('DELETE FROM activity_tracks WHERE activity_id = ? AND source = ?'),
    dropBatch: db.prepare('DELETE FROM import_batches WHERE user_id = ? AND id = ?'),
    candidates: db.prepare(`SELECT a.id, a.start_utc, a.end_utc, a.hidden, COALESCE(a.auto_sport, a.sport) AS sport,
        (SELECT json_group_array(json_extract(s.data, '$.device_id')) FROM activity_sources s WHERE s.activity_id = a.id AND s.source = 'garmin') AS garmin
      FROM activities a WHERE a.user_id = ? AND a.start_utc < ? AND a.end_utc > ?`),
    // Activities only one source recorded, from a time on, with that source's id for each.
    onlyFrom: db.prepare(`SELECT a.id, s.external_id FROM activity_sources s JOIN activities a ON a.id = s.activity_id
      WHERE s.user_id = ? AND s.source = ? AND a.hidden = 0 AND a.start_utc >= ?
      AND NOT EXISTS (SELECT 1 FROM activity_sources o WHERE o.activity_id = a.id AND o.source != s.source)`),
    insertActivity: db.prepare(`INSERT INTO activities (user_id, start_utc, end_utc, local_date, sport, updated_at) VALUES (?,?,?,?,?,?) RETURNING id`),
    links: db.prepare('SELECT id, source, data, updated_at FROM activity_sources WHERE activity_id = ?'),
    moveLink: db.prepare('UPDATE activity_sources SET activity_id = ? WHERE id = ?'),
    updateActivity: db.prepare(`UPDATE activities SET start_utc=?, end_utc=?, local_date=?, local_time=?, sport=?, sport_raw=?, name=?, duration_s=?, distance_m=?,
      elevation_m=?, avg_hr=?, kcal=?, sources=?, auto_sport=?, kind=?, updated_at=? WHERE id = ?`),
    edits: db.prepare('SELECT edits FROM activities WHERE id = ?'),
    own: db.prepare('SELECT * FROM activities WHERE id = ? AND user_id = ?'),
    setTags: db.prepare('UPDATE activities SET tags = ? WHERE id = ?'),
    setEffortIfNone: db.prepare('UPDATE activities SET effort = ?, updated_at = ? WHERE id = ? AND effort IS NULL'),
    setEdits: db.prepare('UPDATE activities SET edits = ?, notes = ?, effort = ?, updated_at = ? WHERE id = ?'),
    setTrack: db.prepare(`INSERT INTO activity_tracks (activity_id, user_id, points, efforts, updated_at) VALUES (?,?,?,?,?)
      ON CONFLICT(activity_id) DO UPDATE SET points = excluded.points, efforts = excluded.efforts, updated_at = excluded.updated_at, source = 'file'`),
    track: db.prepare('SELECT points, efforts, source FROM activity_tracks WHERE activity_id = ?'),
    srcTracks: db.prepare('SELECT source, points, efforts FROM source_tracks WHERE activity_id = ?'),
    setSrcTrack: db.prepare(`INSERT INTO source_tracks (activity_id, user_id, source, points, efforts, updated_at) VALUES (?,?,?,?,?,?)
      ON CONFLICT(activity_id, source) DO UPDATE SET points = excluded.points, efforts = excluded.efforts, updated_at = excluded.updated_at`),
    dropTracks: db.prepare('DELETE FROM activity_tracks WHERE user_id = ? AND source = ?'),
    appleLink: db.prepare("SELECT activity_id FROM activity_sources WHERE user_id = ? AND source = 'apple' AND external_id = ?"),
    // A route from an imported file is never replaced by the one in the Apple export.
    setRoute: db.prepare(`INSERT INTO activity_tracks (activity_id, user_id, points, efforts, updated_at, source) VALUES (?,?,?,?,?,'apple')
      ON CONFLICT(activity_id) DO UPDATE SET points = excluded.points, efforts = excluded.efforts, updated_at = excluded.updated_at WHERE activity_tracks.source = 'apple'`),
    setPrivate: db.prepare('UPDATE activities SET private = ?, updated_at = ? WHERE id = ? AND user_id = ?'),
    setHidden: db.prepare('UPDATE activities SET hidden = ?, updated_at = ? WHERE id = ? AND user_id = ?'),
    upsertDaily: db.prepare(`INSERT INTO daily_values (user_id, date, metric, source, value, updated_at, batch) VALUES (?,?,?,?,?,?,?)
      ON CONFLICT(user_id, date, metric, source) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at, batch = excluded.batch`),
    dailyOne: db.prepare('SELECT value, batch FROM daily_values WHERE user_id = ? AND date = ? AND metric = ? AND source = ?'),
    // The first time an import writes a reading, what was there before it (and which import wrote that).
    dailyBefore: db.prepare('INSERT OR IGNORE INTO daily_batch (user_id, batch, date, metric, source, prev, prev_batch) VALUES (?,?,?,?,?,?,?)'),
    batchDaily: db.prepare('SELECT date, metric, source, prev, prev_batch FROM daily_batch WHERE user_id = ? AND batch = ?'),
    passBefore: db.prepare('UPDATE daily_batch SET prev = ?, prev_batch = ? WHERE user_id = ? AND prev_batch = ? AND date = ? AND metric = ? AND source = ?'),
    restoreDaily: db.prepare('UPDATE daily_values SET value = ?, batch = ?, updated_at = ? WHERE user_id = ? AND date = ? AND metric = ? AND source = ?'),
    deleteDaily: db.prepare('DELETE FROM daily_values WHERE user_id = ? AND date = ? AND metric = ? AND source = ?'),
    dropBatchDaily: db.prepare('DELETE FROM daily_batch WHERE user_id = ? AND batch = ?'),
    dailyRange: db.prepare('SELECT date, metric, source, value FROM daily_values WHERE user_id = ? AND date >= ? AND date <= ?'),
    activityIdsForSource: db.prepare('SELECT DISTINCT activity_id FROM activity_sources WHERE user_id = ? AND source = ?'),
    deleteLinksForSource: db.prepare('DELETE FROM activity_sources WHERE user_id = ? AND source = ?'),
    deleteOrphans: db.prepare('DELETE FROM activities WHERE user_id = ? AND id NOT IN (SELECT activity_id FROM activity_sources WHERE user_id = ?)'),
    deleteDailyForSource: db.prepare('DELETE FROM daily_values WHERE user_id = ? AND source = ?'),
    userActivityIds: db.prepare('SELECT id FROM activities WHERE user_id = ?'),
  };

  function rankLinks(links, priority) {
    const completeness = (d) => FIELDS.reduce((n, f) => n + (d[f] != null ? 1 : 0), 0);
    return links
      .map((l) => ({ id: l.id, source: l.source, d: JSON.parse(l.data) }))
      .map((l) => (l.d.sport === 'other' && l.d.sport_raw ? { ...l, d: { ...l.d, sport: normalizeSport(l.d.sport_raw) } } : l))
      .sort((a, b) => (rankOf(priority, a.source) - rankOf(priority, b.source))
        || (completeness(b.d) - completeness(a.d))
        || ((b.d.end_utc - b.d.start_utc) - (a.d.end_utc - a.d.start_utc)));
  }

  // Puts each daily reading an import wrote back as it was before. A reading something newer has written since
  // stays; if that newer import is undone later, it goes back to what was there before this one.
  function undoDaily(userId, batchId) {
    let n = 0;
    const t = now();
    for (const r of q.batchDaily.all(userId, batchId)) {
      const cur = q.dailyOne.get(userId, r.date, r.metric, r.source);
      if (cur && cur.batch !== batchId) {
        q.passBefore.run(r.prev, r.prev_batch, userId, batchId, r.date, r.metric, r.source);
        continue;
      }
      if (r.prev == null) q.deleteDaily.run(userId, r.date, r.metric, r.source);
      else q.restoreDaily.run(r.prev, r.prev_batch, t, userId, r.date, r.metric, r.source);
      n += 1;
    }
    q.dropBatchDaily.run(userId, batchId);
    return n;
  }

  function recompute(activityId, priority) {
    const ranked = rankLinks(q.links.all(activityId), priority);
    if (!ranked.length) return;
    const top = ranked[0].d;
    const pick = (f) => {
      for (const r of ranked) if (r.d[f] != null) return r.d[f];
      return null;
    };
    const sport = ranked.find((r) => r.d.sport !== 'other')?.d.sport || top.sport;
    // Garmin's total for a day at a ski resort counts the lift rides too, so another source's distance, which
    // counts only the runs, comes first there. With Garmin alone, its figure is still used.
    const liftsCounted = (r) => r.source === 'garmin' && sport === 'ski' && !/backcountry|cross_country|nordic|skate/i.test(String(r.d.sport_raw || ''));
    const pickDistance = () => {
      for (const r of ranked) if (r.d.distance_m != null && !liftsCounted(r)) return r.d.distance_m;
      return pick('distance_m');
    };
    const sources = [...new Set(ranked.map((r) => r.source))].join(',');
    const edits = JSON.parse(q.edits.get(activityId)?.edits || '{}');
    const value = (f, auto) => (edits[f] !== undefined ? edits[f] : auto);
    // The kind comes from the first recording that names one (a device's own type, or the indoor flag).
    const indoor = ranked.some((r) => r.d.indoor === 1 || r.d.indoor === true);
    const named = ranked.find((r) => r.d.sport === sport && r.d.sport_raw && !['manual', 'file'].includes(r.d.sport_raw));
    const autoKind = named ? kindOf(sport, named.d.sport_raw, indoor) : kindOf(sport, '', indoor);
    const finalSport = value('sport', sport);
    let kind = edits.kind !== undefined ? edits.kind : (finalSport === sport ? autoKind : '');
    if (!KINDS[finalSport]?.[kind]) kind = '';
    q.updateActivity.run(top.start_utc, top.end_utc, top.local_date, top.local_time ?? null, finalSport, top.sport_raw ?? null,
      value('name', pick('name')), value('duration_s', pick('duration_s')), value('distance_m', ['strength', 'yoga'].includes(sport) ? null : pickDistance()), value('elevation_m', pick('elevation_m')),
      pick('avg_hr'), pick('kcal'), sources, sport, kind, now(), activityId);
  }

  // A rating from the watch's service only fills an empty effort; one you set yourself is never replaced.
  function fillEffort(activityId, effort) {
    if (Number.isInteger(effort) && effort >= 1 && effort <= 10) q.setEffortIfNone.run(effort, now(), activityId);
  }

  // rec: { start_utc, end_utc, local_date, sport, sport_raw, name, duration_s, distance_m, elevation_m, avg_hr, kcal }
  function upsertActivity(userId, source, externalId, rec, priority, batch = null) {
    const data = JSON.stringify(rec);
    const link = q.findLink.get(userId, source, externalId);
    if (link) {
      // A sparser copy of the same record (e.g. from a Shortcut) must not erase fields we already have.
      const old = JSON.parse(q.linkData.get(link.id).data);
      const merged = { ...old };
      for (const [k, v] of Object.entries(rec)) if (v !== null && v !== undefined) merged[k] = v;
      q.updateLink.run(JSON.stringify(merged), now(), link.id);
      recompute(link.activity_id, priority);
      fillEffort(link.activity_id, merged.effort);
      return { activityId: link.activity_id, action: 'updated' };
    }
    let best = null;
    for (const c of q.candidates.all(userId, rec.end_utc + 300, rec.start_utc - 300)) {
      if (source === 'garmin' && JSON.parse(c.garmin).some((d) => sameGarminDevice(d, rec.device_id))) continue;
      if (!isSameSession(rec, c)) continue;
      // A removed activity is only chosen when no other fits, so a new recording does not vanish into it.
      const s = { ...overlapScore(rec, c), hidden: c.hidden };
      if (!best || s.hidden < best.hidden || (s.hidden === best.hidden && (s.ratio > best.ratio || (s.ratio === best.ratio && s.startDelta < best.startDelta)))) best = { id: c.id, ...s };
    }
    let activityId;
    let action;
    if (best) {
      activityId = best.id;
      action = 'merged';
    } else {
      activityId = q.insertActivity.get(userId, rec.start_utc, rec.end_utc, rec.local_date, rec.sport, now()).id;
      action = 'created';
    }
    q.insertLink.run(userId, activityId, source, externalId, data, now(), batch);
    recompute(activityId, priority);
    fillEffort(activityId, rec.effort);
    return { activityId, action };
  }

  // Takes one recording out of an activity. It becomes a removed activity of its own, so syncing does
  // not bring it back and it can be restored. The rest are matched among themselves again, because the
  // one taken out may be all that held them together.
  function removeRecording(userId, activityId, linkId, priority) {
    const a = q.own.get(activityId, userId);
    const ranked = a ? rankLinks(q.links.all(activityId), priority) : [];
    const gone = ranked.find((l) => l.id === linkId);
    if (!gone || ranked.length < 2) return null;
    const groups = [];
    for (const l of ranked.filter((x) => x !== gone)) {
      const home = groups.find((g) => !(l.source === 'garmin' && g.some((x) => x.source === 'garmin' && sameGarminDevice(x.d.device_id, l.d.device_id))) && g.some((x) => isSameSession(l.d, x.d)));
      if (home) home.push(l); else groups.push([l]);
    }
    const split = (links, hidden) => {
      const r = links[0].d;
      const id = q.insertActivity.get(userId, r.start_utc, r.end_utc, r.local_date, r.sport, now()).id;
      for (const l of links) q.moveLink.run(id, l.id);
      recompute(id, priority);
      q.setHidden.run(hidden, now(), id, userId);
    };
    split([gone], 1);
    for (const g of groups.slice(1)) split(g, a.hidden);
    recompute(activityId, priority);
    return { separated: groups.length - 1 };
  }

  // Puts several activities together as one: the earliest keeps its place and takes the others' recordings,
  // pictures, comments and route. A later sync leaves them together, since each recording stays linked to it.
  function merge(userId, ids, priority) {
    const rows = ids.map((id) => q.own.get(id, userId)).filter(Boolean);
    if (rows.length !== ids.length || rows.length < 2 || rows.length > 6) return null;
    rows.sort((a, b) => (a.hidden - b.hidden) || (a.start_utc - b.start_utc));
    const [main, ...rest] = rows;
    for (const r of rest) {
      db.prepare('UPDATE activity_sources SET activity_id = ? WHERE activity_id = ?').run(main.id, r.id);
      db.prepare('UPDATE photos SET activity_id = ? WHERE activity_id = ?').run(main.id, r.id);
      db.prepare('UPDATE comments SET activity_id = ? WHERE activity_id = ?').run(main.id, r.id);
      db.prepare('UPDATE OR IGNORE kudos SET activity_id = ? WHERE activity_id = ?').run(main.id, r.id);
      db.prepare('UPDATE OR IGNORE activity_tracks SET activity_id = ? WHERE activity_id = ?').run(main.id, r.id);
      db.prepare('DELETE FROM activities WHERE id = ?').run(r.id);
    }
    recompute(main.id, priority);
    return { id: main.id, merged: rest.length };
  }

  // One recording leaves an activity and becomes an activity of its own.
  function splitRecording(userId, activityId, linkId, priority) {
    const a = q.own.get(activityId, userId);
    const ranked = a ? rankLinks(q.links.all(activityId), priority) : [];
    const one = ranked.find((l) => l.id === linkId);
    if (!one || ranked.length < 2) return null;
    const id = q.insertActivity.get(userId, one.d.start_utc, one.d.end_utc, one.d.local_date, one.d.sport, now()).id;
    q.moveLink.run(id, one.id);
    recompute(id, priority);
    recompute(activityId, priority);
    return { id };
  }

  function addAppleRoute(userId, externalId, track) {
    const link = q.appleLink.get(userId, externalId);
    if (link) {
      q.setRoute.run(link.activity_id, userId, JSON.stringify(track.points), JSON.stringify(track.efforts), now());
      q.setSrcTrack.run(link.activity_id, userId, 'apple', JSON.stringify(track.points), JSON.stringify(track.efforts), now());
    }
    return !!link;
  }

  return {
    merge: (userId, ids, priority) => tx(db, () => merge(userId, ids, priority)),
    splitRecording: (userId, activityId, linkId, priority) => tx(db, () => splitRecording(userId, activityId, linkId, priority)),
    removeRecording: (userId, activityId, linkId, priority) => tx(db, () => removeRecording(userId, activityId, linkId, priority)),

    // One activity with what each source said about it, or null if it is not this user's.
    activity(userId, id) {
      const a = q.own.get(id, userId);
      if (!a) return null;
      const t = q.track.get(id);
      // What each source recorded. A route saved before routes were kept per source counts as its source's.
      const tracks = {};
      for (const r of q.srcTracks.all(id)) tracks[r.source] = { points: JSON.parse(r.points), efforts: JSON.parse(r.efforts) };
      if (t && !tracks[t.source]) tracks[t.source] = { points: JSON.parse(t.points), efforts: JSON.parse(t.efforts) };
      return { activity: a, tracks, track: t ? { points: JSON.parse(t.points), efforts: JSON.parse(t.efforts) } : null, edits: JSON.parse(a.edits || '{}'), sources: q.links.all(id).map((l) => ({ ...JSON.parse(l.data), id: l.id, source: l.source, received: l.updated_at })) };
    },

    // A hand-entered activity always starts as its own session; a later sync may attach to it.
    addManual(userId, rec, { notes = null, effort = null } = {}, priority) {
      return tx(db, () => {
        const id = q.insertActivity.get(userId, rec.start_utc, rec.end_utc, rec.local_date, rec.sport, now()).id;
        q.insertLink.run(userId, id, 'manual', `m_${randomUUID()}`, JSON.stringify(rec), now(), null);
        recompute(id, priority);
        q.setEdits.run(null, notes, effort, now(), id);
        return id;
      });
    },

    // changes: any of EDITABLE (null drops the override and returns to the synced value), notes, effort.
    edit(userId, id, changes, priority) {
      return tx(db, () => {
        const a = q.own.get(id, userId);
        if (!a) return false;
        const edits = changes.reset ? {} : JSON.parse(a.edits || '{}');
        for (const f of EDITABLE) {
          if (changes[f] === null) delete edits[f];
          else if (changes[f] !== undefined) edits[f] = changes[f];
        }
        q.setEdits.run(Object.keys(edits).length ? JSON.stringify(edits) : null,
          changes.notes === undefined ? a.notes : changes.notes, changes.effort === undefined ? a.effort : changes.effort, now(), id);
        if (changes.tags !== undefined) q.setTags.run(changes.tags, id);
        recompute(id, priority);
        return true;
      });
    },

    // Removed activities are only hidden, so the next sync does not bring them back and they can be restored.
    setHiddenMany(userId, ids, hidden) {
      return tx(db, () => ids.reduce((n, id) => n + q.setHidden.run(hidden ? 1 : 0, now(), id, userId).changes, 0));
    },
    setPrivate(userId, id, on) {
      return q.setPrivate.run(on ? 1 : 0, now(), id, userId).changes > 0;
    },
    setHidden(userId, id, hidden) {
      return q.setHidden.run(hidden ? 1 : 0, now(), id, userId).changes > 0;
    },

    // An imported file: matched against synced sessions like any other source, then given its track.
    addFile(userId, { external_id, rec, track }, priority, batch = null) {
      return tx(db, () => {
        if (batch) q.addBatch.run(batch, userId, 'files', now());
        const r = upsertActivity(userId, 'file', external_id, rec, priority, batch);
        q.setTrack.run(r.activityId, userId, JSON.stringify(track.points), JSON.stringify(track.efforts), now());
        q.setSrcTrack.run(r.activityId, userId, 'file', JSON.stringify(track.points), JSON.stringify(track.efforts), now());
        return r;
      });
    },

    addAppleRoute,

    // Puts a Voyageur export (from Export my data) back into this account. Recordings are matched like any
    // other source, so importing twice or into an account that already has the data adds nothing twice.
    // A person's own corrections on a workout are only restored where it has none yet.
    restoreExport(userId, body, priority) {
      // Workouts typed in by hand and ones read from a file come back too, not only synced ones.
      const RESTORABLE = [...SOURCES, 'manual', 'file'];
      const list = (k, max) => { const v = body?.[k]; if (v === undefined) return []; if (!Array.isArray(v) || v.length > max) throw new Error(`${k} is not a valid list`); return v; };
      const sources = list('activity_sources', 100000);
      const acts = list('activities', 100000);
      const tracks = list('activity_tracks', 100000);
      const daily = list('daily_values', 1000000);
      const counts = { workouts: 0, recordings: 0, tracks: 0, daily: 0 };
      return tx(db, () => {
        const map = new Map();
        for (const r of sources) {
          if (!r || !RESTORABLE.includes(r.source) || typeof r.external_id !== 'string' || !r.data || typeof r.data !== 'object') continue;
          if (!Number.isFinite(r.data.start_utc) || !Number.isFinite(r.data.end_utc) || r.data.end_utc <= r.data.start_utc) continue;
          const res = upsertActivity(userId, r.source, r.external_id, r.data, priority);
          counts.recordings += 1;
          if (!map.has(r.activity_id)) { map.set(r.activity_id, res.activityId); if (res.action === 'created') counts.workouts += 1; }
        }
        for (const a of acts) {
          const id = map.get(a.id);
          const cur = id && q.own.get(id, userId);
          if (!cur) continue;
          if (!cur.edits && !cur.notes && !cur.effort && !cur.tags) {
            q.setEdits.run(typeof a.edits === 'string' ? a.edits.slice(0, 4000) : null, typeof a.notes === 'string' ? a.notes.slice(0, 4000) : null, Number.isInteger(a.effort) ? a.effort : null, now(), id);
            if (typeof a.tags === 'string') q.setTags.run(a.tags.slice(0, 200), id);
            recompute(id, priority);
          }
          if (a.hidden === 1 && !cur.hidden) q.setHidden.run(1, now(), id, userId);
          if (a.private === 1 && !cur.private) q.setPrivate.run(1, now(), id, userId);
        }
        for (const t of tracks) {
          const id = map.get(t.activity_id);
          if (!id || !Array.isArray(t.points) || t.points.length < 2 || t.points.length > 20000) continue;
          counts.tracks += q.addTrackIfNone.run(id, userId, JSON.stringify(t.points), JSON.stringify(t.efforts && typeof t.efforts === 'object' ? t.efforts : {}), now()).changes;
        }
        for (const d of daily) {
          const lim = METRICS[d?.metric];
          if (!lim || !SOURCES.includes(d.source) || !/^\d{4}-\d{2}-\d{2}$/.test(String(d.date)) || !Number.isFinite(d.value) || d.value < lim.min || d.value > lim.max) continue;
          q.upsertDaily.run(userId, d.date, d.metric, d.source, d.value, now(), null);
          counts.daily += 1;
        }
        return counts;
      });
    },

    // Imports from the last 30 days that can still be undone.
    importBatches: (userId) => q.batches.all(userId, now() - 30 * 86400).filter((b) => b.n > 0 || b.days > 0),

    // Takes back what one import added. A workout another source also recorded stays, without this recording.
    // Each daily reading it wrote goes back to what was there before, or goes, unless something newer has
    // written it since. Returns how many recordings and daily readings it took back.
    undoBatch(userId, batchId, priority) {
      return tx(db, () => {
        const links = q.batchLinks.all(userId, batchId);
        let removed = 0;
        for (const l of links) {
          const others = q.linkCount.get(l.activity_id).n - 1;
          q.dropSrcTrack.run(l.activity_id, l.source);
          q.dropMainTrack.run(l.activity_id, l.source);
          q.deleteLink.run(l.id);
          if (others <= 0) q.deleteActivity.run(l.activity_id, userId); else recompute(l.activity_id, priority);
          removed += 1;
        }
        const daily = undoDaily(userId, batchId);
        q.dropBatch.run(userId, batchId);
        return { removed, daily };
      });
    },

    // The route one source recorded, kept apart from the others. False when the activity is not this person's.
    addSourceTrack(userId, activityId, source, track) {
      if (!q.own.get(activityId, userId)) return false;
      q.setSrcTrack.run(activityId, userId, source, JSON.stringify(track.points), JSON.stringify(track.efforts), now());
      return true;
    },

    // Hides activities that only `source` recorded, starting at `fromUtc` or later, whose ids are not in
    // `listed`: deleted at the source. They are hidden, not deleted, so they can be restored. When that would be
    // more than a quarter of them (and more than three), the list is more likely incomplete, and nothing changes.
    hideGone(userId, source, listed, fromUtc) {
      if (!listed?.size) return { hidden: 0, held: 0 };
      const still = new Map();
      for (const r of q.onlyFrom.all(userId, source, fromUtc)) still.set(r.id, still.get(r.id) || listed.has(r.external_id));
      const gone = [...still].filter(([, kept]) => !kept).map(([id]) => id);
      if (gone.length > Math.max(3, still.size / 4)) return { hidden: 0, held: gone.length };
      return { hidden: tx(db, () => gone.reduce((n, id) => n + q.setHidden.run(1, now(), id, userId).changes, 0)), held: 0 };
    },

    ingest(userId, source, priority, { activities = [], daily = [], tracks = [] }, batch = null) {
      const counts = { created: 0, merged: 0, updated: 0, daily: 0 };
      tx(db, () => {
        if (batch) q.addBatch.run(batch, userId, 'apple', now());
        for (const a of activities) counts[upsertActivity(userId, source, a.external_id, a.rec, priority, batch).action] += 1;
        for (const x of tracks) if (source === 'apple') addAppleRoute(userId, x.external_id, x.track);
        const t = now();
        for (const d of daily) {
          if (batch) {
            const was = q.dailyOne.get(userId, d.date, d.metric, source);
            if (was?.batch !== batch) q.dailyBefore.run(userId, batch, d.date, d.metric, source, was?.value ?? null, was?.batch ?? null);
          }
          q.upsertDaily.run(userId, d.date, d.metric, source, d.value, t, batch);
          counts.daily += 1;
        }
      });
      return counts;
    },

    // Picks one value per day and metric, preferring sources in priority order.
    daily(userId, from, to, priority) {
      const out = {};
      for (const r of q.dailyRange.all(userId, from, to)) {
        const day = (out[r.date] ||= {});
        const cur = day[r.metric];
        if (!cur || priority.indexOf(r.source) < priority.indexOf(cur.source)) day[r.metric] = { value: r.value, source: r.source };
      }
      return out;
    },

    // Works out the kind (and any sport that used to be "other") of activities saved before kinds existed.
    // Works out again every ski day recorded by more than one source, so one stored before Garmin's lift
    // rides were left out of the distance is put right.
    refreshSkiDistances(priorityFor) {
      const rows = db.prepare(`SELECT a.id, a.user_id FROM activities a WHERE a.sport = 'ski'
        AND (SELECT COUNT(DISTINCT s.source) FROM activity_sources s WHERE s.activity_id = a.id) > 1`).all();
      if (!rows.length) return 0;
      tx(db, () => { for (const r of rows) recompute(r.id, priorityFor(r.user_id)); });
      return rows.length;
    },

    fillKinds(priorityFor) {
      const rows = db.prepare('SELECT id, user_id FROM activities WHERE kind IS NULL').all();
      if (!rows.length) return 0;
      tx(db, () => { for (const r of rows) recompute(r.id, priorityFor(r.user_id)); });
      return rows.length;
    },

    // Clears out recordings that were never workouts (Health's exercise-time minutes), and the activities they
    // made on their own. What is left is worked out again, so a stray distance goes with them.
    dropNonWorkouts(priorityFor, isJunk) {
      const rows = db.prepare("SELECT id, user_id, activity_id, data FROM activity_sources WHERE source = 'apple'").all()
        .filter((r) => { try { return isJunk(String(JSON.parse(r.data).sport_raw || '').trim()); } catch { return false; } });
      if (!rows.length) return 0;
      tx(db, () => {
        const del = db.prepare('DELETE FROM activity_sources WHERE id = ?');
        for (const r of rows) del.run(r.id);
        const users = new Set(rows.map((r) => r.user_id));
        for (const u of users) {
          db.prepare("UPDATE activities SET hidden = 1 WHERE user_id = ? AND id NOT IN (SELECT activity_id FROM activity_sources WHERE user_id = ?) AND (edits IS NOT NULL OR notes IS NOT NULL OR effort IS NOT NULL)").run(u, u);
          db.prepare('DELETE FROM activities WHERE user_id = ? AND hidden = 0 AND id NOT IN (SELECT activity_id FROM activity_sources WHERE user_id = ?)').run(u, u);
        }
        for (const id of new Set(rows.map((r) => r.activity_id))) if (q.links.all(id).length) recompute(id, priorityFor(rows.find((r) => r.activity_id === id).user_id));
      });
      return rows.length;
    },

    recomputeAll(userId, priority) {
      tx(db, () => {
        for (const { id } of q.userActivityIds.all(userId)) recompute(id, priority);
      });
    },

    deleteSource(userId, source, priority) {
      tx(db, () => {
        const ids = q.activityIdsForSource.all(userId, source).map((r) => r.activity_id);
        q.deleteLinksForSource.run(userId, source);
        q.deleteOrphans.run(userId, userId);
        for (const id of ids) recompute(id, priority);
        q.deleteDailyForSource.run(userId, source);
        q.dropTracks.run(userId, source);
        if (source === 'garmin') {
          db.prepare('DELETE FROM route_tries WHERE user_id = ?').run(userId);
          db.prepare('DELETE FROM set_tries WHERE user_id = ?').run(userId);
          db.prepare('DELETE FROM strength WHERE user_id = ? AND external_id IS NOT NULL').run(userId);
        }
      });
    },
  };
}
