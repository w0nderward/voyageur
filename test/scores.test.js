import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { ageOn, strainOn, sleepScore, stressScore, energyBank, biologicalAge, dailyScores, scoreHistory } from '../server/scores.js';
import { muscleLoad, exerciseGroups, plateCalc, EXERCISES } from '../server/muscles.js';
import { recoveryNudge, sleepNudge, strainNudge } from '../server/journal-scores.js';
import { loadCards, statusFor } from '../server/load-cards.js';
import { readiness } from '../server/insights.js';
import { createWellbeing, detectHabits, parseJournal, parseBp, parseLab, parseLabCsv, bpBand, habitEffects, cycleSummary } from '../server/wellbeing.js';
import { openDb } from '../server/db.js';
import { iso, dayNum } from '../server/streaks.js';

const TODAY = '2026-12-07';
const day = (n) => iso(dayNum(TODAY) - n);
const dv = (value) => ({ value, source: 'garmin' });

test('strain grows with the day but never passes 10', () => {
  const run = (min) => ({ local_date: TODAY, duration_s: min * 60 });
  const none = strainOn([], TODAY, 190);
  const hour = strainOn([run(60)], TODAY, 190);
  const long = strainOn([run(60), run(180)], TODAY, 190);
  assert.equal(none.value, 0);
  assert.ok(hour.value > 4 && hour.value < 6, String(hour.value));
  assert.ok(long.value > hour.value && long.value <= 10);
  assert.equal(strainOn([{ local_date: day(1), duration_s: 3600 }], TODAY, 190).value, 0, 'only the day counts');
});

test('sleep score follows the goal and needs a night of sleep', () => {
  assert.equal(sleepScore({}, TODAY), null);
  const eight = sleepScore({ [TODAY]: { sleep_s: dv(8 * 3600) } }, TODAY, 8);
  assert.equal(eight.score, 100);
  const five = sleepScore({ [TODAY]: { sleep_s: dv(5 * 3600) } }, TODAY, 8);
  assert.equal(five.score, 63);
  assert.equal(five.level, 'low');
  const daily = { [TODAY]: { sleep_s: dv(8 * 3600) } };
  [5, 9, 6, 10].forEach((h, i) => { daily[day(i + 1)] = { sleep_s: dv(h * 3600) }; });
  const uneven = sleepScore(daily, TODAY, 8);
  assert.ok(uneven.score < 100 && uneven.steadyH > 1);
});

test('stress uses the watch when there is one and an estimate otherwise', () => {
  assert.deepEqual(stressScore({ [TODAY]: { stress: dv(31) } }, TODAY), { value: 31, label: 'Low', derived: false });
  assert.equal(stressScore({}, TODAY), null);
  const daily = { [TODAY]: { resting_hr: dv(60), hrv_rmssd: dv(40) } };
  for (let i = 1; i <= 10; i++) daily[day(i)] = { resting_hr: dv(52), hrv_rmssd: dv(60) };
  const s = stressScore(daily, TODAY);
  assert.equal(s.derived, true);
  assert.ok(s.value > 60, String(s.value));
});

test('energy bank blends what it has and needs recovery or sleep', () => {
  assert.equal(energyBank({ recovery: null, sleep: null, stress: 20, strain: 3 }), null);
  const full = energyBank({ recovery: 90, sleep: 90, stress: 10, strain: 1 });
  const tired = energyBank({ recovery: 40, sleep: 50, stress: 70, strain: 8 });
  assert.ok(full.value > 80 && full.level === 'high');
  assert.ok(tired.value < 45 && tired.level !== 'high');
  assert.equal(energyBank({ recovery: 80, sleep: null, stress: null, strain: null }).value, 80);
});

