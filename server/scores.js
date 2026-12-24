// Daily scores worked out from what is already stored: strain, sleep, stress, an energy figure that
// combines them, and a rough biological age. All are rules of thumb, not medical measurements.
import { dayNum, iso, SLEEP_GOAL_H, sleepGoalOf } from './streaks.js';
import { readiness, sessionLoad } from './insights.js';
import { sleepNudge, strainNudge } from './journal-scores.js';
import { readyClock, strainTarget } from './recovery-time.js';
import { ringsFor, ringConfig, RING_OPTIONS } from './rings.js';

const clip = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const mean = (a) => a.reduce((s, v) => s + v, 0) / a.length;
const r1 = (v) => Math.round(v * 10) / 10;

// The curve's bend is set by your own usual training day, so a typical day for you scores about 5. A usual day
// is the middle of your busy days in the 6 weeks before the date (the date itself is left out, so past scores
// do not move as you train). With fewer than 3 such days, or none, the fixed 90 is used: that is a usual day of an hour.
export const STRAIN_WINDOW = 42;
export const STRAIN_MIN_DAYS = 3;
export const STRAIN_FIXED = 90;
export function usualLoad(activities, date, maxHr) {
  const t = dayNum(date);
  const byDay = new Map();
  for (const a of activities) {
    const n = dayNum(a.local_date);
    if (n >= t - STRAIN_WINDOW && n < t) byDay.set(n, (byDay.get(n) || 0) + sessionLoad(a, maxHr));
  }
  const v = [...byDay.values()].filter((x) => x > 0).sort((a, b) => a - b);
  if (v.length < STRAIN_MIN_DAYS) return null;
  const mid = v.length >> 1;
  return v.length % 2 ? v[mid] : (v[mid - 1] + v[mid]) / 2;
}
export const strainScale = (usual) => (usual == null ? STRAIN_FIXED : clip(usual * 1.5, 45, 180));

// Effort for one day on a 0 to 10 scale. A usual training day is around 5; for a new account, an hour of steady running is.
export function strainOn(activities, date, maxHr, habits = null) {
  const load = activities.filter((a) => a.local_date === date).reduce((s, a) => s + sessionLoad(a, maxHr), 0);
  const jn = strainNudge(habits); // a stressful day or travel adds a little
  const usual = load > 0 ? usualLoad(activities, date, maxHr) : null;
  const value = r1(Math.min(10, 10 * (1 - Math.exp(-load / strainScale(usual))) + (jn?.points || 0)));
  return { value, load: Math.round(load), level: value < 3.5 ? 'light' : value < 6.5 ? 'moderate' : value < 8.5 ? 'high' : 'all out', journal: jn, personal: usual != null, usual: usual == null ? null : Math.round(usual) };
}

export function strainDays(activities, today, maxHr, days = 7, journal = null) {
  const t = dayNum(today);
  return Array.from({ length: days }, (_, i) => { const date = iso(t - days + 1 + i); return { date, value: strainOn(activities, date, maxHr, journal?.[date] || null).value }; });
}

// Sleep against the goal, less a little when bedtimes and sleep lengths vary a lot from night to night.
export function sleepScore(daily, today, goalH = SLEEP_GOAL_H, habitsBefore = null) {
  const s = daily[today]?.sleep_s?.value;
  if (s == null) return null;
  const t = dayNum(today);
  let score = clip((s / (goalH * 3600)) * 100, 0, 100);
  if (s > (goalH + 2) * 3600) score -= 10;
  const week = Array.from({ length: 7 }, (_, i) => daily[iso(t - i)]?.sleep_s?.value).filter((v) => v != null).map((v) => v / 3600);
  let steady = null;
  if (week.length >= 4) {
    const m = mean(week);
    steady = Math.sqrt(mean(week.map((v) => (v - m) ** 2)));
    score -= Math.min(10, steady * 5);
  }
  const jn = sleepNudge(habitsBefore); // habits from the evening before change how well the night went
  score = Math.round(clip(score + (jn?.points || 0), 0, 100));
  return { score, seconds: s, goalH, steadyH: steady == null ? null : r1(steady), journal: jn, level: score >= 85 ? 'good' : score >= 65 ? 'fair' : 'low' };
}

const STRESS_LEVELS = [[26, 'Calm'], [51, 'Low'], [76, 'Medium'], [101, 'High']];

