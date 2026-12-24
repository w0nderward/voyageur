import test from 'node:test';
import assert from 'node:assert/strict';
import { trainingPlan } from '../server/plan.js';
import { editPlan } from '../server/plan-edit.js';
import { parseRaces, stampRaces } from '../server/progress.js';
import { planEvents, calendarFeed } from '../server/phone.js';
import { dayNum, iso } from '../server/streaks.js';

const today = '2026-12-07'; // a Monday
const base = { name: 'Spring half', date: '2027-03-14', distance_m: 21097, goal_s: 7200, level: 'intermediate' };
const runs = Array.from({ length: 12 }, (_, i) => ({ sport: 'run', local_date: iso(dayNum(today) - 1 - i * 2), distance_m: 7000, duration_s: 2400, indoor: 0 }));
const sessions = (p) => p.weeks.flatMap((w) => w.days).filter((d) => d.type !== 'rest');

test('the plan starts on the chosen day, uses the chosen weekdays and stays put as new runs arrive', () => {
  const race = { ...base, start: '2026-12-14', built: today, run_days: [1, 3, 5, 6], long_day: 6 };
  const p = trainingPlan(race, runs, today);
  assert.equal(p.start, '2026-12-14');
  assert.ok(sessions(p).every((d) => d.date >= '2026-12-14'));
  const week = p.weeks[1].days;
  assert.deepEqual(week.filter((d) => d.type !== 'rest').map((d) => d.date.slice(8)), ['22', '24', '26', '27'].map((x) => x), 'only the chosen days run');
  assert.equal(week.find((d) => d.type === 'long').date, '2026-12-27');
  const later = trainingPlan(race, [...runs, { sport: 'run', local_date: '2026-12-12', distance_m: 30000, duration_s: 9000 }], '2026-12-13');
  assert.deepEqual(later.weeks.map((w) => w.volume_m), p.weeks.map((w) => w.volume_m), 'new runs do not change a built plan');
  assert.equal(p.weeks.length, later.weeks.length);
});

test('runs are matched to sessions once, a moved run counts, and a missed one is missed', () => {
  const race = { ...base, start: '2026-12-07', built: today, run_days: [0, 2, 4, 6], long_day: 6 };
  const plan = trainingPlan(race, [], today);
  const first = sessions(plan)[0];
  const ran = (date, m) => ({ sport: 'run', local_date: date, distance_m: m, duration_s: m / 3 });
  const week = sessions(plan).filter((d) => d.date < '2026-12-14');
  const acts = [ran(week[0].date, week[0].distance_m), ran('2026-12-12', week[1].distance_m)];
  const done = trainingPlan(race, acts, '2026-12-13');
  const s = sessions(done).filter((d) => d.date < '2026-12-14');
  assert.equal(s[0].status, 'done');
  assert.equal(s[1].status, 'moved');
  assert.equal(s[2].status, 'missed');
  assert.equal(first.status, 'today');
  const short = trainingPlan(race, [ran(week[0].date, week[0].distance_m * 0.4)], '2026-12-13');
  assert.equal(sessions(short)[0].status, 'short');
});

test('moves, skips and edited distances change the plan and the calendar', () => {
  const race = { ...base, start: '2026-12-07', built: today, run_days: [0, 2, 4, 6], long_day: 6 };
  const plan = trainingPlan(race, [], today);
  const [a, b] = sessions(plan);
  const moved = trainingPlan({ ...race, moves: { [a.orig]: '2026-12-10' }, skips: [b.orig], edits: { [sessions(plan)[2].orig]: 9000 } }, [], today);
  assert.ok(sessions(moved).some((d) => d.orig === a.orig && d.date === '2026-12-10' && d.moved));
  assert.ok(moved.weeks[0].days.find((d) => d.orig === b.orig).skipped);
  assert.equal(sessions(moved).find((d) => d.orig === sessions(plan)[2].orig).distance_m, 9000);
  const two = trainingPlan({ ...race, moves: { [a.orig]: b.date } }, [], today);
  assert.ok(two.weeks[0].days.filter((d) => d.date === b.date && d.type !== 'rest').every((d) => d.warn));
  const text = calendarFeed(planEvents(1, race, moved, today), '20261207T000000Z');
  assert.ok(text.includes(`UID:run-1-${race.date}-${race.distance_m}-${a.orig}@voyageur`) && text.includes('DTSTART;VALUE=DATE:20261210'));
  assert.ok(!text.includes(`-${b.orig}@voyageur`), 'a skipped session leaves the calendar');
});

