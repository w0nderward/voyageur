// Hundreds of badges, made from a few dozen families that each climb through tiers. Four kinds:
//  - week, month and year badges start fresh every Monday, month and January, and can be earned again each time
//  - lifetime badges are earned once, on the day that completes them
// Everything comes from the activities already stored (with each one's XP). Nothing here asks anyone to train
// through illness or injury: there are no daily-streak rules, and missing a period never takes anything away.

const DAY = 86400_000;
const iso = (ms) => new Date(ms).toISOString().slice(0, 10);
const dayMs = (d) => Date.parse(`${d}T00:00:00Z`);
export const mondayOf = (d) => iso(dayMs(d) - ((new Date(dayMs(d)).getUTCDay() + 6) % 7) * DAY);
const MI = 1609.344;
const RANKS = ['Bronze', 'Silver', 'Gold', 'Platinum', 'Diamond', 'Master', 'Grandmaster', 'Legend', 'Mythic'];
const km = (m) => m / 1000;
const mi = (m) => m / MI;
const kmText = (k) => `${k.toLocaleString('en-US')} km (${Math.round(k / 1.609344).toLocaleString('en-US')} mi)`;
const miText = (n) => `${n.toLocaleString('en-US')} mi (${Math.round(n * 1.609344).toLocaleString('en-US')} km)`;
const n0 = (n) => n.toLocaleString('en-US');
// Climbing in both units, like the distance badges: "500 m (1,640 ft)".
const climbText = (m) => `${n0(m)} m (${n0(Math.round(m * 3.28084))} ft)`;

// ---------- a period's numbers ----------
const SPORT_NAME = { run: 'run', ride: 'ride', swim: 'swim', walk: 'walk', hike: 'hike', strength: 'strength', yoga: 'yoga', row: 'row', ski: 'ski', cardio: 'cardio' };
function periodStats(list) {
  const days = new Set(list.map((a) => a.local_date));
  const sum = (f) => list.reduce((s, a) => s + (f(a) || 0), 0);
  const ofSport = (s) => list.filter((a) => a.sport === s);
  return {
    workouts: list.length,
    days: days.size,
    hours: sum((a) => a.duration_s) / 3600,
    mi: mi(sum((a) => a.distance_m)),
    climb: sum((a) => a.elevation_m),
    xp: sum((a) => a.xp),
    sports: new Set(list.map((a) => a.sport)).size,
    run_km: km(ofSport('run').reduce((s, a) => s + (a.distance_m || 0), 0)),
    ride_km: km(ofSport('ride').reduce((s, a) => s + (a.distance_m || 0), 0)),
    swim_km: km(ofSport('swim').reduce((s, a) => s + (a.distance_m || 0), 0)),
    hikes: ofSport('hike').length,
    strength: ofSport('strength').length,
    early: list.filter((a) => a.local_time && a.local_time < '06:00').length,
    long_min: Math.max(0, ...list.map((a) => (a.duration_s || 0) / 60)),
    weeks: new Set(list.map((a) => mondayOf(a.local_date))).size,
    months: new Set(list.map((a) => a.local_date.slice(0, 7))).size,
  };
}

