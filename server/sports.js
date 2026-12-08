// Maps Garmin typeKeys and Apple HKWorkoutActivityType names onto one small set of sports,
// so the same workout recorded by both sources can be recognised as one.
export const SPORTS = ['run', 'ride', 'swim', 'walk', 'hike', 'strength', 'yoga', 'row', 'ski', 'cardio', 'ball', 'other'];

const GARMIN = {
  running: 'run', trail_running: 'run', treadmill_running: 'run', track_running: 'run', indoor_running: 'run', ultra_run: 'run', virtual_run: 'run',
  cycling: 'ride', road_biking: 'ride', mountain_biking: 'ride', gravel_cycling: 'ride', indoor_cycling: 'ride', virtual_ride: 'ride', e_bike_fitness: 'ride', e_bike_mountain: 'ride', cyclocross: 'ride', bmx: 'ride', recumbent_cycling: 'ride', track_cycling: 'ride',
  lap_swimming: 'swim', open_water_swimming: 'swim', swimming: 'swim',
  walking: 'walk', casual_walking: 'walk', speed_walking: 'walk', indoor_walking: 'walk',
  hiking: 'hike', mountaineering: 'hike',
  strength_training: 'strength', hiit: 'cardio', indoor_cardio: 'cardio', elliptical: 'cardio', stair_climbing: 'cardio', fitness_equipment: 'cardio',
  yoga: 'yoga', pilates: 'yoga', breathwork: 'yoga',
  rowing: 'row', indoor_rowing: 'row', paddling: 'row', kayaking: 'row', stand_up_paddleboarding: 'row',
  basketball: 'ball', volleyball: 'ball', beach_volleyball: 'ball', soccer: 'ball', tennis: 'ball', pickleball: 'ball', badminton: 'ball', squash: 'ball', racquetball: 'ball', table_tennis: 'ball', baseball: 'ball', softball: 'ball', football: 'ball', american_football: 'ball', rugby: 'ball', hockey: 'ball', ice_hockey: 'ball', field_hockey: 'ball', golf: 'ball', cricket: 'ball', lacrosse: 'ball', handball: 'ball', padel: 'ball',
  resort_skiing_snowboarding_ws: 'ski', resort_skiing: 'ski', resort_snowboarding: 'ski', backcountry_skiing: 'ski', cross_country_skiing_ws: 'ski', skate_skiing_ws: 'ski', skiing: 'ski',
};

const APPLE = {
  Running: 'run', Cycling: 'ride', HandCycling: 'ride', Swimming: 'swim', Walking: 'walk', Hiking: 'hike', Climbing: 'hike',
  TraditionalStrengthTraining: 'strength', FunctionalStrengthTraining: 'strength', CoreTraining: 'strength',
  HighIntensityIntervalTraining: 'cardio', MixedCardio: 'cardio', Elliptical: 'cardio', StairClimbing: 'cardio', Stairs: 'cardio', CrossTraining: 'cardio', JumpRope: 'cardio',
  Barre: 'yoga', Dance: 'cardio', SocialDance: 'cardio', CardioDance: 'cardio', Boxing: 'cardio', Kickboxing: 'cardio', MartialArts: 'cardio', StepTraining: 'cardio', WaterFitness: 'cardio', WaterPolo: 'ball',
  Yoga: 'yoga', Pilates: 'yoga', MindAndBody: 'yoga', Flexibility: 'yoga', Cooldown: 'yoga',
  Rowing: 'row', PaddleSports: 'row',
  Basketball: 'ball', Volleyball: 'ball', Soccer: 'ball', Tennis: 'ball', Pickleball: 'ball', Badminton: 'ball', Squash: 'ball', Racquetball: 'ball', TableTennis: 'ball', Baseball: 'ball', Softball: 'ball', AmericanFootball: 'ball', Rugby: 'ball', Hockey: 'ball', Golf: 'ball', Cricket: 'ball', Lacrosse: 'ball', Handball: 'ball', Paddle: 'ball', AustralianFootball: 'ball',
  DownhillSkiing: 'ski', CrossCountrySkiing: 'ski', Snowboarding: 'ski', SnowSports: 'ski',
};

const APPLE_SPELT = Object.fromEntries(Object.entries(APPLE).map(([k, v]) => [k.toLowerCase(), v]));

export function normalizeSport(raw) {
  if (!raw) return 'other';
  let s = String(raw).trim();
  if (SPORTS.includes(s)) return s;
  if (s.startsWith('HKWorkoutActivityType')) s = s.slice('HKWorkoutActivityType'.length);
  if (APPLE[s]) return APPLE[s];
  // Health Auto Export spells the same types with spaces and capitals: "Core Training", "Mind and Body".
  if (APPLE_SPELT[s.toLowerCase().replace(/[\s_-]+/g, '')]) return APPLE_SPELT[s.toLowerCase().replace(/[\s_-]+/g, '')];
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
  if (/(basketball|volleyball|soccer|tennis|pickleball|badminton|squash|racquet|baseball|softball|football|rugby|hockey|golf|cricket|lacrosse|handball|padel)/.test(k)) return 'ball';
  return 'other';
}

// Sports that may be recorded differently by two devices for the same session.
export function sportsCompatible(a, b) {
  if (a === b || a === 'other' || b === 'other') return true;
  const pair = [a, b].sort().join('/');
  return pair === 'hike/walk' || pair === 'cardio/strength' || pair === 'run/walk';
}