// The watch's all-day stress when there is one. Otherwise an estimate from resting heart rate and HRV against your usual.
export function stressScore(daily, today) {
  const g = daily[today]?.stress?.value;
  const label = (v) => STRESS_LEVELS.find(([top]) => v < top)[1];
  if (g != null) return { value: Math.round(g), label: label(g), derived: false };
  const t = dayNum(today);
  const usual = (m) => { const v = Array.from({ length: 30 }, (_, i) => daily[iso(t - 1 - i)]?.[m]?.value).filter((x) => x != null); return v.length >= 7 ? mean(v) : null; };
  const rhr = daily[today]?.resting_hr?.value;
  const hrv = daily[today]?.hrv_rmssd?.value ?? daily[today]?.hrv_sdnn?.value;
  const hrvKey = daily[today]?.hrv_rmssd ? 'hrv_rmssd' : 'hrv_sdnn';
  const ur = usual('resting_hr');
  const uh = usual(hrvKey);
  let v = 35;
  let used = 0;
  if (rhr != null && ur != null) { v += (rhr - ur) * 5; used++; }
  if (hrv != null && uh != null) { v -= ((hrv - uh) / uh) * 80; used++; }
  if (!used) return null;
  v = Math.round(clip(v, 0, 100));
  return { value: v, label: label(v), derived: true };
}

// One figure for how much is left in the tank. It starts the day at your charge (recovery and sleep, weighted 60/40)
// and the day spends it: 5 points for each point of strain and a fifth of the stress score. So it is high after a good
// night, falls as you train, and a hard, stressful day can empty it. Missing parts are left out; it needs recovery or sleep.
export const ENERGY_STRAIN_COST = 5;
export const ENERGY_STRESS_COST = 0.2;
export function energyBank({ recovery, sleep, stress, strain }) {
  if (recovery == null && sleep == null) return null;
  const parts = [];
  if (recovery != null) parts.push([0.6, recovery]);
  if (sleep != null) parts.push([0.4, sleep]);
  const w = parts.reduce((t, [x]) => t + x, 0);
  const charge = parts.reduce((t, [x, v]) => t + x * v, 0) / w;
  const spent = (strain ?? 0) * ENERGY_STRAIN_COST + (stress ?? 0) * ENERGY_STRESS_COST;
  const value = Math.round(clip(charge - spent, 0, 100));
  return { value, level: value >= 70 ? 'high' : value >= 40 ? 'medium' : 'low', charge: Math.round(charge), spent: Math.round(spent) };
}

const latest = (daily, metric, today, within) => {
  const t = dayNum(today);
  for (let i = 0; i <= within; i++) { const v = daily[iso(t - i)]?.[metric]?.value; if (v != null) return v; }
  return null;
};

// A rough "body age" from habits and fitness markers. It moves by a few years at most either way.
// Whole years old on `today`: exact from a birthday (YYYY-MM-DD), or the year difference from just a birth year.
export function ageOn(today, { birthday, birthYear } = {}) {
  const year = Number(today.slice(0, 4));
  if (typeof birthday === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(birthday)) {
    const age = year - Number(birthday.slice(0, 4)) - (today.slice(5) < birthday.slice(5) ? 1 : 0);
    return age >= 13 && age <= 120 ? age : null;
  }
  return Number.isInteger(birthYear) && birthYear >= 1900 && birthYear <= year - 13 ? year - birthYear : null;
}

export function biologicalAge({ birthYear, birthday, sex, heightCm, daily, activities, today }) {
  const age = ageOn(today, { birthday, birthYear });
  if (age == null) return null;
  const t = dayNum(today);
  const days = (m, n = 30) => Array.from({ length: n }, (_, i) => daily[iso(t - i)]?.[m]?.value).filter((v) => v != null);
  const parts = [];
  // Each factor also carries the most it can ever earn (`best`) and the reading that earns it (`target`, where one number says it).
  const add = (key, years, value, best, target = null) => parts.push({ key, years: r1(years), value, best, target });
  const rhrBase = sex === 'female' ? 65 : 62;
  const vo2Ref = sex === 'female' ? 42 - 0.35 * (age - 20) : 50 - 0.4 * (age - 20);
  const rhr = days('resting_hr');
  if (rhr.length >= 7) add('resting_hr', clip((mean(rhr) - rhrBase) * 0.25, -4, 4), mean(rhr), -4, rhrBase - 16);
  const vo2 = latest(daily, 'vo2max', today, 90);
  if (vo2 != null) add('vo2max', clip((vo2Ref - vo2) * 0.5, -5, 5), vo2, -5, r1(vo2Ref + 10));
  const sleep = days('sleep_s');
  if (sleep.length >= 7) { const h = mean(sleep) / 3600; add('sleep', h < 6 ? 2 : h < 7 ? 1 : h <= 9 ? -0.5 : 0.5, h, -0.5); }
  const from = iso(t - 27);
  const mins = activities.filter((a) => a.local_date >= from && a.local_date <= today).reduce((s, a) => s + (a.duration_s || 0), 0) / 60 / 4;
  if (activities.length) add('activity', mins >= 150 ? -1.5 : mins >= 90 ? -0.5 : mins < 30 ? 1.5 : 0, mins, -1.5, 150);
  const steps = days('steps');
  if (steps.length >= 7) { const s = mean(steps); add('steps', s >= 10000 ? -1 : s >= 7000 ? -0.5 : s < 4000 ? 1 : 0, s, -1, 10000); }
  // Weight counts only when a height is saved. BMI is a blunt tool (muscle weighs more), so its pull is small.
  const kg = latest(daily, 'weight_kg', today, 90);
  if (kg != null && Number.isFinite(heightCm) && heightCm >= 100 && heightCm <= 250) {
    const bmi = kg / (heightCm / 100) ** 2;
    add('bmi', bmi < 18.5 ? 1 : bmi < 25 ? -0.5 : bmi < 27 ? 0 : bmi < 30 ? 1 : 2, bmi, -0.5);
  }
  if (parts.length < 2) return null;
  const delta = r1(clip(parts.reduce((s, p) => s + p.years, 0), -10, 10));
  const bestDelta = r1(clip(parts.reduce((s, p) => s + p.best, 0), -10, 10));
  const missing = ['resting_hr', 'vo2max', 'sleep', 'activity', 'steps', 'bmi'].filter((k) => !parts.some((p) => p.key === k));
  return { age, bioAge: r1(age + delta), delta, parts, best: r1(age + bestDelta), bestDelta, missing };
}

