// Turns the sets a watch recorded in a strength workout into lines for the strength log.
import { parseFit } from '../public/tracks.js';
import { fitBytes } from './garmin-files.js';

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

// `known` maps an exercise code to the name the person last used for it. Consecutive identical sets
// become one line. Timed sets without repetitions are left out.
export function liftLines({ sets, titles }, known = new Map()) {
  const lines = [];
  for (const s of sets) {
    if (!s.active || !(s.reps >= 1 && s.reps <= 1000) || NOT_LIFTS.has(s.category)) continue;
    const category = s.category ?? UNKNOWN;
    // Custom exercises reuse small numbers in every file, so only built-in ones get a lasting code.
    const code = category === UNKNOWN ? null : `${category}:${s.name ?? 65535}`;
    const title = titles.find((t) => t.category === category && t.name === s.name)?.title;
    const exercise = String(known.get(code) || title || CATEGORIES[category] || UNNAMED).replace(/[\u0000-\u001f\u007f]/g, '').slice(0, 60) || UNNAMED;
    const weight_kg = s.kg > 0 && s.kg <= 1000 ? Math.round(s.kg * 100) / 100 : null;
    const last = lines.at(-1);
    if (last && last.exercise === exercise && last.code === code && last.reps === s.reps && last.weight_kg === weight_kg && last.sets < 50) last.sets += 1;
    else lines.push({ exercise, sets: 1, reps: s.reps, weight_kg, code });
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