// [key, name, emoji, category, tiers, describe(t)]
const WEEK = [
  ['days', 'Active week', '📅', 'Consistency', [3, 4, 5, 6, 7], (t) => `Work out on ${t} different days in one week`],
  ['workouts', 'Busy week', '🔁', 'Consistency', [5, 7, 10, 14], (t) => `Record ${t} workouts in one week`],
  ['hours', 'Time on the move', '⏱️', 'Time', [3, 5, 8, 12, 15], (t) => `Train ${t} hours in one week`],
  ['long_min', 'Long one', '🕰️', 'Time', [60, 90, 120, 180, 240], (t) => `Do one workout of ${t} minutes or more this week`],
  ['mi', 'Distance week', '🗺️', 'Distance', [10, 25, 50, 75, 100, 150], (t) => `Cover ${miText(t)} in one week`],
  ['run_km', 'Running week', '🏃', 'Running', [10, 20, 30, 50, 80], (t) => `Run ${kmText(t)} in one week`],
  ['ride_km', 'Riding week', '🚴', 'Riding', [50, 100, 150, 250], (t) => `Ride ${kmText(t)} in one week`],
  ['climb', 'Climbing week', '⛰️', 'Climbing', [250, 500, 1000, 2500, 5000], (t) => `Climb ${climbText(t)} in one week`],
  ['xp', 'Effort week', '⚡', 'Effort', [200, 500, 1000, 1500, 2500], (t) => `Earn ${n0(t)} XP in one week`],
  ['sports', 'Mixed week', '🎒', 'Variety', [2, 3, 4, 5], (t) => `Try ${t} kinds of workout in one week`],
  ['strength', 'Strong week', '🏋️', 'Strength', [2, 3, 4, 5], (t) => `Do ${t} strength sessions in one week`],
  ['early', 'Early week', '🌅', 'Habits', [2, 3, 5], (t) => `Start ${t} workouts before 6 am in one week`],
];
const MONTH = [
  ['days', 'Active month', '🗓️', 'Consistency', [10, 15, 20, 25, 30], (t) => `Work out on ${t} different days in one month`],
  ['workouts', 'Busy month', '🔁', 'Consistency', [8, 12, 16, 20, 30, 40], (t) => `Record ${t} workouts in one month`],
  ['weeks', 'Every week', '📆', 'Consistency', [4, 5], (t) => `Work out in ${t} different weeks of one month`],
  ['hours', 'Time on the move', '⏱️', 'Time', [10, 20, 30, 50, 75], (t) => `Train ${t} hours in one month`],
  ['long_min', 'Long one', '🕰️', 'Time', [90, 120, 180, 240, 300], (t) => `Do one workout of ${t} minutes or more this month`],
  ['mi', 'Distance month', '🗺️', 'Distance', [50, 100, 150, 200, 300, 500, 750], (t) => `Cover ${miText(t)} in one month`],
  ['run_km', 'Running month', '🏃', 'Running', [50, 100, 150, 200, 300, 500], (t) => `Run ${kmText(t)} in one month`],
  ['ride_km', 'Riding month', '🚴', 'Riding', [100, 250, 500, 750, 1000, 1500], (t) => `Ride ${kmText(t)} in one month`],
  ['swim_km', 'Swimming month', '🏊', 'Swimming', [2, 5, 10, 20, 40], (t) => `Swim ${kmText(t)} in one month`],
  ['hikes', 'Hiking month', '🥾', 'Hiking', [2, 4, 6, 10], (t) => `Go on ${t} hikes in one month`],
  ['strength', 'Strong month', '🏋️', 'Strength', [8, 12, 16, 20, 30], (t) => `Do ${t} strength sessions in one month`],
  ['climb', 'Climbing month', '⛰️', 'Climbing', [1000, 2500, 5000, 8849, 17698], (t) => `Climb ${climbText(t)} in one month${t === 8849 ? ', one Mount Everest' : ''}`],
  ['xp', 'Effort month', '⚡', 'Effort', [1000, 2500, 4000, 6000, 10000], (t) => `Earn ${n0(t)} XP in one month`],
  ['sports', 'Mixed month', '🎒', 'Variety', [3, 4, 5, 6, 8], (t) => `Try ${t} kinds of workout in one month`],
  ['early', 'Early month', '🌅', 'Habits', [5, 10, 15, 20], (t) => `Start ${t} workouts before 6 am in one month`],
];
const YEAR = [
  ['days', 'Active year', '📅', 'Consistency', [50, 100, 150, 200, 250, 300, 365], (t) => `Work out on ${t} different days in one year`],
  ['workouts', 'Busy year', '🔁', 'Consistency', [50, 100, 200, 300, 400, 500, 730], (t) => `Record ${t} workouts in one year`],
  ['months', 'Every month', '🗓️', 'Consistency', [4, 6, 9, 12], (t) => `Work out in ${t} different months of one year`],
  ['hours', 'Time on the move', '⏱️', 'Time', [50, 100, 200, 300, 500, 750, 1000], (t) => `Train ${t} hours in one year`],
  ['long_min', 'Long one', '🕰️', 'Time', [180, 240, 360], (t) => `Do one workout of ${t} minutes or more this year`],
  ['mi', 'Distance year', '🗺️', 'Distance', [250, 500, 1000, 1500, 2000, 3000, 5000], (t) => `Cover ${miText(t)} in one year`],
  ['run_km', 'Running year', '🏃', 'Running', [250, 500, 1000, 1500, 2000, 3000], (t) => `Run ${kmText(t)} in one year`],
  ['ride_km', 'Riding year', '🚴', 'Riding', [500, 1000, 2500, 5000, 7500, 10000], (t) => `Ride ${kmText(t)} in one year`],
  ['swim_km', 'Swimming year', '🏊', 'Swimming', [10, 25, 50, 100, 200], (t) => `Swim ${kmText(t)} in one year`],
  ['hikes', 'Hiking year', '🥾', 'Hiking', [5, 10, 25, 50], (t) => `Go on ${t} hikes in one year`],
  ['strength', 'Strong year', '🏋️', 'Strength', [25, 50, 100, 150, 200], (t) => `Do ${t} strength sessions in one year`],
  ['climb', 'Climbing year', '⛰️', 'Climbing', [5000, 10000, 25000, 44245, 88490], (t) => `Climb ${climbText(t)} in one year${t === 44245 ? ', five Everests' : t === 88490 ? ', ten Everests' : ''}`],
  ['xp', 'Effort year', '⚡', 'Effort', [5000, 10000, 25000, 50000, 100000], (t) => `Earn ${n0(t)} XP in one year`],
  ['sports', 'Mixed year', '🎒', 'Variety', [3, 5, 7, 9], (t) => `Try ${t} kinds of workout in one year`],
  ['early', 'Early year', '🌅', 'Habits', [25, 50, 100, 150], (t) => `Start ${t} workouts before 6 am in one year`],
];