test('energy bank starts at your charge and the day spends it', () => {
  const morning = energyBank({ recovery: 70, sleep: 70, stress: 0, strain: 0 });
  assert.equal(morning.value, 70);
  assert.equal(morning.charge, 70);
  const evening = energyBank({ recovery: 70, sleep: 70, stress: 30, strain: 6 });
  assert.equal(evening.value, 34, 'a normal training day leaves about a third');
  assert.equal(evening.spent, 36);
  assert.equal(energyBank({ recovery: 71, sleep: 74, stress: 25, strain: 4.6 }).value, 44);
  assert.equal(energyBank({ recovery: 30, sleep: 30, stress: 100, strain: 10 }).value, 0, 'never below 0');
  assert.equal(energyBank({ recovery: 100, sleep: null, stress: null, strain: 0 }).value, 100);
});

test('biological age needs a birth year and moves by a few years', () => {
  const daily = {};
  for (let i = 0; i < 30; i++) daily[day(i)] = { resting_hr: dv(50), sleep_s: dv(7.5 * 3600), steps: dv(11000) };
  daily[day(2)].vo2max = dv(55);
  const acts = Array.from({ length: 20 }, (_, i) => ({ local_date: day(i), duration_s: 3600 }));
  assert.equal(biologicalAge({ birthYear: null, daily, activities: acts, today: TODAY }), null);
  const b = biologicalAge({ birthYear: 1990, daily, activities: acts, today: TODAY });
  assert.equal(b.age, 36);
  assert.ok(b.delta < 0 && b.bioAge < 36 && b.delta >= -10);
  assert.equal(biologicalAge({ birthYear: 1990, daily: { [TODAY]: { steps: dv(5000) } }, activities: [], today: TODAY }), null, 'too little to say');
});

test('daily scores keep working with little data', () => {
  const d = dailyScores({ activities: [], daily: {}, today: TODAY, maxHr: null, settings: {} });
  assert.equal(d.recovery, null);
  assert.equal(d.energy, null);
  assert.equal(d.strain.value, 0);
  assert.equal(d.strain.week.length, 7);
});

test('exercises map to muscles and load shows freshness', () => {
  assert.ok(EXERCISES.length >= 50);
  assert.equal(exerciseGroups('Barbell Bench Press').main, 'chest');
  assert.equal(exerciseGroups('Back squat').main, 'quads');
  assert.equal(exerciseGroups('Something odd'), null);
  const sessions = [{ date: day(1), sets: [{ exercise: 'Squat', sets: 5, reps: 5 }, { exercise: 'Bench press', sets: 3, reps: 8 }] }];
  const m = Object.fromEntries(muscleLoad(sessions, TODAY).map((x) => [x.group, x]));
  assert.equal(m.quads.sets, 5);
  assert.equal(m.glutes.sets, 2.5);
  assert.equal(m.quads.days, 1);
  assert.ok(m.quads.freshness < 50);
  assert.equal(m.calves.freshness, 100);
  assert.equal(m.back.days, null);
});

test('plate calculator loads each side and says when it cannot', () => {
  assert.deepEqual(plateCalc(100).side, [25, 15]);
  assert.deepEqual(plateCalc(62.5).side, [20, 1.25]);
  assert.equal(plateCalc(20).side.length, 0);
  assert.equal(plateCalc(10).ok, false);
  assert.equal(plateCalc(101).ok, false);
  assert.equal(plateCalc(0), null);
  assert.deepEqual(plateCalc(135, 45, [45, 25, 10, 5, 2.5]).side, [45]);
});

test('journal entries are checked', () => {
  const e = parseJournal({ date: TODAY, habits: { alcohol: 2, sunlight: true, travel: false, water: 0 }, mood: 4, note: ' ok ' });
  assert.deepEqual(e.habits, { alcohol: 2, sunlight: true });
  assert.equal(e.note, 'ok');
  assert.throws(() => parseJournal({ date: TODAY, habits: { jetpack: true } }), /Unknown habit/);
  assert.throws(() => parseJournal({ date: TODAY, habits: { alcohol: -1 } }));
  assert.throws(() => parseJournal({ date: TODAY, habits: { sunlight: 'yes' } }));
  assert.throws(() => parseJournal({ date: 'x' }));
  assert.throws(() => parseJournal({ date: TODAY, mood: 9 }));
});

