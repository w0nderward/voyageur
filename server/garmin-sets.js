// Turns the sets a watch recorded in a strength workout into lines for the strength log.
import { parseFit } from '../public/tracks.js';
import { fitBytes } from './garmin-files.js';
import { EXERCISE_NAMES } from './fit-exercises.js';

// The FIT profile's exercise categories. Cardio, warm-up and running entries are not lifts.
const CATEGORIES = {
  0: 'Bench press', 1: 'Calf raise', 3: 'Carry', 4: 'Chop', 5: 'Core', 6: 'Crunch', 7: 'Curl', 8: 'Deadlift', 9: 'Flye',
  10: 'Hip raise', 11: 'Hip stability', 12: 'Hip swing', 13: 'Hyperextension', 14: 'Lateral raise', 15: 'Leg curl',
  16: 'Leg raise', 17: 'Lunge', 18: 'Olympic lift', 19: 'Plank', 20: 'Plyometrics', 21: 'Pull-up', 22: 'Push-up', 23: 'Row',
  24: 'Shoulder press', 25: 'Shoulder stability', 26: 'Shrug', 27: 'Sit-up', 28: 'Squat', 29: 'Total body',
  30: 'Triceps extension', 35: 'Move', 36: 'Pose', 37: 'Banded exercise', 38: 'Battle rope', 44: 'Sandbag', 45: 'Sled',
  46: 'Sledgehammer', 49: 'Suspension', 50: 'Tire',
};
const NOT_LIFTS = new Set([2, 31, 32, 33, 34, 39, 40, 41, 42, 43, 47, 52, 53]);
const UNKNOWN = 65534;
export const UNNAMED = 'Unnamed exercise';
// Written in set_tries for a workout whose session the person changed or removed, so its file is not read again.
export const LEAVE_SETS = 1000;

// The watch's own name for an exercise code ("7:3"): the exercise itself where Garmin's tables know it,
// otherwise its category ("Curl").
export function exerciseName(code) {
  const [category, name] = String(code || '').split(':').map(Number);
  return EXERCISE_NAMES[category]?.[name] || CATEGORIES[category] || null;
}

// The names the person gave exercise codes, newest last wins. Only names they typed count (`named`), so a
// name the watch or a file chose never sticks to later imports. Lines saved before that was recorded count
// when their name is not the watch's own and no other code uses it.
export function rememberedNames(sessions) {
  const codesOf = new Map();
  for (const s of sessions) for (const x of s.sets) if (x.code) codesOf.set(x.exercise, (codesOf.get(x.exercise) || new Set()).add(x.code));
  const known = new Map();
  for (const s of sessions) {
    for (const x of s.sets) {
      if (!x.code || x.named === false) continue;
      if (x.named === true || (x.exercise !== UNNAMED && x.exercise !== exerciseName(x.code) && codesOf.get(x.exercise).size === 1)) known.set(x.code, x.exercise);
    }
  }
  return known;
}

// `known` maps an exercise code to the name the person gave it. Consecutive identical sets
// become one line. Timed sets without repetitions are left out.
export function liftLines({ sets, titles }, known = new Map()) {
  const lines = [];
  for (const s of sets) {
    if (!s.active || !(s.reps >= 1 && s.reps <= 1000) || NOT_LIFTS.has(s.category)) continue;
    const category = s.category ?? UNKNOWN;
    // Custom exercises reuse small numbers in every file, so only built-in ones get a lasting code.
    const code = category === UNKNOWN ? null : `${category}:${s.name ?? 65535}`;
    const title = titles.find((t) => t.category === category && t.name === s.name)?.title;
    const mine = known.get(code);
    const exercise = String(mine || title || EXERCISE_NAMES[category]?.[s.name] || CATEGORIES[category] || UNNAMED).replace(/[\u0000-\u001f\u007f]/g, '').slice(0, 60) || UNNAMED;
    const weight_kg = s.kg > 0 && s.kg <= 1000 ? Math.round(s.kg * 100) / 100 : null;
    const last = lines.at(-1);
    if (last && last.exercise === exercise && last.code === code && last.reps === s.reps && last.weight_kg === weight_kg && last.sets < 50) last.sets += 1;
    else lines.push({ exercise, sets: 1, reps: s.reps, weight_kg, code, ...(mine ? { named: true } : {}) });
  }
  return lines.slice(0, 100);
}

export async function setsFromFile(buffer, known) {
  try {
    const bytes = await fitBytes(buffer);
    return bytes ? liftLines(parseFit(bytes), known) : [];
  } catch {
    return [];
  }
}
