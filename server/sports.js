// Maps Garmin typeKeys and Apple HKWorkoutActivityType names onto one small set of sports,
// so the same workout recorded by both sources can be recognised as one.
export const SPORTS = ['run', 'ride', 'swim', 'walk', 'hike', 'strength', 'yoga', 'row', 'ski', 'cardio', 'other'];

const GARMIN = {
  running: 'run', trail_running: 'run', treadmill_running: 'run', track_running: 'run', indoor_running: 'run', ultra_run: 'run', virtual_run: 'run',
  cycling: 'ride', road_biking: 'ride', mountain_biking: 'ride', gravel_cycling: 'ride', indoor_cycling: 'ride', virtual_ride: 'ride', e_bike_fitness: 'ride', e_bike_mountain: 'ride', cyclocross: 'ride', bmx: 'ride', recumbent_cycling: 'ride', track_cycling: 'ride',
  lap_swimming: 'swim', open_water_swimming: 'swim', swimming: 'swim',
  walking: 'walk', casual_walking: 'walk', speed_walking: 'walk', indoor_walking: 'walk',
  hiking: 'hike', mountaineering: 'hike',
  strength_training: 'strength', hiit: 'cardio', indoor_cardio: 'cardio', elliptical: 'cardio', stair_climbing: 'cardio', fitness_equipment: 'cardio',
  yoga: 'yoga', pilates: 'yoga', breathwork: 'yoga',
  rowing: 'row', indoor_rowing: 'row', paddling: 'row', kayaking: 'row', stand_up_paddleboarding: 'row',
  resort_skiing_snowboarding_ws: 'ski', resort_skiing: 'ski', resort_snowboarding: 'ski', backcountry_skiing: 'ski', cross_country_skiing_ws: 'ski', skate_skiing_ws: 'ski', skiing: 'ski',
};

const APPLE = {
  Running: 'run', Cycling: 'ride', HandCycling: 'ride', Swimming: 'swim', Walking: 'walk', Hiking: 'hike', Climbing: 'hike',
  TraditionalStrengthTraining: 'strength', FunctionalStrengthTraining: 'strength', CoreTraining: 'strength',
  HighIntensityIntervalTraining: 'cardio', MixedCardio: 'cardio', Elliptical: 'cardio', StairClimbing: 'cardio', Stairs: 'cardio', CrossTraining: 'cardio', JumpRope: 'cardio',
  Yoga: 'yoga', Pilates: 'yoga', MindAndBody: 'yoga', Flexibility: 'yoga', Cooldown: 'yoga',
  Rowing: 'row', PaddleSports: 'row',
  DownhillSkiing: 'ski', CrossCountrySkiing: 'ski', Snowboarding: 'ski', SnowSports: 'ski',
};

export function normalizeSport(raw) {
  if (!raw) return 'other';
  let s = String(raw).trim();
  if (SPORTS.includes(s)) return s;
  if (s.startsWith('HKWorkoutActivityType')) s = s.slice('HKWorkoutActivityType'.length);
  if (APPLE[s]) return APPLE[s];
  const k = s.toLowerCase().replace(/[\s-]+/g, '_');
  if (GARMIN[k]) return GARMIN[k];
  if (k.includes('run')) return 'run';
  if (k.includes('cycl') || k.includes('bik') || k.includes('ride')) return 'ride';
  if (k.includes('swim')) return 'swim';
  if (k.includes('hik')) return 'hike';
  if (k.includes('walk')) return 'walk';
  if (k.includes('strength') || k.includes('weight')) return 'strength';
  if (k.includes('yoga') || k.includes('pilates')) return 'yoga';
  if (k.includes('row') || k.includes('paddl') || k.includes('kayak')) return 'row';
  if (k.includes('ski') || k.includes('snowboard')) return 'ski';
  return 'other';
}

// Sports that may be recorded differently by two devices for the same session.
export function sportsCompatible(a, b) {
  if (a === b || a === 'other' || b === 'other') return true;
  const pair = [a, b].sort().join('/');
  return pair === 'hike/walk' || pair === 'cardio/strength' || pair === 'run/walk';
}
