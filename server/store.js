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
import { now, tx } from './db.js';
import { sportsCompatible } from './sports.js';

export const SOURCES = ['garmin', 'apple'];
export const METRICS = {
  steps: { min: 0, max: 200000 },
  resting_hr: { min: 20, max: 150 },
  hrv_rmssd: { min: 1, max: 300 }, // Garmin overnight HRV (RMSSD)
  hrv_sdnn: { min: 1, max: 300 }, // Apple HRV (SDNN) - a different measure, kept separate
  sleep_s: { min: 0, max: 86400 },
  weight_kg: { min: 20, max: 400 },
  vo2max: { min: 10, max: 100 },
  stress: { min: 0, max: 100 },
};
const FIELDS = ['name', 'duration_s', 'distance_m', 'elevation_m', 'avg_hr', 'kcal'];
const MATCH_WINDOW = 120; // seconds between start times that always counts as the same session
const MIN_OVERLAP = 0.6; // share of the shorter activity that must overlap

export function overlapScore(a, b) {
  const overlap = Math.max(0, Math.min(a.end_utc, b.end_utc) - Math.max(a.start_utc, b.start_utc));
  const shorter = Math.max(1, Math.min(a.end_utc - a.start_utc, b.end_utc - b.start_utc));
  return { ratio: overlap / shorter, startDelta: Math.abs(a.start_utc - b.start_utc) };
}

export function isSameSession(a, b) {
  if (!sportsCompatible(a.sport, b.sport)) return false;
  const { ratio, startDelta } = overlapScore(a, b);
  return ratio >= MIN_OVERLAP || startDelta <= MATCH_WINDOW;
}

export function priorityOf(settings) {
  const p = Array.isArray(settings?.priority) ? settings.priority.filter((s) => SOURCES.includes(s)) : [];
  for (const s of SOURCES) if (!p.includes(s)) p.push(s);
  return p;
}

export function createStore(db) {
  const q = {
    findLink: db.prepare('SELECT id, activity_id FROM activity_sources WHERE user_id = ? AND source = ? AND external_id = ?'),
    linkData: db.prepare('SELECT data FROM activity_sources WHERE id = ?'),
    updateLink: db.prepare('UPDATE activity_sources SET data = ?, updated_at = ? WHERE id = ?'),
    insertLink: db.prepare('INSERT INTO activity_sources (user_id, activity_id, source, external_id, data, updated_at) VALUES (?,?,?,?,?,?)'),
    candidates: db.prepare(`SELECT a.id, a.start_utc, a.end_utc, a.sport,
        (SELECT group_concat(source) FROM activity_sources s WHERE s.activity_id = a.id) AS srcs
      FROM activities a WHERE a.user_id = ? AND a.start_utc < ? AND a.end_utc > ?`),
    insertActivity: db.prepare(`INSERT INTO activities (user_id, start_utc, end_utc, local_date, sport, updated_at) VALUES (?,?,?,?,?,?) RETURNING id`),
    links: db.prepare('SELECT source, data FROM activity_sources WHERE activity_id = ?'),
    updateActivity: db.prepare(`UPDATE activities SET start_utc=?, end_utc=?, local_date=?, local_time=?, sport=?, sport_raw=?, name=?, duration_s=?, distance_m=?,
      elevation_m=?, avg_hr=?, kcal=?, sources=?, updated_at=? WHERE id = ?`),
    upsertDaily: db.prepare(`INSERT INTO daily_values (user_id, date, metric, source, value, updated_at) VALUES (?,?,?,?,?,?)
      ON CONFLICT(user_id, date, metric, source) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`),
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
      .map((l) => ({ source: l.source, d: JSON.parse(l.data) }))
      .sort((a, b) => (priority.indexOf(a.source) - priority.indexOf(b.source))
        || (completeness(b.d) - completeness(a.d))
        || ((b.d.end_utc - b.d.start_utc) - (a.d.end_utc - a.d.start_utc)));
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
    const sources = [...new Set(ranked.map((r) => r.source))].join(',');
    q.updateActivity.run(top.start_utc, top.end_utc, top.local_date, top.local_time ?? null, sport, top.sport_raw ?? null,
      pick('name'), pick('duration_s'), pick('distance_m'), pick('elevation_m'), pick('avg_hr'), pick('kcal'),
      sources, now(), activityId);
  }

  // rec: { start_utc, end_utc, local_date, sport, sport_raw, name, duration_s, distance_m, elevation_m, avg_hr, kcal }
  function upsertActivity(userId, source, externalId, rec, priority) {
    const data = JSON.stringify(rec);
    const link = q.findLink.get(userId, source, externalId);
    if (link) {
      // A sparser copy of the same record (e.g. from a Shortcut) must not erase fields we already have.
      const old = JSON.parse(q.linkData.get(link.id).data);
      const merged = { ...old };
      for (const [k, v] of Object.entries(rec)) if (v !== null && v !== undefined) merged[k] = v;
      q.updateLink.run(JSON.stringify(merged), now(), link.id);
      recompute(link.activity_id, priority);
      return { activityId: link.activity_id, action: 'updated' };
    }
    let best = null;
    for (const c of q.candidates.all(userId, rec.end_utc + 300, rec.start_utc - 300)) {
      const srcs = (c.srcs || '').split(',');
      // Garmin Connect never holds two copies of one workout, so two Garmin records are always distinct.
      if (source === 'garmin' && srcs.includes('garmin')) continue;
      if (!isSameSession(rec, c)) continue;
      const s = overlapScore(rec, c);
      if (!best || s.ratio > best.ratio || (s.ratio === best.ratio && s.startDelta < best.startDelta)) best = { id: c.id, ...s };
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
    q.insertLink.run(userId, activityId, source, externalId, data, now());
    recompute(activityId, priority);
    return { activityId, action };
  }

  return {
    ingest(userId, source, priority, { activities = [], daily = [] }) {
      const counts = { created: 0, merged: 0, updated: 0, daily: 0 };
      tx(db, () => {
        for (const a of activities) counts[upsertActivity(userId, source, a.external_id, a.rec, priority).action] += 1;
        const t = now();
        for (const d of daily) {
          q.upsertDaily.run(userId, d.date, d.metric, source, d.value, t);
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
      });
    },
  };
}
