// What each source has sent and what looks off, so a gap or a stray record is noticed early.
const NAMES = { garmin: 'Garmin', apple: 'Apple Health', manual: 'By hand', file: 'Files' };
const METRIC_NAMES = { steps: 'Steps', sleep_s: 'Sleep', resting_hr: 'Resting heart rate', weight_kg: 'Weight', hrv_rmssd: 'HRV (Garmin)', hrv_sdnn: 'HRV (Apple)' };
const DAY = 86400;

export function dataHealth(db, userId, nowSec = Math.floor(Date.now() / 1000)) {
  const since = nowSec - 14 * DAY;
  const sources = new Map();
  const row = (source) => {
    if (!sources.has(source)) sources.set(source, { source, name: NAMES[source] || source, activities: 0, recent_activities: 0, last_received: null, days_with_data: 0, newest_day: null });
    return sources.get(source);
  };
  for (const r of db.prepare(`SELECT s.source, COUNT(*) n, MAX(s.updated_at) last,
      SUM(CASE WHEN a.start_utc >= ? THEN 1 ELSE 0 END) recent
    FROM activity_sources s JOIN activities a ON a.id = s.activity_id WHERE s.user_id = ? AND a.hidden = 0 GROUP BY s.source`).all(since, userId)) {
    Object.assign(row(r.source), { activities: r.n, recent_activities: r.recent || 0, last_received: r.last });
  }
  const sinceDay = new Date(since * 1000).toISOString().slice(0, 10);
  for (const r of db.prepare('SELECT source, COUNT(DISTINCT date) days, MAX(date) newest, MAX(updated_at) last FROM daily_values WHERE user_id = ? GROUP BY source').all(userId)) {
    const s = row(r.source);
    s.newest_day = r.newest;
    s.last_received = Math.max(s.last_received || 0, r.last || 0) || null;
  }
  for (const r of db.prepare('SELECT source, COUNT(DISTINCT date) days FROM daily_values WHERE user_id = ? AND date >= ? GROUP BY source').all(userId, sinceDay)) row(r.source).days_with_data = r.days;

  const issues = [];
  const ago = (t) => Math.floor((nowSec - t) / DAY);
  for (const s of sources.values()) {
    if (!['garmin', 'apple'].includes(s.source) || !s.last_received) continue;
    const d = ago(s.last_received);
    if (d >= 3) issues.push({ level: 'warn', text: `${s.name} has not sent anything for ${d} days.` });
  }
  // A metric that used to arrive and stopped.
  for (const r of db.prepare('SELECT metric, MAX(date) newest FROM daily_values WHERE user_id = ? GROUP BY metric').all(userId)) {
    if (!METRIC_NAMES[r.metric]) continue;
    const d = Math.floor((Date.parse(new Date(nowSec * 1000).toISOString().slice(0, 10)) - Date.parse(r.newest)) / (DAY * 1000));
    if (d >= 4) issues.push({ level: 'warn', text: `${METRIC_NAMES[r.metric]} last came in ${d} days ago (${r.newest}).` });
  }
  const other = db.prepare("SELECT COUNT(*) n FROM activities WHERE user_id = ? AND hidden = 0 AND sport = 'other'").get(userId).n;
  if (other) issues.push({ level: 'info', text: `${other} workout${other === 1 ? ' is' : 's are'} filed under Other. Open one and check "Type it sent" to see what the device called it.` });
  const tiny = db.prepare('SELECT COUNT(*) n FROM activities WHERE user_id = ? AND hidden = 0 AND duration_s IS NOT NULL AND duration_s <= 120').get(userId).n;
  if (tiny) issues.push({ level: 'info', text: `${tiny} workout${tiny === 1 ? ' lasts' : 's last'} two minutes or less. Test recordings can be removed from their page.` });
  const merged = db.prepare("SELECT COUNT(*) n FROM activities WHERE user_id = ? AND hidden = 0 AND sources LIKE '%,%'").get(userId).n;
  if (merged) issues.push({ level: 'info', text: `${merged} workout${merged === 1 ? ' was' : 's were'} recorded by more than one source and kept once.` });
  return { sources: [...sources.values()].sort((a, b) => a.name.localeCompare(b.name)), issues, checked_at: nowSec };
}