test('rebuilding keeps the past, clears later changes and checks its input', () => {
  const stamped = stampRaces([{ ...base }], today);
  assert.ok(stamped.changed && stamped.races[0].start === today && stamped.races[0].built === today);
  const [race] = parseRaces([{ ...stamped.races[0], run_days: [0, 2, 4, 6], long_day: 6 }]);
  const acts = { activities: runs, today: '2026-12-21', units: 'km' };
  const out = editPlan({ ...race, moves: { '2026-12-27': '2026-12-26' } }, { set: { start: '2026-12-28', level: 'advanced' } }, acts);
  assert.equal(out.race.start, '2026-12-28');
  assert.deepEqual(out.race.moves, {});
  assert.ok(out.race.kept.length && out.race.kept.every((k) => k.date < '2026-12-28'));
  assert.ok(out.race.kept.some((k) => k.date === '2026-12-26'), 'the moved workout is kept where it was moved');
  const p = trainingPlan(out.race, runs, '2026-12-21');
  assert.ok(p.weeks.some((w) => w.start === '2026-12-14') && p.level === 'advanced1');
  assert.ok(sessions(p).some((d) => d.date === '2026-12-26'));
  const all = editPlan(out.race, { rebuild: 'all', set: { start: '2026-12-28' } }, acts);
  assert.deepEqual(all.race.kept, []);
  assert.ok(out.before.weeks && out.after.weeks);
  assert.throws(() => editPlan(race, { set: { start: '2026-12-01' } }, acts), /today/);
  assert.throws(() => editPlan(race, { set: { start: '2027-03-12' } }, acts), /week of the race|least a week/);
  assert.throws(() => parseRaces([{ ...race, run_days: [0, 1] }]), /3 to 6/);
  assert.throws(() => parseRaces([{ ...race, run_days: [0, 1, 2], long_day: 6 }]), /long run/);
  assert.throws(() => parseRaces([{ ...race, moves: { '2026-12-10': 'x' } }]), /moved/);
  assert.throws(() => parseRaces([{ ...race, moves: { __proto__: '2026-12-10', 'x': 1 } }]), /moved/);
  assert.throws(() => editPlan(race, { set: { moves: { '2026-12-10': '2026-12-01' } } }, acts), /today or later/);
});

test('a move whose day has passed does not block later edits', () => {
  const [race] = parseRaces([{ ...base, start: '2026-12-07', built: today, run_days: [0, 2, 4, 6], long_day: 6, moves: { '2026-12-10': '2026-12-11' } }]);
  const acts = { activities: [], today: '2026-12-21', units: 'km' };
  const noted = editPlan(race, { set: { notes: { '2026-12-24': 'Easy' } } }, acts);
  assert.deepEqual(noted.race.moves, { '2026-12-10': '2026-12-11' });
  const more = editPlan(race, { set: { moves: { '2026-12-10': '2026-12-11', '2026-12-24': '2026-12-23' } } }, acts);
  assert.equal(more.race.moves['2026-12-24'], '2026-12-23');
  assert.throws(() => editPlan(race, { set: { moves: { '2026-12-10': '2026-12-12' } } }, acts), /today or later/, 'changing an old move to another past day is still refused');
});

