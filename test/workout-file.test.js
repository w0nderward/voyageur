import test from 'node:test';
import assert from 'node:assert/strict';
import { crc16, workoutSteps, encodeWorkout } from '../server/workout-file.js';

// A small reader for the messages in the file: definitions set the layout, data messages follow it.
function read(buf) {
  assert.equal(buf.toString('ascii', 8, 12), '.FIT');
  assert.equal(buf.readUInt16LE(12), crc16(buf.subarray(0, 12)));
  const size = buf.readUInt32LE(4);
  assert.equal(buf.length, 14 + size + 2);
  assert.equal(buf.readUInt16LE(14 + size), crc16(buf.subarray(14, 14 + size)));
  const defs = {}; const out = [];
  for (let i = 14; i < 14 + size;) {
    const h = buf[i]; const local = h & 0x0f;
    if (h & 0x40) {
      const n = buf[i + 5]; const fields = [];
      for (let k = 0; k < n; k += 1) fields.push({ num: buf[i + 6 + k * 3], size: buf[i + 7 + k * 3], base: buf[i + 8 + k * 3] });
      defs[local] = { global: buf.readUInt16LE(i + 3), fields };
      i += 6 + n * 3;
    } else {
      const d = defs[local]; const vals = {}; i += 1;
      for (const f of d.fields) { vals[f.num] = f.base === 0x07 ? buf.toString('utf8', i, i + f.size).replace(/\0+$/, '') : buf.readUIntLE(i, f.size); i += f.size; }
      out.push({ global: d.global, vals });
    }
  }
  return out;
}

const paces = { easy: [330, 360], tempo: 300, interval: 270, race: 290 };

test('an interval day becomes warm-up, a repeat, and cool-down', () => {
  const steps = workoutSteps({ type: 'intervals', distance_m: 9000 }, paces);
  const msgs = read(encodeWorkout('Intervals', steps, Date.UTC(2026, 11, 7)));
  assert.equal(msgs[0].global, 0);
  assert.equal(msgs[1].global, 26);
  const st = msgs.filter((m) => m.global === 27);
  assert.equal(msgs[1].vals[6], st.length);
  assert.equal(st.length, 5, 'warm-up, hard, jog, repeat, cool-down');
  assert.equal(st[1].vals[2], 80000, '800 m in centimetres');
  assert.equal(st[3].vals[1], 6, 'the repeat step');
  assert.equal(st[3].vals[2], 1, 'repeats from the hard step');
  assert.equal(st[3].vals[4], 6, 'six reps for a 9 km day');
  assert.ok(st[1].vals[5] < st[1].vals[6], 'slow end of the pace range comes first');
});

test('easy and tempo days, and no workout for rest', () => {
  assert.equal(workoutSteps({ type: 'rest' }, paces), null);
  assert.equal(workoutSteps({ type: 'easy', distance_m: 5000 }, paces).length, 1);
  assert.equal(workoutSteps({ type: 'tempo', distance_m: 10000 }, paces).length, 3);
  const open = read(encodeWorkout('Easy', workoutSteps({ type: 'easy', distance_m: 5000 }, null)));
  assert.equal(open.at(-1).vals[3], 2, 'with no pace known the target is open');
});