function periodBadges(acts, today) {
  const out = [];
  const kinds = [
    ['week', WEEK, (d) => mondayOf(d), 'this week'],
    ['month', MONTH, (d) => d.slice(0, 7), 'this month'],
    ['year', YEAR, (d) => d.slice(0, 4), 'this year'],
  ];
  for (const [period, families, bucketOf] of kinds) {
    const buckets = new Map();
    for (const a of acts) {
      const k = bucketOf(a.local_date);
      if (!buckets.has(k)) buckets.set(k, []);
      buckets.get(k).push(a);
    }
    const stats = new Map([...buckets].map(([k, list]) => [k, { ...periodStats(list), last: list.at(-1).local_date }]));
    const nowStats = stats.get(bucketOf(today)) || periodStats([]);
    for (const [key, name, emoji, cat, tiers, describe] of families) {
      tiers.forEach((t, i) => {
        let times = 0;
        let at = null;
        for (const s of stats.values()) if (s[key] >= t) { times += 1; if (!at || s.last > at) at = s.last; }
        out.push({
          id: `${period}.${key}.${t}`, family: `${period}.${key}`, name: `${name} ${RANKS[i]}`, emoji, desc: describe(t), period, cat, tier: i + 1, goal: t, unit: key,
          earned_at: at, times, now: nowStats[key] >= t, value: Math.min(Math.round(nowStats[key] * 10) / 10, t),
        });
      });
    }
  }
  return out;
}

// ---------- lifetime ----------
// A series is [[date, value]] with value only ever rising (or, for pace, falling), so the date a tier was reached is the
// first date its threshold was passed.
const running = (acts, f) => { let v = 0; return acts.map((a) => [a.local_date, (v += f(a) || 0)]); };
const best = (acts, f, pick = Math.max, ok = () => true) => { let v = null; return acts.filter(ok).map((a) => [a.local_date, (v = v == null ? f(a) : pick(v, f(a)))]); };
const distinct = (acts, key) => { const seen = new Set(); return acts.map((a) => { seen.add(key(a)); return [a.local_date, seen.size]; }); };
const countIf = (acts, pred) => running(acts, (a) => (pred(a) ? 1 : 0));
const sumSport = (sport, f) => (acts) => running(acts, (a) => (a.sport === sport ? f(a) : 0));

