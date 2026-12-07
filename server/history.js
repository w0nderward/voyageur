// Every day of one daily value (steps, sleep, ...), with what each source reported and which one the app used.
export const HISTORY_METRICS = ['steps', 'sleep_s', 'resting_hr', 'hrv_sdnn', 'hrv_rmssd', 'weight_kg', 'vo2max', 'stress'];

export function metricHistory(rows, priority) {
  const days = new Map();
  for (const r of rows) {
    const d = days.get(r.date) || { date: r.date, sources: {}, updated: {} };
    d.sources[r.source] = r.value;
    d.updated[r.source] = r.updated_at;
    days.set(r.date, d);
  }
  return [...days.values()].map((d) => {
    const names = Object.keys(d.sources);
    const used = [...names].sort((a, b) => priority.indexOf(a) - priority.indexOf(b))[0];
    const values = Object.values(d.sources);
    const hi = Math.max(...values);
    const lo = Math.min(...values);
    // Two sources far apart usually means one of them counted something twice, or is missing a device.
    const differs = values.length > 1 && hi > 0 && (hi - lo) / hi > 0.2;
    return { date: d.date, used, value: d.sources[used], sources: d.sources, differs };
  }).sort((a, b) => (a.date < b.date ? 1 : -1));
}