test('habit effects compare the next morning and need enough days on each side', () => {
  const entries = [];
  const daily = {};
  for (let i = 1; i <= 16; i++) {
    const date = day(i + 1);
    const drank = i % 2 === 0;
    entries.push({ date, habits: drank ? { alcohol: 2 } : {} });
    daily[iso(dayNum(date) + 1)] = { sleep_s: dv((drank ? 6 : 7.5) * 3600), resting_hr: dv(drank ? 58 : 52) };
  }
  const out = habitEffects(entries, daily);
  const alcohol = out.find((x) => x.key === 'alcohol');
  assert.ok(Math.abs(alcohol.sleep.diff + 5400) < 1);
  assert.equal(alcohol.resting_hr.diff, 6);
  assert.equal(out.find((x) => x.key === 'travel'), undefined, 'a habit never logged says nothing');
  assert.equal(habitEffects(entries.slice(0, 5), daily).length, 0);
});

test('blood pressure is checked and banded', () => {
  assert.equal(bpBand(118, 76).key, 'normal');
  assert.equal(bpBand(124, 78).key, 'elevated');
  assert.equal(bpBand(134, 78).key, 'stage1');
  assert.equal(bpBand(118, 84).key, 'stage1');
  assert.equal(bpBand(150, 80).key, 'stage2');
  assert.equal(bpBand(185, 100).key, 'crisis');
  assert.deepEqual(parseBp({ date: TODAY, time: '07:30', systolic: 120, diastolic: 80, pulse: 60 }).pulse, 60);
  assert.throws(() => parseBp({ date: TODAY, systolic: 80, diastolic: 120 }), /larger/);
  assert.throws(() => parseBp({ date: TODAY, systolic: 120.5, diastolic: 80 }));
  assert.throws(() => parseBp({ date: TODAY, time: '25:00', systolic: 120, diastolic: 80 }));
});

test('lab results parse singly and pasted, rejecting bad rows', () => {
  assert.equal(parseLab({ date: TODAY, name: 'LDL', value: '98,5', unit: 'mg/dL', high: 100 }).value, 98.5);
  assert.throws(() => parseLab({ date: TODAY, name: '', value: 1 }));
  assert.throws(() => parseLab({ date: TODAY, name: 'X', value: 'abc' }));
  assert.throws(() => parseLab({ date: TODAY, name: 'X', value: 1, low: 5, high: 2 }));
  const r = parseLabCsv('date,test,result,unit,low,high\n2026-01-05,Ferritin,48,ng/mL,30,300\n2026-02-30x,Bad,1\n2026-03-01\tVitamin D\t22\tng/mL\t30\t100');
  assert.equal(r.rows.length, 2);
  assert.equal(r.rejected.length, 1);
  assert.match(r.rejected[0], /Row 3/);
});

test('cycle days become starts, a usual length and a forecast', () => {
  const days = [];
  for (const start of ['2026-08-01', '2026-08-29', '2026-09-26', '2026-10-24']) for (let i = 0; i < 5; i++) days.push(iso(dayNum(start) + i));
  const c = cycleSummary(days, '2026-11-02');
  assert.equal(c.starts.length, 4);
  assert.equal(c.avgCycle, 28);
  assert.equal(c.avgPeriod, 5);
  assert.equal(c.next, '2026-11-21');
  assert.equal(c.day, 10);
  assert.equal(cycleSummary(days.slice(0, 5), '2026-08-03').avgCycle, null, 'one cycle is not enough');
});

