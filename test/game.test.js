import test from 'node:test';
import assert from 'node:assert/strict';
import { xpFor, levelInfo, badgesFor, questsFor, mondayOf } from '../server/game.js';
import { openDb } from '../server/db.js';
import { createJourney } from '../server/journey.js';

const act = (o) => ({ start_utc: Date.parse(`${o.local_date}T07:00:00Z`) / 1000, local_time: '07:00', sport: 'run', duration_s: 1800, distance_m: 5000, ...o });

test('heart rate zones set the XP, and time times intensity is the fallback', () => {
  const easy = { 120: 1800 }; const hard = { 175: 1800 }; // for a maximum of 190
  const a = xpFor(act({ local_date: '2026-12-01' }), { hist: easy, maxHr: 190 });
  const b = xpFor(act({ local_date: '2026-12-01' }), { hist: hard, maxHr: 190 });
  assert.equal(a.method, 'hr'); assert.ok(b.xp > a.xp * 1.8, 'a hard half hour earns far more than an easy one');
  const noHr = xpFor(act({ local_date: '2026-12-01' }));
  assert.deepEqual(noHr, { xp: 75, method: 'time' });
  // Heart rate for only a sliver of the workout is not trusted.
  assert.equal(xpFor(act({ local_date: '2026-12-01' }), { hist: { 150: 200 }, maxHr: 190 }).method, 'time');
  // The person's own effort rating replaces the usual figure for the sport.
  assert.ok(xpFor(act({ local_date: '2026-12-01', effort: 9 })).xp > noHr.xp);
  assert.equal(xpFor(act({ local_date: '2026-12-01', duration_s: 0 })).xp, 0);
  assert.equal(xpFor(act({ local_date: '2026-12-01', duration_s: 20 * 3600 })).xp, 600, 'a very long session is capped at four hours');
});

test('levels get slower and badges are earned on the day that completes them', () => {
  assert.equal(levelInfo(0).level, 1);
  assert.equal(levelInfo(1499).level, 1);
  assert.equal(levelInfo(1500).level, 2);
  assert.equal(levelInfo(48000).level, 5);
  assert.equal(levelInfo(437000).level, 10, 'a very large total is a double-digit level, not the fifties');
  const l = levelInfo(10000);
  assert.deepEqual([l.level, l.from, l.to], [3, 8485, 23383]);
  const acts = [
    act({ local_date: '2026-01-05', distance_m: 5200 }), act({ local_date: '2026-01-06', local_time: '05:30' }),
    act({ local_date: '2026-03-02', sport: 'ride', distance_m: 20000 }), act({ local_date: '2026-03-03' }),
    act({ local_date: '2026-03-04' }), act({ local_date: '2026-03-05' }), act({ local_date: '2026-03-06' }),
  ];
  const by = Object.fromEntries(badgesFor(acts).map((b) => [b.id, b]));
  assert.equal(by.first.earned_at, '2026-01-05');
  assert.equal(by.run5k.earned_at, '2026-01-05');
  assert.equal(by.early.earned_at, '2026-01-06');
  assert.equal(by.run10k.earned_at, null);
  assert.equal(by.week5.earned_at, '2026-03-06', 'five days in one week');
  assert.equal(by.streak7.earned_at, null);
  assert.equal(by.streak7.value, 5);
  assert.equal(by.ten.value, 7);
});

test('weekly quests come from recent habits and rest days never count against anyone', () => {
  assert.equal(mondayOf('2026-12-08'), '2026-12-07');
  assert.equal(mondayOf('2026-12-06'), '2026-11-30');
  const before = [10, 12, 15, 17, 19, 22, 24, 26].map((d) => act({ local_date: `2026-11-${String(d).padStart(2, '0')}`, distance_m: 10000 }));
  const week = [act({ local_date: '2026-12-07', distance_m: 12000, duration_s: 3000 })];
  const q = questsFor([...before, ...week], '2026-12-07');
  assert.equal(q.length, 3);
  assert.equal(q[0].goal, 2, 'two sessions a week lately');
  assert.equal(q[0].value, 1);
  assert.equal(q[1].goal, 20000);
  assert.ok(q[2].goal >= 45);
  const planned = questsFor(week, '2026-12-07', { planned: 4 });
  assert.equal(planned[0].id, 'plan'); assert.equal(planned[0].goal, 4);
  assert.ok(q.every((x) => x.xp === 75));
});

