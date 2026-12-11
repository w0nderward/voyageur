// Food eaten each day, an estimate of what was burned, and how eating lined up with the longest runs.
import { dayNum, iso } from './streaks.js';
import { ageOn } from './scores.js';

const FOOD = ['intake_kcal', 'protein_g', 'carbs_g', 'fat_g', 'fiber_g'];
const LONG_RUN_S = 5400; // 90 minutes

// Resting burn from the Mifflin-St Jeor formula. With no sex given it uses the midpoint of the two.
export function restingKcal({ weightKg, heightCm, age, sex }) {
  if (!weightKg || !heightCm || !age) return null;
  const base = 10 * weightKg + 6.25 * heightCm - 5 * age;
  return Math.round(base + (sex === 'male' ? 5 : sex === 'female' ? -161 : -78));
}

export function nutritionDays({ daily, activities, profile, today, days }) {
  const t = dayNum(today);
  let weightKg = null;
  for (let n = t; n > t - 90 && weightKg === null; n--) weightKg = daily[iso(n)]?.weight_kg?.value ?? null;
  const age = ageOn(today, profile);
  const rest = restingKcal({ weightKg, heightCm: profile.heightCm, age, sex: profile.sex });
  const active = new Map();
  for (const a of activities) if (a.kcal > 0) active.set(a.local_date, (active.get(a.local_date) || 0) + a.kcal);
  const out = [];
  for (let n = t - days + 1; n <= t; n++) {
    const date = iso(n);
    const row = { date };
    for (const k of FOOD) row[k] = daily[date]?.[k]?.value ?? null;
    // All-day active energy already includes workouts, so take the larger of the two, as the Active calories ring does.
    row.active_kcal = Math.round(Math.max(daily[date]?.active_kcal?.value || 0, active.get(date) || 0));
    row.out_kcal = rest === null ? null : rest + row.active_kcal;
    out.push(row);
  }
  return { weightKg, restingKcal: rest, days: out };
}

// Runs of 90 minutes or more with what was eaten the day before, that day and the day after.
export function fueling({ daily, activities, today, weightKg, limit = 6 }) {
  const t = dayNum(today);
  const runs = activities.filter((a) => a.sport === 'run' && a.duration_s >= LONG_RUN_S && dayNum(a.local_date) <= t)
    .sort((a, b) => (a.local_date < b.local_date ? 1 : -1)).slice(0, limit);
  const food = (date, k) => daily[date]?.[k]?.value ?? null;
  const perKg = (v) => (v === null || !weightKg ? null : Math.round((v / weightKg) * 10) / 10);
  return runs.map((a) => {
    const n = dayNum(a.local_date);
    const before = iso(n - 1);
    const after = iso(n + 1);
    return {
      id: a.id, date: a.local_date, name: a.name, distance_m: a.distance_m, duration_s: a.duration_s, kcal: a.kcal ?? null,
      before: { carbs_g: food(before, 'carbs_g'), carbs_per_kg: perKg(food(before, 'carbs_g')) },
      day: { kcal: food(a.local_date, 'intake_kcal'), carbs_g: food(a.local_date, 'carbs_g') },
      after: after >= today ? null : { protein_g: food(after, 'protein_g'), protein_per_kg: perKg(food(after, 'protein_g')) },
    };
  });
}
