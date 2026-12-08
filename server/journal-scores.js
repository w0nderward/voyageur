// How the habits you log nudge the scores. These are small, fixed rules of thumb, not measurements of you,
// and each score shows the nudge as its own line so you can see it. Habits logged on a day count toward the
// next morning's Recovery and Sleep (the night in between). A stressful day or travel adds a little to that
// same day's Strain. The most any score moves is capped, and a switch on the Journal page turns all of this off.
const clip = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const r1 = (v) => Math.round(v * 10) / 10;

// [label, points for a flag | points per unit, most from this habit, how many units it takes to count]
const RECOVERY = {
  alcohol: ['Alcohol', -1.5, -4.5], late_caffeine: ['Caffeine after 2 pm', -1.5], late_meal: ['Late meal', -1], screens_late: ['Screens before bed', -1.5],
  stressful_day: ['Stressful day', -2], travel: ['Travel', -1], sunlight: ['Morning daylight', 1], stretching: ['Stretching or mobility', 1], meditation: ['Meditation', 1], ill: ['Feeling ill', -3], nicotine: ['Nicotine', -1], soreness: ['Muscle soreness', -1, undefined, 4], water: ['Water', 0.5, 0.5, 8],
};
const SLEEP = {
  alcohol: ['Alcohol', -3, -9], late_caffeine: ['Caffeine after 2 pm', -3], late_meal: ['Late meal', -2], screens_late: ['Screens before bed', -3],
  stressful_day: ['Stressful day', -2], travel: ['Travel', -2], sunlight: ['Morning daylight', 2], stretching: ['Stretching or mobility', 2], meditation: ['Meditation', 2],
  ill: ['Feeling ill', -2], nicotine: ['Nicotine', -2], room_disturbed: ['Room too warm or noisy', -3],
};
const STRAIN = { stressful_day: ['Stressful day', 0.5], travel: ['Travel', 0.3] };
export const RECOVERY_CAP = 6;
export const SLEEP_CAP = 10;
export const STRAIN_CAP = 1;

function nudge(habits, table, cap) {
  if (!habits) return null;
  const notes = [];
  for (const [key, [label, pts, most, need]] of Object.entries(table)) {
    const v = habits[key];
    if (!v) continue;
    let points;
    if (typeof v === 'number') {
      if (need != null && v < need) continue;
      points = need != null ? pts : clip(pts * v, Math.min(0, most ?? pts * v), Math.max(0, most ?? pts * v));
    } else points = pts;
    notes.push({ key, label: typeof v === 'number' && need == null ? `${label} ${v}` : label, points: r1(points) });
  }
  if (!notes.length) return null;
  const points = r1(clip(notes.reduce((s, n) => s + n.points, 0), -cap, cap));
  return points === 0 ? null : { points, notes };
}

export const recoveryNudge = (habits) => nudge(habits, RECOVERY, RECOVERY_CAP);
export const sleepNudge = (habits) => nudge(habits, SLEEP, SLEEP_CAP);
export const strainNudge = (habits) => nudge(habits, STRAIN, STRAIN_CAP);
// The habits that count for a morning's scores are the day before's.
export const NUDGING = [...new Set([...Object.keys(RECOVERY), ...Object.keys(SLEEP), ...Object.keys(STRAIN)])];