// ---- the routes, with the user's own data only ----
function setup(dailyFn = () => ({})) {
  const db = openDb(':memory:');
  for (const id of [1, 2]) db.prepare("INSERT INTO users (id, iss, sub, created_at) VALUES (?, 't', ?, 0)").run(id, `u${id}`);
  db.prepare("INSERT INTO activities (id, user_id, start_utc, end_utc, local_date, sport, updated_at) VALUES (10, 1, 1, 2, '2026-12-06', 'run', 0), (20, 2, 1, 2, '2026-12-06', 'run', 0)").run();
  const w = createWellbeing({ db });
  const call = async (user, method, path, body) => {
    const url = new URL(path, 'http://x');
    const req = Object.assign(Readable.from(body === undefined ? [] : [Buffer.from(JSON.stringify(body))]), { method, headers: { 'content-type': 'application/json' }, url: path });
    let out = null;
    const send = (res, status, data) => { out = { status, data }; };
    const session = { userId: user };
    const handled = await w.route(req, {}, url, { send, requireSession: () => session, mutating: () => session, todayOf: () => TODAY, daily: dailyFn });
    return handled ? out : null;
  };
  return { db, w, call };
}

test('routes keep each person’s entries apart and check ownership', async () => {
  const { call, w } = setup();
  assert.equal(await call(1, 'GET', '/api/other'), null);
  assert.equal((await call(1, 'PUT', '/api/journal', { date: TODAY, habits: { sunlight: true }, mood: 5, note: 'good' })).status, 200);
  assert.deepEqual((await call(1, 'GET', '/api/journal')).data.today.habits, { sunlight: true });
  assert.equal((await call(2, 'GET', '/api/journal')).data.today.mood, null);
  assert.equal(w.journalDay(2, TODAY), null);
  // emptying an entry removes it
  await call(1, 'PUT', '/api/journal', { date: TODAY, habits: {}, mood: null, note: '' });
  assert.equal(w.journalDay(1, TODAY), null);

  assert.equal((await call(1, 'PUT', '/api/reflections/10', { feel: 4, note: 'legs light' })).status, 200);
  await assert.rejects(() => call(1, 'PUT', '/api/reflections/20', { feel: 4 }), /Not found/);
  await assert.rejects(() => call(1, 'PUT', '/api/reflections/10', { feel: 9 }), /1 to 5/);
  assert.equal((await call(1, 'GET', '/api/reflections/10')).data.feel, 4);
  assert.equal(w.reflectionsOn(2, '2026-12-06').length, 0);

  const bp = await call(1, 'POST', '/api/bp', { date: TODAY, systolic: 132, diastolic: 84 });
  assert.equal(bp.data.band.key, 'stage1');
  assert.equal((await call(2, 'GET', '/api/bp')).data.readings.length, 0);
  const id = (await call(1, 'GET', '/api/bp')).data.readings[0].id;
  await call(2, 'DELETE', `/api/bp/${id}`);
  assert.equal((await call(1, 'GET', '/api/bp')).data.readings.length, 1, 'someone else cannot delete it');
  await call(1, 'DELETE', `/api/bp/${id}`);
  assert.equal((await call(1, 'GET', '/api/bp')).data.readings.length, 0);

  assert.equal(w.addBpMany(1, [{ date: TODAY, time: '07:00', systolic: 120, diastolic: 80, pulse: null }]), 1);
  assert.equal(w.addBpMany(1, [{ date: TODAY, time: '07:00', systolic: 120, diastolic: 80, pulse: null }]), 0, 'the same reading is kept once');

  const imp = await call(1, 'POST', '/api/labs/import', { text: '2026-01-01,LDL,120,mg/dL,0,100\n2026-06-01,LDL,95,mg/dL,0,100' });
  assert.equal(imp.data.added, 2);
  const tests = (await call(1, 'GET', '/api/labs')).data.tests;
  assert.equal(tests[0].latest.flag, 'ok');
  assert.equal(tests[0].change, -25);
  assert.equal(tests[0].results[0].flag, 'high');
  assert.equal((await call(2, 'GET', '/api/labs')).data.tests.length, 0);

  await call(1, 'PUT', '/api/cycle', { add: ['2026-11-01', '2026-11-02'], remove: [] });
  assert.equal((await call(1, 'GET', '/api/cycle')).data.last, '2026-11-01');
  assert.equal((await call(2, 'GET', '/api/cycle')).data.last, null);
  await assert.rejects(() => call(1, 'PUT', '/api/cycle', { add: ['nope'] }));
});