function streakSeries(acts) {
  let run = 0; let longest = 0; let prev = null;
  return [...new Map(acts.map((a) => [a.local_date, a])).keys()].sort().map((d) => {
    run = prev && dayMs(d) - dayMs(prev) === DAY ? run + 1 : 1;
    prev = d; longest = Math.max(longest, run);
    return [d, longest];
  });
}
function weekStreakSeries(acts) {
  const counts = new Map(); const streaks = new Map(); let longest = 0; const out = [];
  for (const a of acts) {
    const w = mondayOf(a.local_date);
    counts.set(w, (counts.get(w) || 0) + 1);
    if (counts.get(w) === 3) {
      const before = streaks.get(iso(dayMs(w) - 7 * DAY)) || 0;
      streaks.set(w, before + 1);
      longest = Math.max(longest, before + 1);
      out.push([a.local_date, longest]);
    }
  }
  return out;
}
const pace = (a) => a.duration_s / (a.distance_m / MI); // seconds per mile
const plausibleRun = (a) => a.sport === 'run' && a.distance_m >= 5000 && a.duration_s > 0 && a.duration_s / (a.distance_m / 1000) >= 150;
const plausibleRide = (a) => a.sport === 'ride' && a.distance_m >= 20000 && a.duration_s > 0 && a.distance_m / a.duration_s * 2.23694 <= 45;

// [key, name, emoji, category, tiers, describe(t), series(acts), direction]
const SPORTS = [['run', 'Runner', '🏃', 'Running'], ['ride', 'Cyclist', '🚴', 'Riding'], ['swim', 'Swimmer', '🏊', 'Swimming'], ['walk', 'Walker', '🚶', 'Walking'],
  ['hike', 'Hiker', '🥾', 'Hiking'], ['strength', 'Lifter', '🏋️', 'Strength'], ['yoga', 'Yogi', '🧘', 'Yoga'], ['row', 'Rower', '🚣', 'Rowing'], ['ski', 'Skier', '⛷️', 'Skiing'], ['cardio', 'Cardio fan', '❤️', 'Cardio']];