// One plain sentence for today from the readiness, strain target, ready clock, sleep and journal. Rules only.
export function coachLine({ recovery, hardDay, target, ready, sleep, strain, ill = false, now = null }) {
  const left = ready && now != null ? Math.max(0, Math.round((ready.readyAt - now) / 3600)) : 0;
  if (ill) return { tone: 'low', text: 'You logged feeling ill. Rest today and let it pass before training.' };
  if (!hardDay || !target) return null;
  const range = `${target.low} to ${target.high}`;
  const short = sleep && sleep.score < 65 ? ' Sleep was short, so keep it relaxed.' : '';
  if (strain >= target.high + 0.5 && strain > 0) return { tone: 'low', text: `You are already past today's strain range (${range}). Rest and refuel.` };
  if (hardDay.level === 'low') return { tone: 'low', text: `Take it easy today: easy movement only, strain under ${target.high}.${short}` };
  if (left > 0 && hardDay.level !== 'good') return { tone: 'fair', text: `Keep it steady. Your legs need about ${left} more hours before a hard session; aim for strain ${range}.${short}` };
  if (hardDay.level === 'fair') return { tone: 'fair', text: `A moderate day suits you: aim for strain ${range} and save the hardest effort.${short}` };
  return { tone: 'good', text: left > 0 ? `You are rested. A hard session is fine once your legs are ready in about ${left} h; aim for strain ${range}.` : `Good day for a hard session: aim for strain ${range}.` };
}

// Everything the home screen shows, in one place.
// `journal` maps a date to the habits logged that day (or is null when the person turned that off).
// The rings for one day, worked out from what was known on that day. `strength` maps a date to its strength sessions.
function ringsOn({ activities, daily, date, maxHr, settings, journal, strength = null }) {
  const before = journal?.[iso(dayNum(date) - 1)] || null;
  const rec = readiness(activities, daily, date, before);
  const strain = strainOn(activities, date, maxHr, journal?.[date] || null);
  const sig = {
    recovery: rec && !rec.pending ? rec.score : null,
    sleepScore: sleepScore(daily, date, sleepGoalOf(settings), before)?.score ?? null,
    stress: stressScore(daily, date)?.value ?? null,
    strength: strength?.[date] || 0,
    maxHr,
  };
  return ringsFor({ activities, daily, date, strain: strain.value, target: strainTarget(sig.recovery, strain.value), settings, entry: journal?.[date] || null, sig });
}

const ringOptions = () => Object.entries(RING_OPTIONS).map(([id, o]) => ({ id, group: o.group, label: o.label, kind: o.kind, def: o.def, low: !!o.low, about: o.about }));

// How each day of a month went, for the month view: which rings closed and how far each one got.
export function ringsMonth({ activities, daily, month, today, maxHr, settings = {}, journal = null, strength = null }) {
  const out = [];
  const [y, m] = month.split('-').map(Number);
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  for (let d = 1; d <= days; d++) {
    const date = `${month}-${String(d).padStart(2, '0')}`;
    if (date > today) { out.push({ date, future: true }); continue; }
    const r = ringsOn({ activities, daily, date, maxHr, settings, journal, strength });
    out.push({ date, closed: r.closed, all: r.all, extra: r.extra, rings: r.rings.map((x) => ({ id: x.id, slot: x.slot, pct: Math.round(x.pct * 100) / 100, closed: x.closed })) });
  }
  return { month, days: out, config: ringConfig(settings), options: ringOptions() };
}