test('strain is a number even when the heart rate maximum is not a plain number', () => {
  const acts = [{ local_date: '2026-12-07', duration_s: 3600, avg_hr: 150 }];
  assert.ok(Number.isFinite(strainOn(acts, '2026-12-07', { value: 190 }).value), 'an object is ignored, not turned into NaN');
  assert.ok(strainOn(acts, '2026-12-07', 190).value > 0);
});

test('age is exact from a birthday and a year difference from just a year', () => {
  assert.equal(ageOn('2026-12-07', { birthday: '1990-12-07' }), 36, 'on the birthday');
  assert.equal(ageOn('2026-12-06', { birthday: '1990-12-07' }), 35, 'the day before');
  assert.equal(ageOn('2026-12-07', { birthYear: 1990 }), 36);
  assert.equal(ageOn('2026-12-07', { birthday: '2020-01-01' }), null, 'too young');
  assert.equal(ageOn('2026-12-07', {}), null);
});


test('body age allows for sex, and counts weight only with a height', () => {
  const daily = {};
  for (let i = 0; i < 30; i++) daily[iso(dayNum(TODAY) - i)] = { resting_hr: dv(65), sleep_s: dv(8 * 3600), steps: dv(8000), vo2max: dv(38) };
  daily[iso(dayNum(TODAY) - 1)].weight_kg = dv(70);
  const acts = [{ local_date: TODAY, duration_s: 3600 }];
  const base = { birthday: '1990-01-01', daily, activities: acts, today: TODAY };
  const plain = biologicalAge(base);
  const female = biologicalAge({ ...base, sex: 'female' });
  assert.ok(female.delta < plain.delta, 'the same readings look better against women\'s norms');
  assert.equal(plain.parts.find((p) => p.key === 'bmi'), undefined);
  const withHeight = biologicalAge({ ...base, heightCm: 178 }); // 70 kg at 178 cm is a BMI of 22
  assert.equal(withHeight.parts.find((p) => p.key === 'bmi').years, -0.5);
  assert.equal(biologicalAge({ ...base, heightCm: 150 }).parts.find((p) => p.key === 'bmi').years, 2);
});

test('body age reports the most it can reach and what is not counted yet', () => {
  const daily = {};
  for (let i = 0; i < 30; i++) daily[iso(dayNum(TODAY) - i)] = { resting_hr: dv(62), sleep_s: dv(6.5 * 3600), steps: dv(6000) };
  const r = biologicalAge({ birthday: '1990-01-01', daily, activities: [{ local_date: TODAY, duration_s: 3600 }], today: TODAY });
  const best = r.parts.reduce((s, p) => s + p.best, 0);
  assert.equal(r.bestDelta, Math.round(best * 10) / 10);
  assert.equal(r.best, Math.round((r.age + r.bestDelta) * 10) / 10);
  assert.ok(r.best < r.bioAge);
  assert.equal(r.parts.find((p) => p.key === 'resting_hr').target, 46);
  assert.deepEqual(r.missing.sort(), ['bmi', 'vo2max']);
});