const COUNTS = [1, 5, 10, 25, 50, 100, 250, 500, 1000];
const LIFE = [
  ['workouts', 'Workouts', '👟', 'Volume', [5, 25, 250, 500, 750, 1000, 1500, 2000], (t) => `Record ${n0(t)} workouts`, (acts) => running(acts, () => 1)],
  ['days', 'Active days', '📆', 'Volume', [7, 30, 100, 200, 365, 500, 730, 1000], (t) => `Work out on ${n0(t)} different days`, (acts) => distinct(acts, (a) => a.local_date)],
  ['hours', 'Hours moving', '⏱️', 'Volume', [10, 25, 50, 100, 250, 500, 1000, 2000], (t) => `Train for ${n0(t)} hours in total`, (acts) => running(acts, (a) => (a.duration_s || 0) / 3600)],
  ['xp', 'Experience', '⚡', 'Volume', [500, 1000, 2500, 5000, 10000, 25000, 50000, 100000, 250000], (t) => `Earn ${n0(t)} XP in total`, (acts) => running(acts, (a) => a.xp)],
  ['mi', 'Distance', '🗺️', 'Distance', [25, 100, 250, 500, 1000, 2500, 5000, 10000, 24901], (t) => `Cover ${miText(t)} in total${t === 24901 ? ', once around the Earth' : ''}`, (acts) => running(acts, (a) => mi(a.distance_m || 0))],
  ['climb', 'Climbing', '⛰️', 'Climbing', [1000, 2500, 5000, 8849, 25000, 50000, 88490, 150000], (t) => `Climb ${n0(t)} m in total${t === 8849 ? ', one Mount Everest' : t === 88490 ? ', ten Everests' : ''}`, (acts) => running(acts, (a) => a.elevation_m)],
  ...SPORTS.map(([s, name, emoji, cat]) => [`count.${s}`, name, emoji, cat, COUNTS, (t) => `Record ${n0(t)} ${SPORT_NAME[s]} workout${t === 1 ? '' : 's'}`, (acts) => countIf(acts, (a) => a.sport === s)]),
  ['dist.run', 'Road warrior', '👟', 'Running', [10, 50, 100, 250, 500, 1000, 2500, 5000], (t) => `Run ${miText(t)} in total`, sumSport('run', (a) => mi(a.distance_m))],
  ['dist.ride', 'Road to nowhere', '🚲', 'Riding', [25, 100, 250, 500, 1000, 2500, 5000, 10000], (t) => `Ride ${miText(t)} in total`, sumSport('ride', (a) => mi(a.distance_m))],
  ['dist.swim', 'Lap counter', '🌊', 'Swimming', [1, 5, 10, 25, 50, 100, 250], (t) => `Swim ${kmText(t)} in total`, sumSport('swim', (a) => km(a.distance_m))],
  ['dist.walk', 'Footsteps', '🚶', 'Walking', [10, 50, 100, 250, 500, 1000, 2500], (t) => `Walk ${miText(t)} in total`, sumSport('walk', (a) => mi(a.distance_m))],
  ['dist.hike', 'Trail time', '🌲', 'Hiking', [10, 25, 50, 100, 250, 500], (t) => `Hike ${miText(t)} in total`, sumSport('hike', (a) => mi(a.distance_m))],
  ['dist.row', 'Oars in', '🛶', 'Rowing', [10, 50, 100, 250, 500, 1000], (t) => `Row ${kmText(t)} in total`, sumSport('row', (a) => km(a.distance_m))],
  ['long.run', 'Long run', '🏃‍♂️', 'Running', [3, 15, 20, 30, 50, 100], (t) => `Run ${kmText(t)} in one go`, (acts) => best(acts, (a) => km(a.distance_m), Math.max, (a) => a.sport === 'run')],
  ['long.ride', 'Long ride', '🚴‍♂️', 'Riding', [25, 50, 75, 100, 200, 300], (t) => `Ride ${kmText(t)} in one go`, (acts) => best(acts, (a) => km(a.distance_m), Math.max, (a) => a.sport === 'ride')],
  ['long.walk', 'Long walk', '🚶‍♂️', 'Walking', [5, 10, 20, 30, 42], (t) => `Walk ${kmText(t)} in one go`, (acts) => best(acts, (a) => km(a.distance_m), Math.max, (a) => a.sport === 'walk')],
  ['long.hike', 'Long hike', '🏕️', 'Hiking', [5, 10, 20, 30], (t) => `Hike ${kmText(t)} in one go`, (acts) => best(acts, (a) => km(a.distance_m), Math.max, (a) => a.sport === 'hike')],
  ['long.swim', 'Long swim', '🏊‍♂️', 'Swimming', [1, 2, 3.8, 5], (t) => `Swim ${kmText(t)} in one go`, (acts) => best(acts, (a) => km(a.distance_m), Math.max, (a) => a.sport === 'swim')],
  ['long.time', 'Endurance', '🕰️', 'Time', [30, 60, 90, 120, 180, 240, 360, 480], (t) => `Do one workout of ${t >= 60 ? `${t / 60} hour${t === 60 ? '' : 's'}` : `${t} minutes`} or more`, (acts) => best(acts, (a) => (a.duration_s || 0) / 60)],
  ['big.climb', 'Big climb', '🧗', 'Climbing', [100, 250, 1000, 1500, 2000], (t) => `Climb ${climbText(t)} in one workout`, (acts) => best(acts, (a) => a.elevation_m || 0)],
  ['big.xp', 'Big effort', '💥', 'Effort', [100, 200, 300, 500], (t) => `Earn ${n0(t)} XP in one workout`, (acts) => best(acts, (a) => a.xp)],
  ['streak', 'On a roll', '🔗', 'Consistency', [3, 5, 14, 21, 30, 60, 100, 200, 365], (t) => `Work out on ${t} days in a row (rest days are always fine)`, streakSeries],
  ['weekstreak', 'Week after week', '📈', 'Consistency', [2, 4, 8, 12, 26, 52, 104], (t) => `Work out 3 or more times a week, ${t} weeks in a row`, weekStreakSeries],
  ['months', 'Month after month', '🗓️', 'Consistency', [3, 6, 12, 24, 36, 60, 120], (t) => `Work out in ${t} different months`, (acts) => distinct(acts, (a) => a.local_date.slice(0, 7))],
  ['years', 'Year after year', '🎂', 'Consistency', [1, 2, 3, 5, 10], (t) => `Work out in ${t} different year${t === 1 ? '' : 's'}`, (acts) => distinct(acts, (a) => a.local_date.slice(0, 4))],
  ['kinds', 'Jack of all trades', '🎒', 'Variety', [2, 3, 4, 6, 8, 10], (t) => `Try ${t} kinds of workout`, (acts) => distinct(acts, (a) => a.sport)],
  ['dawn', 'Dawn patrol', '🌅', 'Habits', [10, 25, 50, 100, 250], (t) => `Start ${t} workouts before 6 am`, (acts) => countIf(acts, (a) => a.local_time && a.local_time < '06:00')],
  ['night', 'Night shift', '🌙', 'Habits', [1, 10, 25, 50], (t) => `Start ${t} workout${t === 1 ? '' : 's'} after 9 pm`, (acts) => countIf(acts, (a) => a.local_time && a.local_time >= '21:00')],
  ['lunch', 'Lunch break', '🥪', 'Habits', [10, 25, 50], (t) => `Start ${t} workouts between 11:30 and 1:30`, (acts) => countIf(acts, (a) => a.local_time && a.local_time >= '11:30' && a.local_time <= '13:30')],
  ['weekend', 'Weekender', '🛋️', 'Habits', [10, 50, 100, 250, 500], (t) => `Do ${t} workouts on weekends`, (acts) => countIf(acts, (a) => [0, 6].includes(new Date(dayMs(a.local_date)).getUTCDay()))],
  ['pace', 'Quick feet', '💨', 'Running', [600, 540, 480, 450, 420, 390, 360, 330, 300], (t) => `Run 5 km or more at ${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')} a mile or faster`, (acts) => best(acts, pace, Math.min, plausibleRun), 'down'],
  ['speed', 'Quick wheels', '⚡', 'Riding', [12, 15, 18, 20, 22, 25], (t) => `Ride 20 km or more at an average of ${t} mph or faster`, (acts) => best(acts, (a) => (a.distance_m / a.duration_s) * 2.23694, Math.max, plausibleRide)],
];

