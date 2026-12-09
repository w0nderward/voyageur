// Fills a local database with made-up data for the DEV_LOGIN user, so you can try the UI.
// Usage: DATA_DIR=./data node scripts/demo-data.js
import { openDb } from '../server/db.js';
import { createStore } from '../server/store.js';
import { normalizeApplePayload } from '../server/apple.js';
import { mapActivity, mapDaily } from '../server/garmin.js';

const db = openDb(process.env.DATA_DIR || './data');
const store = createStore(db);
const uid = db.prepare(`INSERT INTO users (iss, sub, email, name, is_admin, created_at) VALUES ('dev','dev-user','dev@localhost','Dev User',1,0)
  ON CONFLICT(iss, sub) DO UPDATE SET name = name RETURNING id`).get().id;
// Goals for the demo person, so the goal chips on Summary have something to show. Only fills in what is not set yet.
function demoGoals() {
  const row = db.prepare('SELECT settings FROM users WHERE id = ?').get(uid);
  let st = {};
  try { st = JSON.parse(row?.settings || '{}'); } catch { st = {}; }
  const fill = { stepGoal: 10000, sleepGoalH: 7.5, weeklyGoal: 4, weightGoalKg: 78, moveGoalMin: 45 };
  for (const [k, v] of Object.entries(fill)) if (st[k] == null) st[k] = v;
  if (!Array.isArray(st.goals) || !st.goals.length) st.goals = [{ sport: 'running', metric: 'distance', period: 'year', target: 1_000_000 }, { sport: null, metric: 'sessions', period: 'month', target: 16 }];
  db.prepare('UPDATE users SET settings = ? WHERE id = ?').run(JSON.stringify(st), uid);
}
if (process.argv.includes('--goals')) { demoGoals(); process.exit(0); }
const P = ['garmin', 'apple'];
let seed = 42;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const pad = (n) => String(n).padStart(2, '0');

const garminActs = [];
const appleWorkouts = [];
const garminDaily = [];
const appleDaily = [];
const today = new Date();
for (let back = 480; back >= 0; back--) {
  const d = new Date(today.getTime() - back * 86400_000);
  const date = d.toISOString().slice(0, 10);
  const dow = d.getUTCDay();
  const plan = { 1: 'running', 3: 'running', 6: 'road_biking', 0: rnd() < 0.5 ? 'hiking' : 'running', 4: rnd() < 0.6 ? 'yoga' : null, 2: rnd() < 0.3 ? 'strength_training' : null }[dow];
  if (plan && rnd() < 0.85) {
    const hour = 6 + Math.floor(rnd() * 12);
    const dur = { running: 2400 + rnd() * 2400, road_biking: 5400 + rnd() * 5400, hiking: 7200 + rnd() * 7200, yoga: 1800, strength_training: 2700 }[plan];
    const speed = { running: 2.9, road_biking: 7.5, hiking: 1.3 }[plan] || 0;
    const a = {
      activityId: 100000 + back, activityName: { running: 'Run', road_biking: 'Ride', hiking: 'Hike', yoga: 'Yoga', strength_training: 'Strength' }[plan],
      startTimeLocal: `${date} ${pad(hour)}:00:00`,
      activityType: { typeKey: plan }, duration: dur, elapsedDuration: dur + 30, distance: speed * dur || null, elevationGain: speed ? rnd() * (plan === 'hiking' ? 900 : 250) : null,
      averageHR: 110 + rnd() * 40, calories: dur / 6,
    };
    a.startTimeGMT = new Date(Date.parse(`${date}T${pad(hour)}:00:00-06:00`)).toISOString().replace('T', ' ').slice(0, 19);
    garminActs.push(mapActivity(a));
    if (rnd() < 0.5) {
      // Garmin Connect also wrote this workout into Apple Health, with slightly different numbers.
      const s = new Date(Date.parse(`${date}T${pad(hour)}:00:20-06:00`));
      const e = new Date(s.getTime() + dur * 1000);
      const fmt = (x) => new Date(x.getTime() - 6 * 3600_000).toISOString().replace('T', ' ').slice(0, 19) + ' -0600';
      appleWorkouts.push({ type: { running: 'HKWorkoutActivityTypeRunning', road_biking: 'HKWorkoutActivityTypeCycling', hiking: 'HKWorkoutActivityTypeHiking', yoga: 'HKWorkoutActivityTypeYoga', strength_training: 'HKWorkoutActivityTypeTraditionalStrengthTraining' }[plan], start: fmt(s), end: fmt(e), distance_m: speed * dur * 0.99 || null, source_name: 'Connect' });
    }
  }
  if (rnd() < 0.12) {
    const s = new Date(Date.parse(`${date}T12:10:00-06:00`));
    const fmt = (x) => new Date(x.getTime() - 6 * 3600_000).toISOString().replace('T', ' ').slice(0, 19) + ' -0600';
    appleWorkouts.push({ type: 'HKWorkoutActivityTypeWalking', start: fmt(s), end: fmt(new Date(s.getTime() + 2400_000)), distance_m: 3200, source_name: 'iPhone' });
  }
  const fit = (480 - back) / 480;
  garminDaily.push(
    { calendarDate: date, totalSteps: Math.round(7000 + rnd() * 6000), restingHeartRate: Math.round(54 - 4 * fit + rnd() * 3) },
  );
  appleDaily.push({ date, steps: Math.round(6500 + rnd() * 6000), hrv_sdnn: Math.round(38 + 8 * fit + rnd() * 10), sleep_s: Math.round(6.2 * 3600 + rnd() * 2 * 3600), weight_kg: Math.round((78 - 3 * fit + rnd()) * 10) / 10 });
}
const g1 = store.ingest(uid, 'garmin', P, { activities: garminActs, daily: mapDaily('daily', garminDaily) });
const g2 = store.ingest(uid, 'apple', P, normalizeApplePayload({ workouts: appleWorkouts, daily: appleDaily }));
console.log('Garmin:', g1, 'Apple:', g2);
db.close();
demoGoals();
