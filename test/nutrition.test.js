import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeApplePayload } from '../server/apple.js';
import { nutritionDays, fueling, restingKcal } from '../server/nutrition.js';

test('food samples are added up per day and nutrient, whatever app wrote them', () => {
  const { daily, rejected } = normalizeApplePayload({
    nutrition: [
      { date: '2026-12-07', type: 'Dietary Energy', value: 500 },
      { date: '2026-12-07', type: 'dietary energy', value: '700' },
      { date: '2026-12-07', type: 'Protein', value: 40 },
      { date: '2026-12-06', kcal: 2100, protein: 120, carbs: 260, fat: 70, fiber: 30 },
      { date: '2026-12-06', type: 'water', value: 1 },
    ],
  });
  const at = (date, metric) => daily.find((d) => d.date === date && d.metric === metric)?.value;
  assert.equal(at('2026-12-07', 'intake_kcal'), 1200);
  assert.equal(at('2026-12-07', 'protein_g'), 40);
  assert.deepEqual(['intake_kcal', 'protein_g', 'carbs_g', 'fat_g', 'fiber_g'].map((m) => at('2026-12-06', m)), [2100, 120, 260, 70, 30]);
  assert.equal(rejected, 1, 'water is not a food nutrient we keep');
  assert.equal(normalizeApplePayload({ nutrition: [{ date: '2026-12-07', kcal: 1 }, { date: '2026-12-06', kcal: 1 }] }).nutritionDays, 2, 'the reply says how many days of food arrived');
  assert.equal(normalizeApplePayload({ nutrition: [{ date: '2026-12-07', kcal: -5 }] }).rejected, 1);
  assert.equal(normalizeApplePayload({ nutrition: '' }).daily.length, 0);
});

test('resting burn follows Mifflin-St Jeor and needs weight, height and age', () => {
  assert.equal(restingKcal({ weightKg: 70, heightCm: 175, age: 40, sex: 'male' }), 1599);
  assert.equal(restingKcal({ weightKg: 70, heightCm: 175, age: 40, sex: 'female' }), 1433);
  assert.equal(restingKcal({ weightKg: 70, heightCm: null, age: 40 }), null);
});

test('the burn estimate counts the day’s active energy, not only workouts, like the Active calories ring', () => {
  const daily = { '2026-12-06': { active_kcal: { value: 900 } }, '2026-12-07': { active_kcal: { value: 400 }, weight_kg: { value: 70 } } };
  const activities = [{ id: 1, sport: 'run', local_date: '2026-12-07', duration_s: 3600, kcal: 650 }];
  const r = nutritionDays({ daily, activities, profile: { birthYear: 1986, sex: 'male', heightCm: 175 }, today: '2026-12-07', days: 2 });
  assert.deepEqual(r.days.map((d) => d.active_kcal), [900, 650], 'the larger of all-day active energy and workouts, never both added');
  assert.equal(r.days[0].out_kcal, r.restingKcal + 900);
});

test('daily nutrition pairs intake with the estimated burn, and long runs show the food around them', () => {
  const daily = { '2026-12-05': { carbs_g: { value: 420 } }, '2026-12-06': { intake_kcal: { value: 3000 }, carbs_g: { value: 500 } }, '2026-12-07': { protein_g: { value: 140 }, weight_kg: { value: 70 } }, '2026-12-01': { weight_kg: { value: 70 } } };
  const activities = [{ id: 1, sport: 'run', local_date: '2026-12-06', duration_s: 7200, distance_m: 21000, kcal: 1400, name: 'Long' }, { id: 2, sport: 'run', local_date: '2026-12-02', duration_s: 1800, kcal: 300 }];
  const profile = { birthYear: 1986, sex: 'male', heightCm: 175 };
  const r = nutritionDays({ daily, activities, profile, today: '2026-12-07', days: 3 });
  assert.equal(r.days.length, 3);
  assert.equal(r.weightKg, 70);
  const sun = r.days.find((d) => d.date === '2026-12-06');
  assert.deepEqual([sun.intake_kcal, sun.active_kcal, sun.out_kcal], [3000, 1400, r.restingKcal + 1400]);
  assert.equal(r.days[0].intake_kcal, null, 'a day with no food logged stays empty, not zero');
  const f = fueling({ daily, activities, today: '2026-12-07', weightKg: 70 });
  assert.equal(f.length, 1, 'only runs of 90 minutes or more');
  assert.deepEqual([f[0].before.carbs_per_kg, f[0].after, f[0].day.kcal], [6, null, 3000], 'the day after is today, so not finished');
  const later = fueling({ daily, activities, today: '2026-12-08', weightKg: 70 });
  assert.equal(later[0].after.protein_per_kg, 2);
  assert.equal(nutritionDays({ daily, activities, profile: {}, today: '2026-12-07', days: 3 }).days[0].out_kcal, null, 'no burn estimate without a profile');
});