// Single-day badges, mostly for fun. Each is earned on the first day that matches.
const nthWeekdayOfMonth = (d, wd, n) => { const x = new Date(dayMs(d)); return x.getUTCDay() === wd && Math.ceil(x.getUTCDate() / 7) === n; };
const DATES = [
  ['leap', 'Leap day', '🐸', 'Fun', 'Work out on 29 February', (a) => a.local_date.slice(5) === '02-29'],
  ['fri13', 'Friday the 13th', '🖤', 'Fun', 'Work out on a Friday the 13th', (a) => a.local_date.slice(8) === '13' && new Date(dayMs(a.local_date)).getUTCDay() === 5],
  ['pi', 'Pi day', '🥧', 'Fun', 'Work out on 14 March', (a) => a.local_date.slice(5) === '03-14'],
  ['fourth', 'May the 4th', '🌌', 'Fun', 'Work out on 4 May', (a) => a.local_date.slice(5) === '05-04'],
  ['earth', 'Earth day', '🌍', 'Fun', 'Work out on 22 April', (a) => a.local_date.slice(5) === '04-22'],
  ['newyear', 'Fresh start', '🎆', 'Fun', 'Work out on New Year’s Day', (a) => a.local_date.slice(5) === '01-01'],
  ['nye', 'Last one of the year', '🥂', 'Fun', 'Work out on New Year’s Eve', (a) => a.local_date.slice(5) === '12-31'],
  ['valentine', 'Heart rate', '💘', 'Fun', 'Work out on Valentine’s Day', (a) => a.local_date.slice(5) === '02-14'],
  ['july4', 'Fireworks', '🎇', 'Fun', 'Work out on 4 July', (a) => a.local_date.slice(5) === '07-04'],
  ['halloween', 'Spooky season', '🎃', 'Fun', 'Work out on 31 October', (a) => a.local_date.slice(5) === '10-31'],
  ['xmaseve', 'Before the feast', '🎄', 'Fun', 'Work out on 24 December', (a) => a.local_date.slice(5) === '12-24'],
  ['xmas', 'Merry workout', '🎅', 'Fun', 'Work out on Christmas Day', (a) => a.local_date.slice(5) === '12-25'],
  ['thanks', 'Turkey trot', '🦃', 'Fun', 'Work out on US Thanksgiving', (a) => a.local_date.slice(5, 7) === '11' && nthWeekdayOfMonth(a.local_date, 4, 4)],
  ['summer', 'Longest day', '☀️', 'Fun', 'Work out on the summer solstice (21 June)', (a) => a.local_date.slice(5) === '06-21'],
  ['winter', 'Shortest day', '❄️', 'Fun', 'Work out on the winter solstice (21 December)', (a) => a.local_date.slice(5) === '12-21'],
  ['midnight', 'Midnight oil', '🦉', 'Fun', 'Start a workout between midnight and 4 am', (a) => !!a.local_time && a.local_time < '04:00'],
];
// Needs the other workouts of the same day.
const DAILY = [
  ['two', 'Two-a-day', '✌️', 'Fun', 'Do 2 workouts on one day', (day) => day.length >= 2],
  ['three', 'Hat trick', '🎩', 'Fun', 'Do 3 workouts on one day', (day) => day.length >= 3],
  ['brick', 'Brick', '🧱', 'Fun', 'Ride and run on the same day', (day) => day.some((a) => a.sport === 'ride') && day.some((a) => a.sport === 'run')],
  ['tri', 'Triathlete for a day', '🏊', 'Fun', 'Swim, ride and run on the same day', (day) => ['swim', 'ride', 'run'].every((s) => day.some((a) => a.sport === s))],
  ['double', 'Strength and cardio', '🔀', 'Fun', 'Lift and do cardio on the same day', (day) => day.some((a) => a.sport === 'strength') && day.some((a) => ['run', 'ride', 'swim', 'row', 'cardio'].includes(a.sport))],
];

