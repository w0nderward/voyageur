// What a day looked like from the data already synced, with nothing typed in: steps, cardio and strength time,
// zone 2, sleep, a calm day, and food. Each one has a target, a plain explanation and the numbers behind it.
// A person can override one by hand (stored with the Journal entry) and put it back to automatic.
const LIGHT = new Set(['strength', 'yoga', 'pilates', 'stretching']);
const mins = (s) => Math.round(s / 60);
const hm = (s) => `${Math.floor(s / 3600)} h ${String(Math.floor((s % 3600) / 60)).padStart(2, '0')} m`;
export const MEASURE_KEYS = ['steps', 'cardio', 'strength', 'zone2', 'sleep', 'calm', 'food', 'protein'];

export function dayMeasures({ date, acts, daily, settings, zone2Seconds, overrides = {} }) {
  const day = daily?.[date] || {};
  const val = (k) => day[k]?.value ?? null;
  const out = [];
  const add = (m) => {
    const o = overrides[m.key];
    out.push({ ...m, overridden: typeof o === 'boolean', met: typeof o === 'boolean' ? o : m.met });
  };
  const name = (a) => a.name || a.sport_raw || a.sport;

  const steps = val('steps');
  const stepGoal = Number.isFinite(settings?.stepGoal) && settings.stepGoal > 0 ? settings.stepGoal : 10000;
  if (steps !== null) add({ key: 'steps', label: `${stepGoal.toLocaleString('en-US')}+ steps`, emoji: '👟', kind: 'progress', value: Math.round(steps), target: stepGoal, unit: 'steps', met: steps >= stepGoal,
    text: `${Math.round(steps).toLocaleString('en-US')} steps`, about: 'Your step count for the day from your watch or phone, against your step goal in Profile → Goals.', rows: [['Steps', Math.round(steps).toLocaleString('en-US')], ['Goal', stepGoal.toLocaleString('en-US')]] });

  const cardio = acts.filter((a) => !LIGHT.has(a.sport) && a.duration_s > 0);
  const cs = cardio.reduce((t, a) => t + a.duration_s, 0);
  add({ key: 'cardio', label: '20+ mins of cardio', emoji: '🏃', kind: 'progress', value: mins(cs), target: 20, unit: 'mins', met: cs >= 1200, text: `${mins(cs)} mins`,
    about: 'Time in recorded workouts that raise your heart rate, such as runs, rides, walks, hikes and swims. Strength, yoga and stretching are not counted here.', rows: cardio.map((a) => [name(a), `${mins(a.duration_s)} min`]) });

  const strength = acts.filter((a) => a.sport === 'strength' && a.duration_s > 0);
  const ss = strength.reduce((t, a) => t + a.duration_s, 0);
  add({ key: 'strength', label: '20+ mins of strength', emoji: '🏋️', kind: 'progress', value: mins(ss), target: 20, unit: 'mins', met: ss >= 1200, text: `${mins(ss)} mins`,
    about: 'Time in recorded strength workouts.', rows: strength.map((a) => [name(a), `${mins(a.duration_s)} min`]) });

  if (zone2Seconds !== null && zone2Seconds !== undefined) add({ key: 'zone2', label: '30+ mins of zone 2', emoji: '🟠', kind: 'progress', value: mins(zone2Seconds), target: 30, unit: 'mins', met: zone2Seconds >= 1800, text: `${mins(zone2Seconds)} mins`,
    about: 'Minutes with your heart rate in zone 2, the easy aerobic range, worked out from your workouts and your maximum heart rate.', rows: [['Zone 2', `${mins(zone2Seconds)} min`]] });

  const sleep = val('sleep_s');
  const sleepGoal = Number.isFinite(settings?.sleepGoalH) && settings.sleepGoalH > 0 ? settings.sleepGoalH : 7;
  if (sleep !== null) add({ key: 'sleep', label: `${sleepGoal}+ hours of sleep`, emoji: '😴', kind: 'progress', value: Math.round(sleep / 360) / 10, target: sleepGoal, unit: 'h', met: sleep >= sleepGoal * 3600, text: hm(sleep),
    about: 'Sleep recorded for the night that ended on this day, against your sleep goal in Profile → Goals.', rows: [['Slept', hm(sleep)], ['Goal', `${sleepGoal} h`]] });

  const stress = val('stress');
  if (stress !== null) add({ key: 'calm', label: 'Stress under 50', emoji: '😌', kind: 'check', value: Math.round(stress), target: 50, unit: '', met: stress < 50, text: `Stress ${Math.round(stress)}`,
    about: 'The day’s average stress reading from your watch, on a scale of 0 to 100. Under 50 counts as a calm day.', rows: [['Average stress', `${Math.round(stress)} of 100`]] });

  const kcal = val('intake_kcal');
  if (kcal !== null) add({ key: 'food', label: 'Food logged', emoji: '🍽️', kind: 'check', value: Math.round(kcal), target: null, unit: 'kcal', met: true, text: `${Math.round(kcal).toLocaleString('en-US')} kcal`,
    about: 'Food you logged in your food app and shared through Apple Health, added up for the day.', rows: [['Calories', Math.round(kcal).toLocaleString('en-US')], ...['protein_g', 'carbs_g', 'fat_g', 'fiber_g'].map((k, i) => [['Protein', 'Carbs', 'Fat', 'Fiber'][i], val(k) === null ? '–' : `${Math.round(val(k))} g`])] });

  const protein = val('protein_g');
  let kg = null;
  const dates = Object.keys(daily || {}).filter((d) => d <= date).sort().reverse().slice(0, 90);
  for (const d of dates) { const w = daily[d]?.weight_kg?.value; if (w) { kg = w; break; } }
  if (protein !== null && kg) { const goal = Math.round(kg * 1.2); add({ key: 'protein', label: 'Protein at 1.2 g per kg', emoji: '🥩', kind: 'progress', value: Math.round(protein), target: goal, unit: 'g', met: protein >= goal, text: `${Math.round(protein)} g`,
    about: 'Protein logged for the day against 1.2 grams for each kilogram of your body weight, a common floor for active people.', rows: [['Protein', `${Math.round(protein)} g`], ['Target', `${goal} g`], ['Body weight', `${Math.round(kg * 10) / 10} kg`]] }); }
  return out;
}
