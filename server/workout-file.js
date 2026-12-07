// A planned run as a Garmin FIT workout file. Copy it to the watch's GARMIN/NewFiles folder over USB and it shows
// up under Workouts. Built to the FIT file format; the watch is the final judge of what it accepts.
const WORKOUT = 26;
const STEP = 27;
const FILE_ID = 0;

const TABLE = [0x0000, 0xCC01, 0xD801, 0x1400, 0xF001, 0x3C00, 0x2800, 0xE401, 0xA001, 0x6C00, 0x7800, 0xB401, 0x5000, 0x9C01, 0x8801, 0x4400];
export function crc16(bytes, crc = 0) {
  for (const b of bytes) {
    let t = TABLE[crc & 0xf]; crc = ((crc >> 4) & 0x0fff) ^ t ^ TABLE[b & 0xf];
    t = TABLE[crc & 0xf]; crc = ((crc >> 4) & 0x0fff) ^ t ^ TABLE[(b >> 4) & 0xf];
  }
  return crc;
}

// Steps from a planned day. Distances are in metres, paces in seconds per kilometre.
export function workoutSteps(day, p) {
  const part = (m) => Math.max(1000, Math.round(m / 500) * 500);
  const range = (pace, slack) => (pace ? [pace * (1 - slack), pace * (1 + slack)] : null);
  const easy = p?.easy || null;
  const step = (name, intensity, distance_m, pace) => ({ name, intensity, distance_m, pace });
  switch (day.type) {
    case 'long': case 'easy': return [step(day.type === 'long' ? 'Long run' : 'Easy run', 'active', day.distance_m, easy)];
    case 'race': return [step('Race', 'active', day.distance_m, range(p?.race, 0.02))];
    case 'tempo': return [step('Warm-up', 'warmup', part(day.distance_m / 4), easy), step('Tempo', 'active', part(day.distance_m / 2), range(p?.tempo, 0.03)), step('Cool-down', 'cooldown', part(day.distance_m / 4), easy)];
    case 'intervals': {
      const reps = Math.max(3, Math.min(8, Math.round(day.distance_m / 1000) - 3));
      return [step('Warm-up', 'warmup', 1500, easy), { repeat: reps, steps: [step('800 m hard', 'interval', 800, range(p?.interval, 0.03)), { name: 'Jog', intensity: 'recovery', time_s: 120 }] }, step('Cool-down', 'cooldown', 1500, easy)];
    }
    default: return null;
  }
}

const INTENSITY = { active: 0, rest: 1, warmup: 2, cooldown: 3, recovery: 4, interval: 5 };

// Writes one message with its own definition. fields: [number, base type, size, value].
function message(local, global, fields) {
  const def = [0x40 | local, 0, 0, global & 0xff, global >> 8, fields.length];
  for (const [num, , size, , base] of fields) def.push(num, size, base);
  const data = [local];
  for (const [, , size, value, base] of fields) {
    if (base === 0x07) { const s = Buffer.from(String(value), 'utf8').subarray(0, size - 1); data.push(...s, ...Array(size - s.length).fill(0)); }
    else for (let i = 0; i < size; i += 1) data.push(Math.floor(value / 2 ** (8 * i)) & 0xff);
  }
  return [...def, ...data];
}
// [field number, label, size, value, base type]  (0 enum, 0x84 uint16, 0x86 uint32, 0x8c uint32z, 0x07 string)
const f = (num, size, value, base) => [num, '', size, value, base];

export function encodeWorkout(name, steps, nowMs = Date.now()) {
  const flat = [];
  for (const s of steps) {
    if (s.repeat) {
      const from = flat.length;
      for (const inner of s.steps) flat.push(inner);
      flat.push({ repeatFrom: from, count: s.repeat });
    } else flat.push(s);
  }
  const fitTime = Math.floor(nowMs / 1000) - 631065600;
  const body = [
    ...message(0, FILE_ID, [f(0, 1, 5, 0), f(1, 2, 255, 0x84), f(2, 2, 0, 0x84), f(3, 4, 1, 0x8c), f(4, 4, fitTime, 0x86)]),
    ...message(1, WORKOUT, [f(4, 1, 1, 0), f(6, 2, flat.length, 0x84), f(8, 16, name.slice(0, 15), 0x07)]),
  ];
  flat.forEach((s, i) => {
    const speed = (pace) => Math.round(1000000 / pace); // mm per second from seconds per km
    let fields;
    if (s.repeatFrom !== undefined) fields = [f(254, 2, i, 0x84), f(1, 1, 6, 0), f(2, 4, s.repeatFrom, 0x86), f(3, 1, 2, 0), f(4, 4, s.count, 0x86)];
    else if (s.time_s) fields = [f(254, 2, i, 0x84), f(0, 16, s.name, 0x07), f(1, 1, 0, 0), f(2, 4, s.time_s * 1000, 0x86), f(3, 1, 2, 0), f(4, 4, 0, 0x86), f(7, 1, INTENSITY[s.intensity], 0)];
    else if (s.pace) fields = [f(254, 2, i, 0x84), f(0, 16, s.name, 0x07), f(1, 1, 1, 0), f(2, 4, Math.round(s.distance_m * 100), 0x86), f(3, 1, 0, 0), f(4, 4, 0, 0x86), f(5, 4, speed(Math.max(...s.pace)), 0x86), f(6, 4, speed(Math.min(...s.pace)), 0x86), f(7, 1, INTENSITY[s.intensity], 0)];
    else fields = [f(254, 2, i, 0x84), f(0, 16, s.name, 0x07), f(1, 1, 1, 0), f(2, 4, Math.round(s.distance_m * 100), 0x86), f(3, 1, 2, 0), f(4, 4, 0, 0x86), f(7, 1, INTENSITY[s.intensity], 0)];
    body.push(...message(2, STEP, fields));
  });
  const header = Buffer.alloc(14);
  header[0] = 14; header[1] = 0x20; header.writeUInt16LE(2132, 2); header.writeUInt32LE(body.length, 4); header.write('.FIT', 8, 'ascii');
  header.writeUInt16LE(crc16(header.subarray(0, 12)), 12);
  const out = Buffer.concat([header, Buffer.from(body)]);
  const tail = Buffer.alloc(2);
  tail.writeUInt16LE(crc16(out.subarray(14)), 0);
  return Buffer.concat([out, tail]);
}