test('on race day the plan is still there, with the race as today and markable as done', () => {
  const [race] = parseRaces([{ ...base, start: '2026-12-07', built: today, run_days: [0, 2, 4, 6], long_day: 6 }]);
  const plan = trainingPlan(race, [], race.date);
  assert.ok(plan, 'the plan is kept on race day');
  const day = sessions(plan).find((d) => d.date === race.date);
  assert.equal(day.type, 'race');
  assert.equal(day.status, 'today');
  const out = editPlan(race, { set: { marks: [race.date] } }, { activities: [], today: race.date, units: 'km' });
  assert.deepEqual(out.race.marks, [race.date]);
  assert.ok(sessions(trainingPlan(out.race, [], race.date)).find((d) => d.date === race.date).marked);
  assert.equal(trainingPlan(race, [], iso(dayNum(race.date) + 1)), null, 'the day after, it is gone');
});

test('a plan starts on the chosen day even when the race is far away', () => {
  const far = { ...base, date: '2027-06-06', start: '2026-12-07', built: today, run_days: [0, 2, 4, 6], long_day: 6 };
  const p = trainingPlan(far, runs, today);
  assert.equal(p.start, '2026-12-07');
  assert.equal(p.weeks[0].start, '2026-12-07');
  assert.ok(sessions(p).some((d) => d.date < '2026-12-21'));
});

test('a note on a workout is kept, shown, sent to the calendar and checked', () => {
  const race = { ...base, start: '2026-12-07', built: today, run_days: [0, 2, 4, 6], long_day: 6 };
  const first = sessions(trainingPlan(race, [], today))[0];
  const noted = { ...race, notes: { [first.orig]: '  Hilly route\n with Sam ' } };
  const [checked] = parseRaces([noted]);
  assert.equal(checked.notes[first.orig], 'Hilly route  with Sam', 'trimmed, with no line breaks');
  const plan = trainingPlan(checked, [], today);
  assert.equal(sessions(plan)[0].note, 'Hilly route  with Sam');
  assert.equal(sessions(plan)[1].note, '');
  const feed = calendarFeed(planEvents(1, checked, plan, today), 0);
  assert.match(feed, /Note: Hilly route/);
  assert.throws(() => parseRaces([{ ...race, notes: { [first.orig]: 'x'.repeat(161) } }]));
  assert.throws(() => parseRaces([{ ...race, notes: { [first.orig]: '   ' } }]));
  assert.throws(() => parseRaces([{ ...race, notes: { 'not-a-date': 'hi' } }]));
  const edited = editPlan(checked, { set: { notes: {} } }, { activities: [], today, units: 'mi' });
  assert.deepEqual(edited.race.notes, {});
});

test('missed workouts get catch-up advice, and time off is not counted as missed', () => {
  const later = '2026-12-14';
  const race = { ...base, start: '2026-12-07', built: today, run_days: [0, 2, 4, 6], long_day: 6 };
  const p = trainingPlan(race, [], later);
  const cu = p.catchUp;
  assert.ok(cu.suggestions.length >= 3, 'a week with no runs leaves several missed workouts');
  assert.ok(cu.suggestions.filter((x) => x.type === 'easy').every((x) => x.action === 'skip'), 'easy runs are skipped, not made up');
  assert.ok(cu.rebuild && cu.rebuild.missed >= 3, 'a bad week suggests rebuilding');
  const off = trainingPlan(race, [], later, { timeOff: [{ from: '2026-12-07', to: '2026-12-13', kind: 'illness' }] });
  assert.ok(sessions(off).filter((d) => d.date < later).every((d) => d.status === 'off'));
  assert.equal(off.catchUp.suggestions.length, 0);
  assert.equal(off.catchUp.rebuild, null);
  assert.equal(off.catchUp.easeBack.kind, 'illness');
  assert.equal(off.catchUp.easeBack.away, 7);
});