// Each sport can be broken down further. A kind still counts toward its sport in every total.
export const KINDS = {
  run: { road: 'Road', trail: 'Trail', track: 'Track', treadmill: 'Treadmill', virtual: 'Virtual' },
  ride: { outdoor: 'Outdoor', road: 'Road', mountain: 'Mountain', gravel: 'Gravel', indoor: 'Indoor', virtual: 'Virtual', ebike: 'E-bike' },
  swim: { pool: 'Pool', open_water: 'Open water' },
  walk: { outdoor: 'Outdoor', indoor: 'Indoor' },
  hike: { hike: 'Hike', mountaineering: 'Mountaineering', climbing: 'Climbing' },
  strength: { weights: 'Weights', functional: 'Functional', core: 'Core' },
  cardio: { hiit: 'HIIT', elliptical: 'Elliptical', stairs: 'Stairs', jump_rope: 'Jump rope', cross_training: 'Cross training', mixed: 'Mixed cardio' },
  yoga: { yoga: 'Yoga', pilates: 'Pilates', mind_body: 'Mind and body', breathwork: 'Breathwork', stretching: 'Stretching' },
  row: { rowing: 'Rowing', indoor_rowing: 'Indoor rowing', paddling: 'Paddling', kayaking: 'Kayaking', sup: 'Paddleboarding' },
  ski: { resort: 'Resort', backcountry: 'Backcountry', xc: 'Cross-country', snowboard: 'Snowboarding' },
  ball: { basketball: 'Basketball', volleyball: 'Volleyball', soccer: 'Soccer', tennis: 'Tennis', pickleball: 'Pickleball', badminton: 'Badminton', squash: 'Squash', racquetball: 'Racquetball', table_tennis: 'Table tennis', baseball: 'Baseball', softball: 'Softball', football: 'Football', rugby: 'Rugby', hockey: 'Hockey', golf: 'Golf', cricket: 'Cricket', lacrosse: 'Lacrosse', handball: 'Handball', other_ball: 'Other ball sport' },
  other: {},
};

const snake = (raw) => String(raw || '').replace(/^HKWorkoutActivityType/, '').replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
const BALL = [['beach_volleyball', 'volleyball'], ['volleyball', 'volleyball'], ['basketball', 'basketball'], ['soccer', 'soccer'], ['pickleball', 'pickleball'], ['padel', 'tennis'], ['tennis', 'tennis'], ['badminton', 'badminton'], ['squash', 'squash'], ['racquet', 'racquetball'], ['table_tennis', 'table_tennis'], ['softball', 'softball'], ['baseball', 'baseball'], ['football', 'football'], ['rugby', 'rugby'], ['hockey', 'hockey'], ['golf', 'golf'], ['cricket', 'cricket'], ['lacrosse', 'lacrosse'], ['handball', 'handball']];
const first = (k, rules, fallback) => (rules.find(([re]) => re.test(k)) || [null, fallback])[1];

// The kind of an activity from the name the device gave it, and whether it was indoors. '' when it cannot tell.
export function kindOf(sport, raw, indoor = false) {
  const k = snake(raw);
  const plain = !k || ['manual', 'file'].includes(k);
  if (plain && !indoor) return '';
  switch (sport) {
    case 'run': return first(k, [[/trail|ultra/, 'trail'], [/track/, 'track'], [/virtual/, 'virtual'], [/treadmill|indoor/, 'treadmill']], indoor ? 'treadmill' : 'road');
    case 'ride': return first(k, [[/gravel|cyclocross/, 'gravel'], [/mountain|bmx/, 'mountain'], [/e_bike|ebike/, 'ebike'], [/virtual/, 'virtual'], [/indoor|spin|trainer/, 'indoor'], [/road/, 'road']], indoor ? 'indoor' : 'outdoor');
    case 'swim': return first(k, [[/open_water/, 'open_water'], [/pool|lap/, 'pool']], indoor ? 'pool' : '');
    case 'walk': return indoor || /indoor|treadmill/.test(k) ? 'indoor' : 'outdoor';
    case 'hike': return first(k, [[/mountaineer/, 'mountaineering'], [/climb/, 'climbing']], 'hike');
    case 'strength': return first(k, [[/functional/, 'functional'], [/core/, 'core']], 'weights');
    case 'cardio': return first(k, [[/hiit|high_intensity/, 'hiit'], [/elliptical/, 'elliptical'], [/stair/, 'stairs'], [/jump_rope/, 'jump_rope'], [/cross_training/, 'cross_training']], 'mixed');
    case 'yoga': return first(k, [[/pilates/, 'pilates'], [/breathwork/, 'breathwork'], [/flexibility|cooldown|stretch/, 'stretching'], [/mind/, 'mind_body']], 'yoga');
    case 'row': return first(k, [[/indoor/, 'indoor_rowing'], [/kayak/, 'kayaking'], [/stand_up|paddleboard|sup/, 'sup'], [/paddl/, 'paddling']], 'rowing');
    case 'ski': return first(k, [[/backcountry/, 'backcountry'], [/cross_country|nordic|skate/, 'xc'], [/snowboard/, 'snowboard']], 'resort');
    case 'ball': return (BALL.find(([word]) => k.includes(word)) || [null, 'other_ball'])[1];
    default: return '';
  }
}

export const kindLabel = (sport, kind) => (kind && KINDS[sport]?.[kind]) || '';