test('score history gives one entry per day, from what was known that day', () => {
  const daily = {};
  for (let i = 0; i < 40; i++) daily[day(i)] = { sleep_s: dv(7 * 3600 + (i % 3) * 600), resting_hr: dv(52), hrv_rmssd: dv(60) };
  const out = scoreHistory({ activities: [{ local_date: day(1), duration_s: 3600 }], daily, today: TODAY, maxHr: null, days: 10 });
  assert.equal(out.length, 10);
  assert.equal(out[9].date, TODAY);
  assert.equal(out[0].date, day(9));
  assert.ok(out[9].recovery > 0 && out[9].sleep > 0 && out[9].energy > 0);
  assert.ok(out.find((d) => d.date === day(1)).strain > 3);
  assert.equal(out[9].strain, 0);
  const recovery = dailyScores({ activities: [], daily, today: TODAY, maxHr: null, settings: {} }).recovery;
  assert.ok(Array.isArray(recovery.parts) && recovery.parts.length >= 3);
});

test('the journal ticks habits it can see in your data, and remembers when you untick one', async () => {
  assert.deepEqual(detectHabits([{ sport: 'yoga', name: 'Evening flow', duration_s: 1500 }, { sport: 'run', local_time: '07:10', sport_raw: 'running' }], 62),
    { stretching: 'Evening flow, 25 min', sunlight: 'Outdoor run at 07:10', stressful_day: 'Watch stress averaged 62' });
  assert.deepEqual(detectHabits([{ sport: 'run', local_time: '07:10', sport_raw: 'treadmill_running' }, { sport: 'ride', local_time: '17:30' }], 40), {}, 'indoor, late or calm days tick nothing');
  const { db, call } = setup(() => ({ [TODAY]: { stress: { value: 58 } } }));
  db.prepare("INSERT INTO activities (id, user_id, start_utc, end_utc, local_date, local_time, sport, name, duration_s, updated_at) VALUES (30, 1, 3, 4, ?, '06:45', 'run', 'Morning run', 1800, 0), (31, 1, 5, 6, ?, '19:00', 'yoga', 'Yoga', 1200, 0)").run(TODAY, TODAY);
  const first = (await call(1, 'GET', '/api/journal')).data.today;
  assert.deepEqual(Object.keys(first.auto).sort(), ['stressful_day', 'stretching', 'sunlight']);
  assert.equal(first.habits.stretching, true);
  assert.equal((await call(2, 'GET', '/api/journal')).data.today.auto.stretching, undefined, 'only your own data is used');
  // Unticking one and saving keeps it off; the other two stay ticked.
  assert.equal((await call(1, 'PUT', '/api/journal', { date: TODAY, habits: { sunlight: true, stretching: true }, mood: null, note: '', off: ['stressful_day', 'alcohol'] })).status, 200);
  const after = (await call(1, 'GET', '/api/journal')).data.today;
  assert.deepEqual(Object.keys(after.auto).sort(), ['stretching', 'sunlight']);
  assert.equal(after.habits.stressful_day, undefined);
  assert.deepEqual((await call(1, 'GET', `/api/journal/day?date=${TODAY}`)).data.habits, { sunlight: true, stretching: true });
});

