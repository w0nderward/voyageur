// Workouts that look like one session recorded twice but were not matched on their own, for the person to decide.
const dayKey = (a) => a.local_date;

export function findDuplicates(rows, dismissed = new Set(), limit = Infinity) {
  const byDay = new Map();
  for (const a of rows) {
    if (!byDay.has(dayKey(a))) byDay.set(dayKey(a), []);
    byDay.get(dayKey(a)).push(a);
  }
  const out = [];
  for (const day of byDay.values()) {
    for (let i = 0; i < day.length; i++) {
      for (let j = i + 1; j < day.length; j++) {
        const [a, b] = day[i].start_utc <= day[j].start_utc ? [day[i], day[j]] : [day[j], day[i]];
        if (a.sport !== b.sport || dismissed.has(`${a.id}:${b.id}`) || dismissed.has(`${b.id}:${a.id}`)) continue;
        const overlap = Math.max(0, Math.min(a.end_utc, b.end_utc) - Math.max(a.start_utc, b.start_utc));
        const shorter = Math.max(1, Math.min(a.end_utc - a.start_utc, b.end_utc - b.start_utc));
        // Two recordings of one session start within minutes of each other and run over the same stretch of time.
        const close = b.start_utc - a.start_utc <= 20 * 60 && overlap / shorter >= 0.3;
        if (!close) continue;
        if (a.distance_m > 0 && b.distance_m > 0 && Math.abs(a.distance_m - b.distance_m) / Math.max(a.distance_m, b.distance_m) > 0.2) continue;
        out.push([a, b]);
      }
    }
  }
  return out.sort((x, y) => y[0].start_utc - x[0].start_utc).slice(0, limit);
}
