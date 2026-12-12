// Muscle groups for strength work: which were trained lately, how fresh each is, and a small exercise
// list for the logger. Freshness is a rule of thumb: a group is back to full about three days after a hard session.
import { dayNum } from './streaks.js';

export const GROUPS = ['chest', 'back', 'shoulders', 'biceps', 'triceps', 'core', 'quads', 'hamstrings', 'glutes', 'calves'];
export const GROUP_LABEL = { chest: 'Chest', back: 'Back', shoulders: 'Shoulders', biceps: 'Biceps', triceps: 'Triceps', core: 'Core', quads: 'Quads', hamstrings: 'Hamstrings', glutes: 'Glutes', calves: 'Calves' };

// [name, main group, helpers]
const LIST = [
  ['Bench press', 'chest', ['triceps', 'shoulders']], ['Incline bench press', 'chest', ['shoulders', 'triceps']], ['Dumbbell press', 'chest', ['triceps', 'shoulders']], ['Push-up', 'chest', ['triceps', 'core']], ['Chest fly', 'chest', []], ['Dip', 'triceps', ['chest']],
  ['Deadlift', 'back', ['hamstrings', 'glutes']], ['Romanian deadlift', 'hamstrings', ['glutes', 'back']], ['Barbell row', 'back', ['biceps']], ['Dumbbell row', 'back', ['biceps']], ['Pull-up', 'back', ['biceps']], ['Chin-up', 'back', ['biceps']], ['Lat pulldown', 'back', ['biceps']], ['Seated row', 'back', ['biceps']], ['Face pull', 'shoulders', ['back']],
  ['Overhead press', 'shoulders', ['triceps']], ['Shoulder press', 'shoulders', ['triceps']], ['Lateral raise', 'shoulders', []], ['Rear delt fly', 'shoulders', ['back']], ['Shrug', 'back', ['shoulders']],
  ['Bicep curl', 'biceps', []], ['Hammer curl', 'biceps', []], ['Preacher curl', 'biceps', []], ['Tricep extension', 'triceps', []], ['Tricep pushdown', 'triceps', []], ['Skull crusher', 'triceps', []],
  ['Squat', 'quads', ['glutes', 'hamstrings']], ['Front squat', 'quads', ['glutes', 'core']], ['Goblet squat', 'quads', ['glutes']], ['Leg press', 'quads', ['glutes']], ['Lunge', 'quads', ['glutes', 'hamstrings']], ['Walking lunge', 'quads', ['glutes']], ['Bulgarian split squat', 'quads', ['glutes']], ['Step-up', 'quads', ['glutes']], ['Leg extension', 'quads', []],
  ['Leg curl', 'hamstrings', []], ['Hip thrust', 'glutes', ['hamstrings']], ['Glute bridge', 'glutes', ['hamstrings']], ['Good morning', 'hamstrings', ['back', 'glutes']], ['Kettlebell swing', 'glutes', ['hamstrings', 'back']],
  ['Calf raise', 'calves', []], ['Seated calf raise', 'calves', []],
  ['Plank', 'core', []], ['Crunch', 'core', []], ['Sit-up', 'core', []], ['Hanging leg raise', 'core', []], ['Russian twist', 'core', []], ['Ab wheel', 'core', ['shoulders']], ['Dead bug', 'core', []], ['Side plank', 'core', []],
  ['Clean', 'back', ['quads', 'glutes', 'shoulders']], ['Snatch', 'shoulders', ['back', 'quads', 'glutes']], ['Farmer carry', 'core', ['back', 'shoulders']],
];
// Names a watch uses that the logger's list does not offer.
const EXTRA = [['Fly', 'chest', []], ['Hip raise', 'glutes', ['hamstrings']], ['Hyperextension', 'back', ['glutes', 'hamstrings']], ['Back extension', 'back', ['glutes', 'hamstrings']]];
export const EXERCISES = LIST.map(([name, main, also]) => ({ name, main, also }));
// Spellings that mean the same thing, so "Push-up", "pushup" and "Push up" all match.
const WORDS = { triceps: 'tricep', biceps: 'bicep', flye: 'fly', flyes: 'fly', flies: 'fly', pushup: 'push up', pushups: 'push up', pullup: 'pull up', pullups: 'pull up', chinup: 'chin up', chinups: 'chin up', situp: 'sit up', situps: 'sit up', stepup: 'step up', stepups: 'step up' };
const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z ]/g, ' ').split(/\s+/).filter(Boolean).map((w) => WORDS[w] || w).join(' ');
const MATCH = [...EXERCISES, ...EXTRA.map(([name, main, also]) => ({ name, main, also }))].map((e) => ({ e, key: norm(e.name) }));
const BY = new Map(MATCH.map((m) => [m.key, m.e]));

// The closest entry in the list for a name someone typed or a watch exported. Both sides are compared
// in the same plain form: lower case, letters only, one spelling per word.
export function exerciseGroups(name) {
  const n = norm(name);
  if (!n) return null;
  if (BY.has(n)) return BY.get(n);
  const hit = MATCH.filter((m) => n.includes(m.key) || m.key.includes(n)).sort((a, b) => b.key.length - a.key.length)[0];
  return hit?.e || null;
}

// Hard sets in the last 7 days for each group (helpers count half), with days since each group was last trained.
export function muscleLoad(sessions, today) {
  const t = dayNum(today);
  const out = Object.fromEntries(GROUPS.map((g) => [g, { sets: 0, last: null, prev: 0, days: null }]));
  for (const s of sessions) {
    const age = t - dayNum(s.date);
    if (age < 0 || age > 28) continue;
    for (const line of s.sets) {
      const e = exerciseGroups(line.exercise);
      if (!e) continue;
      const n = line.sets || 0;
      const add = (g, w) => {
        if (age < 7) out[g].sets += n * w; else out[g].prev += n * w;
        if (out[g].days === null || age < out[g].days) { out[g].days = age; out[g].last = s.date; }
      };
      add(e.main, 1);
      for (const g of e.also) add(g, 0.5);
    }
  }
  return GROUPS.map((g) => {
    const x = out[g];
    // Fresh again 72 hours after the last session, sooner when it was a light one.
    const hard = x.sets >= 4;
    const days = x.days;
    const freshness = days === null ? 100 : Math.round(Math.min(100, (days / (hard ? 3 : 2)) * 100));
    return { group: g, label: GROUP_LABEL[g], sets: Math.round(x.sets * 10) / 10, usual: Math.round((x.prev / 3) * 10) / 10, last: x.last, days, freshness };
  });
}

// Plates to load on each side of a bar. `plates` are the sizes you own, heaviest first is not required.
export function plateCalc(target, bar = 20, plates = [25, 20, 15, 10, 5, 2.5, 1.25]) {
  if (!(target > 0) || !(bar >= 0)) return null;
  let side = (target - bar) / 2;
  if (side < 0) return { ok: false, side: [], left: 0, total: bar };
  const out = [];
  for (const p of [...plates].sort((a, b) => b - a)) {
    while (side + 1e-9 >= p) { out.push(p); side -= p; }
  }
  const left = Math.round(side * 1000) / 1000;
  return { ok: left < 1e-6, side: out, left, total: Math.round((bar + 2 * out.reduce((s, v) => s + v, 0)) * 100) / 100 };
}
