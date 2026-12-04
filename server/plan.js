// A simple week-by-week running plan for an upcoming race, built from recent running.
// A guide only: it raises volume gently, eases every fourth week and tapers before the race.
import { dayNum, iso } from './streaks.js';

const monday = (n) => n - ((n + 3) % 7);
const SHAPES = [
  { upTo: 7500, base: 12, peak: 25, long: 8, step: 1, taper: [0.65] },
  { upTo: 15000, base: 18, peak: 35, long: 13, step: 1.5, taper: [0.65] },
  { upTo: 30000, base: 25, peak: 48, long: 19, step: 1.5, taper: [0.65] },
  { upTo: Infinity, base: 32, peak: 65, long: 32, step: 2.5, taper: [0.75, 0.55] },
];

export function trainingPlan(race, activities, today) {
  const t = dayNum(today);
  const raceDay = dayNum(race.date);
  if (raceDay <= t || race.distance_m > 100_000) return null;
  const runs = activities.filter((a) => a.sport === 'run' && a.distance_m);
  const km = (from, to) => runs.filter((a) => { const n = dayNum(a.local_date); return n >= from && n <= to; }).reduce((s, a) => s + a.distance_m / 1000, 0);
  const current = km(t - 27, t) / 4;
  const longest = Math.max(0, ...runs.filter((a) => dayNum(a.local_date) > t - 28).map((a) => a.distance_m / 1000));
  const shape = SHAPES.find((s) => race.distance_m <= s.upTo);
  const raceWeek = monday(raceDay);
  const total = (raceWeek - monday(t)) / 7 + 1;
  const first = raceWeek - 7 * (Math.min(total, 24) - 1);
  const count = (raceWeek - first) / 7 + 1;
  const building = Math.max(0, count - 1 - shape.taper.length);
  let volume = Math.max(current, shape.base * 0.6);
  let long = Math.max(longest, Math.min(shape.long, volume * 0.35, shape.long * 0.5));
  const peak = Math.max(shape.peak, volume);
  let topVolume = volume;
  let topLong = long;
  const weeks = [];
  for (let i = 0; i < count; i++) {
    const start = first + 7 * i;
    let phase = 'build';
    let v;
    let l;
    if (i === count - 1) { phase = 'race'; v = topVolume * 0.3 + race.distance_m / 1000; l = race.distance_m / 1000; } else if (i >= building) {
      phase = 'taper';
      const share = shape.taper[shape.taper.length - (count - 1 - i)] ?? shape.taper[0];
      v = topVolume * share;
      l = topLong * share;
    } else if (i % 4 === 3) { phase = 'easier'; v = volume * 0.8; l = long * 0.75; } else {
      if (i > 0) { volume = Math.min(peak, volume * 1.08); long = Math.min(shape.long, long + shape.step); }
      v = volume;
      l = long;
      topVolume = Math.max(topVolume, v);
      topLong = Math.max(topLong, l);
    }
    weeks.push({ start: iso(start), phase, volume_m: Math.round(v * 2) * 500, long_m: Math.round(l * 2) * 500, done_m: start <= t ? Math.round(km(start, start + 6) * 1000) : null });
  }
  return { weeks, startsLater: first > monday(t), short: topLong < shape.long * 0.85 };
}