test('the league ranks this week by XP and leaves out what people keep from friends', () => {
  const db = openDb(':memory:');
  db.prepare("INSERT INTO users (id, iss, sub, name, created_at, settings) VALUES (1,'i','a','Ann',0,'{}'), (2,'i','b','Bob',0,'{}'), (3,'i','c','Cy',0,'{\"share\":{\"game\":false}}')").run();
  const add = db.prepare("INSERT INTO activities (user_id, start_utc, end_utc, local_date, local_time, sport, duration_s, distance_m, private, updated_at) VALUES (?,?,?,?, '07:00', 'run', ?, 5000, ?, 0)");
  add.run(1, 1, 2, '2026-12-07', 1800, 0);
  add.run(2, 1, 2, '2026-12-07', 3600, 0);
  add.run(2, 3, 4, '2026-12-08', 6000, 1); // private: nobody else sees it
  add.run(3, 1, 2, '2026-12-07', 9000, 0);
  const friends = { league: () => [{ id: 2, name: 'Bob', username: 'bob', game: true }, { id: 3, name: 'Cy', username: 'cy', game: false }] };
  const j = createJourney({ db, friends });
  const rows = j.league(1, '2026-12-09');
  assert.deepEqual(rows.map((r) => [r.name, r.week_xp]), [['Bob', 150], ['You', 75]], 'Cy hides it; Bob\'s private run is left out');
  const mine = j.own(1, { today: '2026-12-09' });
  const done = mine.quests.items.filter((x) => x.done).length;
  assert.equal(mine.week_xp, 75 + done * 75, 'the workout plus a bonus for each quest finished');
  assert.equal(j.league(1, '2026-12-09').find((r) => r.me).week_xp, mine.week_xp, 'the league shows the same number');
  assert.equal(mine.badges.flatMap((f) => f.tiers).find((b) => b.id === 'first').earned_at, '2026-12-07');
  // Quests done are remembered, so their bonus stays after the week.
  const again = j.own(1, { today: '2026-12-09' });
  assert.equal(again.level.xp, mine.level.xp);
});

test('what is new comes from the changelog, newest first, plain and short', async () => {
  const { parseChangelog, unseen, cmp } = await import('../server/changelog.js');
  const entries = parseChangelog(`# Changelog

## [Unreleased]
- **Not out yet.** Hidden.

## [0.10.1] - 2026-12-09
### Added
- **Journey.** A new tab with [levels](x) and badges. More detail follows here.
  - A nested point that is skipped.
- **Forgot password.** An emailed link.

## [0.10.0] - 2026-12-08
- **Usernames.** Pick one.
`);
  assert.deepEqual(entries.map((e) => e.version), ['0.10.1', '0.10.0']);
  assert.deepEqual(entries[0].items, ['Journey. A new tab with levels and badges.', 'Forgot password. An emailed link.']);
  assert.equal(cmp('0.10.1', '0.9.3') > 0, true);
  assert.deepEqual(unseen(entries, '0.10.0').map((e) => e.version), ['0.10.1']);
  assert.deepEqual(unseen(entries, '0.0.0', 1).map((e) => e.version), ['0.10.1'], 'a first look shows only the latest');
  assert.deepEqual(unseen(entries, '0.10.1'), []);
});