test('weeks are labelled base, build, peak, cutback, taper and race week', () => {
  const p = trainingPlan({ ...base, start: '2026-12-07', built: today, run_days: [0, 2, 4, 6], long_day: 6 }, runs, today);
  const labels = p.weeks.map((w) => w.label);
  assert.ok(labels.includes('Base') && labels.includes('Peak') && labels.includes('Cutback week') && labels.includes('Taper'));
  assert.equal(labels.at(-1), 'Race week');
  assert.equal(labels.filter((l) => l === 'Peak').length, 1);
});

test('a break after a strong stretch starts gently and rebuilds faster than a newcomer', () => {
  const strong = Array.from({ length: 80 }, (_, i) => ({ sport: 'run', local_date: iso(dayNum(today) - 40 - i * 2), distance_m: 10000, duration_s: 3000, indoor: 0 }));
  const race = { ...base, level: 'auto', start: today, built: today, run_days: [0, 2, 4, 6], long_day: 6 };
  const back = trainingPlan(race, strong, today);
  const none = trainingPlan(race, [], today);
  const a = back.assessment;
  assert.equal(a.layoff, true);
  assert.equal(a.weekly_km, 0);
  assert.ok(a.peak_weekly_km > 30 && a.weekly_year > 15);
  assert.ok(back.weeks[0].volume_m > none.weeks[0].volume_m, 'starts higher than with no history');
  assert.ok(back.weeks[0].volume_m < a.peak_weekly_km * 1000 * 0.7, 'but well below the best weeks');
  assert.equal(trainingPlan(race, runs, today).assessment.layoff, false);
});

test('B races, tune-ups, race-day splits and shoe warnings', () => {
  const race = { ...base, level: 'intermediate1', start: today, built: today, run_days: [0, 2, 4, 6], long_day: 6 };
  const tenK = { name: 'Valentine 10K', date: '2027-02-14', distance_m: 10000, priority: 'B' };
  const p = trainingPlan(race, runs, today, { others: [{ ...race, priority: 'A' }, tenK] });
  const b = sessions(p).find((d) => d.b_race);
  assert.equal(b.date, '2027-02-14');
  assert.equal(b.title, 'B race: Valentine 10K');
  assert.ok(!sessions(p).some((d) => d.date === '2027-02-13'), 'the day before is kept free');
  // Tune-ups are offered for a half marathon, with the matching target time.
  assert.deepEqual(p.tuneUps.map((x) => x.label), ['5K', '10K']);
  assert.ok(p.tuneUps[1].planned, 'the 10K is already in the plan as a B race');
  assert.ok(p.tuneUps[0].target_s > 1000 && p.tuneUps[0].target_s < 1800);
  const tuned = trainingPlan(race, [...runs, { sport: 'run', local_date: p.tuneUps[0].date, distance_m: 5000, duration_s: 1500, indoor: 0 }], p.tuneUps[0].date);
  assert.ok(tuned, 'plan still builds after a tune-up');
  // Race day splits follow the goal time, in miles by default.
  const rp = p.racePlan;
  assert.equal(rp.unit, 'mi');
  assert.equal(rp.marks.length, 14); // 13 miles and the last bit
  assert.equal(rp.marks[12].even_s, Math.round(7200 / (21097 / 1609.344) * 13));
  assert.ok(rp.marks[5].negative_s > rp.marks[5].even_s - 120 && rp.marks[12].negative_s <= 7200);
  assert.equal(rp.fuel[0].minutes, 40);
  // A pair of shoes near its limit is flagged before the race.
  const shoes = [{ id: 'aaaa1111', name: 'Daily', sport: 'run', from: '2026-01-01', to: null, limit_m: 700_000 }];
  const worn = Array.from({ length: 60 }, (_, i) => ({ sport: 'run', local_date: iso(dayNum(today) - 1 - i), distance_m: 10000, duration_s: 3000, indoor: 0 }));
  const warn = trainingPlan(race, worn, today, { shoes }).shoeWarning;
  assert.equal(warn.name, 'Daily');
  assert.ok(warn.date > today);
  assert.equal(trainingPlan(race, worn, today, { shoes: [{ ...shoes[0], limit_m: 5_000_000 }] }).shoeWarning, null);
});