function lifetimeBadges(acts) {
  const out = [];
  for (const [key, name, emoji, cat, tiers, describe, series, dir] of LIFE) {
    const s = series(acts);
    const final = s.at(-1)?.[1] ?? null;
    tiers.forEach((t, i) => {
      const reached = (v) => (dir === 'down' ? v <= t : v >= t);
      const at = s.find(([, v]) => reached(v))?.[0] ?? null;
      out.push({
        id: `life.${key}.${t}`, family: `life.${key}`, name: `${name} ${RANKS[i]}`, emoji, desc: describe(t), period: 'life', cat, tier: i + 1, goal: t, unit: dir === 'down' ? 'pace' : key,
        earned_at: at, times: at ? 1 : 0, now: !!at, ...(dir === 'down' || final == null ? {} : { value: Math.min(Math.round(final * 10) / 10, t) }),
      });
    });
  }
  for (const [id, name, emoji, cat, desc, pred] of DATES) {
    const at = acts.find(pred)?.local_date ?? null;
    out.push({ id: `life.date.${id}`, family: `life.date.${id}`, name, emoji, desc, period: 'life', cat, tier: 1, goal: 1, unit: 'once', earned_at: at, times: at ? 1 : 0, now: !!at });
  }
  const byDay = new Map();
  for (const a of acts) byDay.set(a.local_date, [...(byDay.get(a.local_date) || []), a]);
  for (const [id, name, emoji, cat, desc, pred] of DAILY) {
    const at = [...byDay].find(([, day]) => pred(day))?.[0] ?? null;
    out.push({ id: `life.day.${id}`, family: `life.day.${id}`, name, emoji, desc, period: 'life', cat, tier: 1, goal: 1, unit: 'once', earned_at: at, times: at ? 1 : 0, now: !!at });
  }
  return out;
}

// Every badge. `acts` carry their XP. `today` (YYYY-MM-DD) says which week, month and year are current.
export function allBadges(acts, today = iso(Date.now())) {
  const sorted = [...acts].sort((a, b) => a.start_utc - b.start_utc);
  return [...periodBadges(sorted, today), ...lifetimeBadges(sorted)];
}

// Badges grouped into families, a smaller payload for the page.
export function groupFamilies(list) {
  const families = new Map();
  for (const b of list) {
    const f = families.get(b.family) || { family: b.family, period: b.period, cat: b.cat, emoji: b.emoji, base: b.name.replace(/ (Bronze|Silver|Gold|Platinum|Diamond|Master|Grandmaster|Legend|Mythic)$/, ''), unit: b.unit ?? null, value: b.value ?? null, tiers: [] };
    f.tiers.push({ id: b.id, name: b.name, desc: b.desc, goal: b.goal ?? null, earned_at: b.earned_at, times: b.times, now: b.now });
    families.set(b.family, f);
  }
  return [...families.values()];
}