test('logged habits nudge Recovery, Sleep and Strain a little, each on its own line and with a cap', () => {
  assert.equal(recoveryNudge({}), null);
  assert.equal(recoveryNudge({ water: 3 }), null, 'a few cups of water counts for nothing');
  // Being ill, nicotine and high soreness pull Recovery down; a hot or noisy room pulls Sleep down; the rest only feed the patterns.
  assert.equal(recoveryNudge({ ill: true }).points, -3);
  assert.equal(sleepNudge({ ill: true, room_disturbed: true }).points, -5);
  assert.equal(recoveryNudge({ soreness: 3 }), null, 'mild soreness counts for nothing');
  assert.equal(recoveryNudge({ soreness: 4 }).points, -1);
  assert.equal(recoveryNudge({ nap: true, sauna: true, headache: true, supplements: true }), null, 'habits with no evidence-backed nudge stay out of the scores');
  assert.deepEqual(recoveryNudge({ alcohol: 2, late_caffeine: true, sunlight: true }).points, -3.5);
  assert.equal(recoveryNudge({ alcohol: 9, late_caffeine: true, late_meal: true, screens_late: true, stressful_day: true, travel: true }).points, -6, 'capped at 6');
  assert.equal(sleepNudge({ alcohol: 5, late_caffeine: true, screens_late: true }).points, -10, 'capped at 10');
  assert.equal(strainNudge({ stressful_day: true, travel: true }).points, 0.8);
  // Recovery: same readings, the evening before changes only the Journal line.
  const daily = {};
  for (let i = 0; i <= 30; i++) daily[day(i)] = { sleep_s: dv(7 * 3600), resting_hr: dv(55), hrv_rmssd: dv(60) };
  const plain = readiness([], daily, TODAY);
  const drank = readiness([], daily, TODAY, { alcohol: 2 });
  assert.equal(plain.parts.some((p) => p.key === 'journal'), false);
  assert.equal(drank.score, plain.score - 3);
  assert.deepEqual(drank.parts.find((p) => p.key === 'journal').notes, [{ key: 'alcohol', label: 'Alcohol 2', points: -3 }]);
  // Sleep and Strain, and the day-before rule in dailyScores / scoreHistory.
  const settings = { sleepGoalH: 7 };
  const base = dailyScores({ activities: [], daily, today: TODAY, maxHr: null, settings });
  const withJournal = dailyScores({ activities: [], daily, today: TODAY, maxHr: null, settings, journal: { [day(1)]: { alcohol: 1, stressful_day: true }, [TODAY]: { stressful_day: true } } });
  assert.equal(withJournal.sleep.score, base.sleep.score - 5, 'yesterday’s alcohol and stress cost sleep points');
  assert.equal(withJournal.recovery.score, Math.round(base.recovery.score - 3.5));
  assert.equal(withJournal.strain.value, 0.5, 'a stressful day today adds to strain');
  assert.equal(base.strain.value, 0);
  assert.equal(withJournal.sleep.journal.notes.length, 2);
  const noToday = dailyScores({ activities: [], daily, today: TODAY, maxHr: null, settings, journal: { [TODAY]: { alcohol: 3 } } });
  assert.equal(noToday.sleep.score, base.sleep.score, 'habits logged today only count tomorrow morning');
  assert.equal(noToday.recovery.score, base.recovery.score);
  const hist = scoreHistory({ activities: [], daily, today: TODAY, days: 3, journal: { [day(2)]: { alcohol: 2 } } });
  assert.equal(hist[1].sleep, scoreHistory({ activities: [], daily, today: TODAY, days: 3 })[1].sleep - 6, 'the morning after is the one that moves');
});

test('load cards compare this week with the four before it, with training status names', () => {
  assert.equal(statusFor(10, 10), 'Productive');
  assert.equal(statusFor(9, 10), 'Maintaining');
  assert.equal(statusFor(7, 10), 'Recovery');
  assert.equal(statusFor(4, 10), 'Detraining');
  assert.equal(statusFor(14, 10), 'Strained');
  assert.equal(statusFor(20, 10), 'Overreaching');
  assert.equal(statusFor(5, 0), null);
  const day = (n) => new Date(Date.UTC(2026, 11, 8) - n * 86400000).toISOString().slice(0, 10);
  const acts = [0, 1, 8, 9, 15, 16, 22, 23, 29, 30].map((n) => ({ local_date: day(n), duration_s: 3600, sport: 'running' }));
  const c = loadCards(acts, [], '2026-12-08');
  assert.equal(c.cardio.value, 120, 'two one-hour sessions is 120 minutes of load without a heart rate');
  assert.equal(c.cardio.usual, 120);
  assert.equal(c.cardio.status, 'Productive');
  assert.deepEqual([c.cardio.low, c.cardio.high], [96, 156], 'optimal is 80% to 130% of a usual week');
  assert.ok(c.cardio.max >= c.cardio.high);
  assert.equal(loadCards(acts.slice(0, 4), [], '2026-12-08').cardio.status, null, 'not enough history for a usual week');
  assert.equal(c.muscular.status, null, 'no strength sessions, no muscular card');
  const lifts = [0, 8, 15].map((n) => ({ date: day(n), sets: [{ exercise: 'Bench press', sets: 3, reps: 10 }] }));
  assert.equal(loadCards([], lifts, '2026-12-08').muscular.value, 30, 'three sets of ten reps');
});