test('adherence, effort advice, ramp warnings, cross-training days and a finish forecast', () => {
  const later = '2026-12-21';
  const race = { ...base, level: 'intermediate1', start: today, built: today, run_days: [0, 2, 4, 6], long_day: 6, cross_days: [1] };
  const plan0 = trainingPlan(race, [], today);
  const done = sessions(plan0).filter((d) => d.date < later).map((d) => ({ sport: 'run', local_date: d.date, distance_m: d.distance_m, duration_s: d.distance_m / 3, indoor: 0 }));
  const p = trainingPlan({ ...race, effort: Object.fromEntries(sessions(plan0).filter((d) => d.date < later).slice(-3).map((d) => [d.date, 5])) }, done, later);
  assert.equal(p.adherence.percent, 100);
  assert.equal(p.catchUp.effort.kind, 'ease');
  // A Tuesday is a cross-training day, and a ride that day counts.
  const tue = p.weeks[1].days.find((d) => d.date === '2026-12-15');
  assert.equal(tue.title, 'Cross-training');
  const rode = trainingPlan(race, [...done, { sport: 'ride', local_date: '2026-12-15', distance_m: 20000, duration_s: 3600, indoor: 0 }], later);
  assert.equal(rode.weeks[1].days.find((d) => d.date === '2026-12-15').status, 'done');
  assert.equal(trainingPlan(race, [], later).adherence?.percent, 0);
  // A week well above the weeks before it is flagged.
  const steady = Array.from({ length: 28 }, (_, i) => ({ sport: 'run', local_date: iso(dayNum(later) - 7 - i), distance_m: 4000, duration_s: 1500, indoor: 0 }));
  const big = Array.from({ length: 6 }, (_, i) => ({ sport: 'run', local_date: iso(dayNum(later) - i), distance_m: 8000, duration_s: 3000, indoor: 0 }));
  const r = trainingPlan(race, [...steady, ...big], later).catchUp.ramp;
  assert.ok(r && r.percent > 30);
  assert.ok(p.forecast === null || p.forecast.time_s > 0);
  assert.throws(() => parseRaces([{ ...race, cross_days: [1, 2, 3, 4] }]), /cross-training/);
});

test('days without a run get one full rest, strength away from hard runs, and easy cardio', () => {
  const race = { ...base, level: 'intermediate1', start: today, built: today, run_days: [1, 3, 5, 6], long_day: 6 };
  const week = trainingPlan(race, [], today).weeks[1].days;
  const off = week.filter((d) => d.type === 'rest');
  assert.equal(off.filter((d) => d.extra === 'rest').length, 1);
  assert.equal(off.filter((d) => d.extra === 'strength').length, 1);
  assert.ok(off.some((d) => ['elliptical', 'bike', 'row', 'swim'].includes(d.extra)));
  const lift = week.indexOf(off.find((d) => d.extra === 'strength'));
  assert.ok(!['long', 'tempo', 'intervals', 'race'].includes(week[lift + 1]?.type), 'no lifting the day before a hard run');
  const all = trainingPlan(race, [], today).weeks;
  assert.ok(all.at(-1).days.every((d) => d.extra !== 'strength'), 'no lifting in race week');
  // A choice for one day wins, and a logged session ticks a strength day off.
  const picked = trainingPlan({ ...race, extras: { [off[0].date]: 'swim' } }, [], today).weeks[1].days.find((d) => d.date === off[0].date);
  assert.equal(picked.title, 'Swim');
  const day = off.find((d) => d.extra === 'strength').date;
  assert.equal(trainingPlan(race, [], day, { lifts: [day] }).weeks[1].days.find((d) => d.date === day).status, 'done');
  assert.throws(() => parseRaces([{ ...race, extras: { [day]: 'skydiving' } }]), /days without a run/);
});