export function dailyScores({ activities, daily, today, maxHr, settings = {}, journal = null, now = null, strength = null }) {
  const before = journal?.[iso(dayNum(today) - 1)] || null;
  const rec = readiness(activities, daily, today, before);
  const recovery = rec && !rec.pending ? rec : null;
  const strain = strainOn(activities, today, maxHr, journal?.[today] || null);
  const sleep = sleepScore(daily, today, sleepGoalOf(settings), before);
  const stress = stressScore(daily, today);
  const energy = energyBank({ recovery: recovery?.score ?? null, sleep: sleep?.score ?? null, stress: stress?.value ?? null, strain: strain.value });
  const todayRings = ringsOn({ activities, daily, date: today, maxHr, settings, journal, strength });
  const readyNow = now == null ? null : readyClock(activities, { daily, journal, today, now, maxHr, goalH: sleepGoalOf(settings) });
  const targetNow = strainTarget(recovery?.score ?? null, strain.value);
  const hardNow = (() => {
    if (!recovery) return null;
    const wk = strainDays(activities, today, maxHr, 3, journal).slice(0, 2).map((x) => x.value);
    const load = wk.reduce((a, b) => a + b, 0) / wk.length;
    const score = Math.round(clip(recovery.score - clip((load - 4) * 5, 0, 20) + (load < 2 ? 5 : 0), 1, 100));
    return { score, level: score >= 75 ? 'good' : score >= 55 ? 'fair' : 'low', recovery: recovery.score, load: Math.round(load * 10) / 10 };
  })();
  return {
    coach: now == null ? null : coachLine({ recovery, hardDay: hardNow, target: targetNow, ready: readyNow, sleep, strain: strain.value, ill: !!(journal?.[today]?.ill || before?.ill), now }),
    nutrition: daily[today]?.intake_kcal ? { kcal: daily[today].intake_kcal.value, protein_g: daily[today].protein_g?.value ?? null, carbs_g: daily[today].carbs_g?.value ?? null, fat_g: daily[today].fat_g?.value ?? null } : null,
    recovery: rec ? (recovery ? { score: recovery.score, level: recovery.level, parts: recovery.parts } : { pending: true }) : null,
    strain: { ...strain, week: strainDays(activities, today, maxHr, 7, journal), target: targetNow },
    // When you are ready for another hard day. Only for today, since it depends on the time now.
    ready: readyNow,
    sleep, stress, energy,
    // Readiness for a hard day: Recovery, less a little when the last two days were hard, plus a little after two easy ones.
    hardDay: hardNow,
    // Today's rings and whether each of the last seven days closed all three.
    rings: { ...todayRings, config: ringConfig(settings), options: ringOptions(), week: Array.from({ length: 7 }, (_, i) => { const d = iso(dayNum(today) - 6 + i); const r = i === 6 ? todayRings : ringsOn({ activities, daily, date: d, maxHr, settings, journal, strength }); return { date: d, closed: r.closed, all: r.all, extra: r.extra, rings: r.rings.map((x) => ({ id: x.id, slot: x.slot, pct: Math.round(x.pct * 100) / 100, closed: x.closed })) }; }) },
    bioAge: biologicalAge({ birthYear: settings.birthYear, birthday: settings.birthday, sex: settings.sex, heightCm: settings.heightCm, daily, activities, today }),
  };
}

// Each score for every day of the last `days`, worked out from what was known on that day, for the history charts.
export function scoreHistory({ activities, daily, today, maxHr, goalH = SLEEP_GOAL_H, days = 90, journal = null }) {
  const t = dayNum(today);
  const out = [];
  for (let i = days - 1; i >= 0; i--) {
    const date = iso(t - i);
    const before = journal?.[iso(dayNum(date) - 1)] || null;
    const rec = readiness(activities, daily, date, before);
    const recovery = rec && !rec.pending ? rec.score : null;
    const strain = strainOn(activities, date, maxHr, journal?.[date] || null).value;
    const sleep = sleepScore(daily, date, goalH, before)?.score ?? null;
    const stress = stressScore(daily, date)?.value ?? null;
    const energy = energyBank({ recovery, sleep, stress, strain })?.value ?? null;
    const target = strainTarget(recovery, strain);
    out.push({ date, recovery, strain, sleep, stress, energy, low: target?.low ?? null, high: target?.high ?? null });
  }
  return out;
}