test('with no sleep goal set, every part uses the same 7.5 hours', async () => {
  const { dayMeasures } = await import('../server/day-measures.js');
  const { RING_OPTIONS } = await import('../server/rings.js');
  const { SLEEP_GOAL_H } = await import('../server/streaks.js');
  assert.equal(SLEEP_GOAL_H, 7.5);
  const daily = { '2026-12-06': { sleep_s: { value: 7.25 * 3600 } } };
  const m = dayMeasures({ date: '2026-12-06', acts: [], daily, settings: {}, zone2Seconds: null }).find((x) => x.key === 'sleep');
  assert.equal(m.target, 7.5);
  assert.equal(m.met, false, '7 h 15 m is short of the goal');
  assert.equal(sleepScore(daily, '2026-12-06').goalH, 7.5);
  assert.equal(dailyScores({ activities: [], daily, today: '2026-12-06', maxHr: null, settings: {} }).sleep.goalH, 7.5);
  assert.equal(RING_OPTIONS.sleep.def, 7.5);
});

test('strain scales to your usual busy day and falls back to the fixed curve on a new account', async () => {
  const { usualLoad, strainScale, coachLine } = await import('../server/scores.js');
  const hour = (date) => ({ local_date: date, duration_s: 3600 });
  const two = (date) => ({ local_date: date, duration_s: 7200 });
  const hist = (mk) => [1, 2, 3, 4, 5, 6].map((n) => mk(day(n * 2)));
  const base = strainOn([hour(TODAY)], TODAY, 190);
  assert.equal(base.personal, false, 'under 3 busy days: fixed curve');
  const hourly = strainOn([...hist(hour), hour(TODAY)], TODAY, 190);
  assert.equal(hourly.value, base.value, 'an hour is a usual day, so the same as the fixed curve');
  const heavy = strainOn([...hist(two), two(TODAY)], TODAY, 190);
  assert.equal(heavy.personal, true);
  assert.ok(Math.abs(heavy.value - 4.9) < 0.2, `a usual day scores about 5, got ${heavy.value}`);
  assert.ok(strainOn([...hist(two), hour(TODAY)], TODAY, 190).value < base.value, 'an hour is easy for a two-hour runner');
  assert.equal(usualLoad([hour(TODAY)], TODAY, 190), null, 'the day itself is not in its own baseline');
  assert.equal(strainScale(null), 90);
  assert.equal(strainScale(1000), 180);
  assert.equal(strainScale(5), 45);
  // Later training does not change an earlier day's score.
  const earlier = strainOn([...hist(hour), hour(TODAY)], day(0), 190).value;
  assert.equal(strainOn([...hist(hour), hour(TODAY), two(iso(dayNum(TODAY) + 1))], day(0), 190).value, earlier);
  // coach line
  const target = { low: 7, high: 10 };
  assert.match(coachLine({ recovery: {}, hardDay: { level: 'good' }, target, ready: { readyAt: 0 }, sleep: null, strain: 0, now: 0 }).text, /Good day for a hard session/);
  assert.equal(coachLine({ recovery: {}, hardDay: { level: 'low' }, target: { low: 0, high: 3 }, ready: null, sleep: null, strain: 0 }).tone, 'low');
  assert.match(coachLine({ ill: true }).text, /ill/);
  assert.match(coachLine({ recovery: {}, hardDay: { level: 'good' }, target: { low: 4, high: 7 }, ready: null, sleep: null, strain: 8 }).text, /past today/);
  assert.equal(coachLine({ recovery: null, hardDay: null, target: null }), null);
});
