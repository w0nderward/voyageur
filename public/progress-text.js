// Words and small sums for the Progress pages (Fitness and Records). They touch no page, so the tests can load them.
import { count } from './format.js';

export const PERIOD_WORD = { week: 'this week', month: 'this month', year: 'this year' };
const NOUN = { distance: 'distance', sessions: 'workouts', time: 'time' };
const ALL_SPORTS = { distance: 'Distance', sessions: 'Workouts', time: 'Training time' };

// What a goal is called on its card: "Running distance", "Cycling time", or "Workouts" across every sport.
export function goalTitle(goal, sports = {}) {
  if (!goal.sport) return ALL_SPORTS[goal.metric] || 'Goal';
  return `${sports[goal.sport] || goal.sport} ${NOUN[goal.metric] || ''}`.trim();
}

// The unit a target is typed in, and how many stored units (metres, seconds, workouts) one of it is.
export const targetUnit = (metric, mi) => (metric === 'distance' ? (mi ? 'mi' : 'km') : metric === 'time' ? 'hours' : 'workouts');
export const targetScale = (metric, mi) => (metric === 'distance' ? (mi ? 1609.344 : 1000) : metric === 'time' ? 3600 : 1);
// The stored target shown in the box, without trailing zeros: 128748 m is "80" miles.
export const shownTarget = (goal, mi) => String(Math.round((goal.target / targetScale(goal.metric, mi)) * 100) / 100);

// "3 of 4 workouts this week · 6-week streak" for the workouts-a-week goal. Once the goal is met it says so,
// rather than "13 of 1".
export function weeklyLine(w) {
  const met = w.thisWeek >= w.goal;
  const parts = [met ? `${w.thisWeek.toLocaleString('en-US')} ${w.thisWeek === 1 ? 'workout' : 'workouts'} this week, goal of ${w.goal} met` : `${w.thisWeek} of ${w.goal} workouts this week`];
  if (w.current > 0) parts.push(`${w.current}-week streak`);
  return parts.join(' · ');
}

// The training load card's status word, its tone and the sentences under it.
const LOAD = {
  spike: ['err', 'Big jump', 'The last 7 days are well above your recent weeks. An easier day or two lowers the strain.'],
  steady: ['ok', 'Steady', null],
  light: ['', 'Light week', 'Less than half your recent weekly time. Fine if you meant it as rest.'],
  unknown: ['', 'Not enough history', 'A few more weeks of training are needed before comparing.'],
};
export function loadWords(l) {
  const [tone, word, note] = LOAD[l.state] || LOAD.unknown;
  const hours = (s) => (s / 3600).toFixed(1);
  const sentence = `${hours(l.recent_s)} h in the last 7 days.${l.usual_s > 0 ? ` Your recent average is ${hours(l.usual_s)} h a week.` : ''}`;
  return { tone, word, note, sentence };
}

// Time in zones 1 to 3 over the weeks given, and what it says. Null when no time was recorded.
export function zoneReading(weeks) {
  const total = weeks.reduce((n, w) => n + (w.total_s || 0), 0);
  if (!total) return null;
  const share = weeks.reduce((n, w) => n + w.zones[0] + w.zones[1] + w.zones[2], 0) / total;
  const advice = share >= 0.75 ? 'A good easy base.' : share >= 0.6 ? 'Fairly balanced. Easy days could be a little easier.' : 'Most of your time is hard. Slowing your easy runs usually helps you recover.';
  return { share, text: `${Math.round(share * 100)}% in zones 1 to 3. ${advice}` };
}

// The run every prediction came from, when they all came from the same one.
export function predictionSource(predictions) {
  if (!predictions.length) return null;
  const first = predictions[0].from;
  return predictions.every((p) => p.from.id === first.id) ? first : null;
}

// How the race predictor names its run: its own name, unless that is only a watch's default ("Run", "Morning Run"),
// then its distance ("8.5 mi run").
export function runName(from, distance) {
  const name = String(from.name || '').trim();
  return name && !/^((early )?morning |lunch |afternoon |evening |night )?(run|running)$/i.test(name) ? name : `${distance} run`;
}

// A distance's best time in each year, newest year first, marking the all-time best. Empty with only one year.
export function yearBests(race) {
  if (!race.byYear || race.byYear.length < 2) return [];
  return [...race.byYear].sort((a, b) => b.year - a.year).map((y) => ({ ...y, best: y.time_s === race.fastest?.time_s }));
}

// "Achievements · 23" and the latest one earned.
export function achievementSummary(list) {
  const earned = list.filter((a) => a.date);
  const latest = earned.reduce((p, a) => (!p || a.date >= p.date ? a : p), null);
  return { count: earned.length, latest };
}

// "38 runs", "1 run".
export const runCount = (n) => count(n, 'run');