test('badges come in week, month, year and lifetime kinds, and period badges can be earned again', async () => {
  const { allBadges } = await import('../server/badges.js');
  const day = (n) => new Date(Date.UTC(2026, 10, 1 + n)).toISOString().slice(0, 10);
  const acts = Array.from({ length: 38 }, (_, i) => act({ local_date: day(i), xp: 75 })); // 1 Nov to 8 Dec, every day
  const all = allBadges(acts, '2026-12-08');
  assert.ok(all.length > 400, 'hundreds of badges');
  assert.equal(new Set(all.map((b) => b.id)).size, all.length, 'every badge has its own id');
  assert.deepEqual([...new Set(all.map((b) => b.period))].sort(), ['life', 'month', 'week', 'year']);
  const by = Object.fromEntries(all.map((b) => [b.id, b]));
  assert.equal(by['week.days.5'].times, 5, 'five full weeks of five or more days');
  assert.equal(by['week.days.7'].times, 5, 'five whole weeks of seven days');
  assert.equal(by['week.days.7'].now, false, 'this week (from 7 Dec) has two days so far');
  assert.equal(by['week.days.3'].now, false);
  assert.equal(by['month.days.30'].times, 1, 'every day of November');
  assert.equal(by['month.days.15'].now, false, 'December has 8 days so far');
  assert.equal(by['life.streak.30'].earned_at, day(29), 'a 30 day streak is earned on its thirtieth day');
  assert.equal(by['life.streak.60'].earned_at, null);
  assert.equal(by['life.long.run.3'].earned_at, day(0), 'the first 5 km run');
  assert.equal(by['life.workouts.25'].earned_at, day(24));
  assert.equal(by['life.date.xmas'].earned_at, null);
  assert.equal(allBadges([act({ local_date: '2026-12-25' })], '2026-12-30').find((b) => b.id === 'life.date.xmas').earned_at, '2026-12-25');
});

test('a comeback doubles the first workout after a week away, and freezes hold a streak', async () => {
  const { applyComeback, streakWithFreezes } = await import('../server/game.js');
  const rows = [act({ id: 1, local_date: '2026-11-01', xp: 50 }), act({ id: 2, local_date: '2026-11-03', xp: 50 }), act({ id: 3, local_date: '2026-11-20', xp: 60 }), act({ id: 4, local_date: '2026-11-21', xp: 60 })];
  const out = applyComeback(rows);
  assert.deepEqual(out.map((r) => r.xp), [50, 50, 120, 60], 'only the first workout back is doubled');
  assert.equal(out[2].comeback, 60);
  assert.equal(applyComeback([act({ id: 1, local_date: '2026-11-01', xp: 50 }), act({ id: 2, local_date: '2026-11-08', xp: 50 })])[1].xp, 50, 'a gap of seven days is not yet a week off');
  // Two workouts a week for 4 weeks earns a freeze; a missed week then spends it.
  const w = (date, id) => act({ id, local_date: date });
  const weeks = [['2026-10-05', '2026-10-06'], ['2026-10-12', '2026-10-13'], ['2026-10-19', '2026-10-20'], ['2026-10-26', '2026-10-27']].flat().map(w);
  const four = streakWithFreezes(weeks, '2026-11-03');
  assert.deepEqual([four.run, four.tokens], [4, 1]);
  const missed = streakWithFreezes(weeks, '2026-11-10'); // the week of 2 Nov had nothing, and has ended
  assert.deepEqual([missed.run, missed.tokens, missed.used], [4, 0, ['2026-11-02']], 'the freeze held the streak');
  const lost = streakWithFreezes(weeks, '2026-11-17'); // another empty week and no freeze left
  assert.equal(lost.run, 0);
  const rest = streakWithFreezes(weeks, '2026-11-10', { timeOff: [{ from: '2026-11-02', to: '2026-11-08', kind: 'illness' }] });
  assert.deepEqual([rest.run, rest.tokens], [4, 1], 'a week of illness neither breaks the streak nor spends a freeze');
});
