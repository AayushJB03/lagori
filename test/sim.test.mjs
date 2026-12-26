import assert from 'node:assert/strict';
import { createSim, readSwipe, throwFor, HAND } from '../src/sim.js';

const seeded = (s) => () => ((s = (s * 16807) % 2147483647) / 2147483647);

// 1. An untouched stack stands still for 10 s with the solver awake.
let worst = 0;
for (let seed = 1; seed <= 20; seed++) {
  const sim = await createSim(seeded(seed * 999));
  for (let i = 0; i < 1200; i++) { sim.stones.forEach((s) => s.body.wakeUp()); sim.step(); }
  for (const s of sim.stones) {
    const p = s.body.translation();
    worst = Math.max(worst, Math.hypot(p.x - s.home.p.x, p.y - s.home.p.y, p.z - s.home.p.z));
  }
}
console.log('stand: worst drift in 10 s =', worst.toFixed(4));
assert(worst < 0.01, 'stack drifts on its own');

// 2. Throws: harder means more stones, results vary, the fast ball never passes through.
const avg = {};
for (const power of [0, 0.2, 0.4, 0.6, 0.8, 0.9, 1]) {
  const falls = [], times = [], spread = [];
  for (let seed = 1; seed <= 20; seed++) {
    const sim = await createSim(seeded(seed * 777));
    const { y, speed } = throwFor(power);
    sim.throwBall(HAND, { x: ((seed % 5) - 2) * 0.12, y, z: 0 }, speed); // small aim errors
    let hit = false, last = 0;
    for (let i = 0; i < 600; i++) {
      const e = sim.step();
      hit ||= e.ballHitStone;
      if (e.knocks.length) last = i / 120;
    }
    if (power < 0.85) assert(hit, `ball missed or tunnelled at power ${power}`);
    falls.push(sim.knocked()); times.push(last);
    spread.push(Math.max(...sim.stones.map((s) => Math.hypot(s.body.translation().x, s.body.translation().z))));
  }
  const mean = (a) => a.reduce((x, y) => x + y) / a.length;
  avg[power] = mean(falls);
  console.log(`power ${power}: fell ${falls.join('')} avg ${avg[power].toFixed(1)} | last knock ${mean(times).toFixed(1)}s | farthest ${mean(spread).toFixed(1)}`);
}

assert(avg[0.8] > avg[0.4] && avg[0.4] > avg[0], 'harder throws should knock more');
assert(avg[0.8] >= 5, 'a good hard throw should be a smash');
assert(avg[1] < 1, 'a wild throw should miss');
let t = performance.now();
const simT = await createSim(); t = performance.now(); simT.restack();
console.log('restack cost', (performance.now() - t).toFixed(1), 'ms');

// 3. Rebuilding: neat stacks stand in any order, sloppy ones fall.
const build = async (seed, slop) => {
  const rng = seeded(seed * 555), sim = await createSim(rng);
  const order = [...sim.stones].sort(() => rng() - 0.5);
  sim.stones.forEach((s) => s.body.setEnabled(false));
  let y = 0;
  for (const s of order) {
    sim.place(s, (rng() - 0.5) * 0.06 + slop * order.indexOf(s), y, 0);
    for (let i = 0; i < 90; i++) sim.step();
    y += s.h;
  }
  for (let i = 0; i < 360; i++) sim.step();
  return order.at(-1).body.translation().y > y - 0.3;
};
let neat = 0, sloppy = 0;
for (let k = 1; k <= 30; k++) { neat += await build(k, 0); sloppy += await build(k, 0.22); }
console.log(`rebuild: neat stood ${neat}/30, sloppy stood ${sloppy}/30`);
assert(neat === 30 && sloppy < 10);

// 4. Swipes: up throws, sideways and down don't, direction steers, faster is stronger.
const sw = (dx, dy, ms) => readSwipe([{ x: 0, y: 0, t: 0 }, { x: dx / 2, y: dy / 2, t: ms / 2 }, { x: dx, y: dy, t: ms }], 800);
assert.equal(sw(0, 200, 100), null);
assert.equal(sw(300, -50, 100), null);
assert.equal(readSwipe([{ x: 0, y: 0, t: 0 }], 800), null);
assert(sw(0, -200, 100).x === 0 && sw(40, -200, 100).x > 0 && sw(-40, -200, 100).x < 0);
assert(sw(0, -250, 100).power > sw(0, -100, 100).power);
const late = (gap) => readSwipe([{ x: 0, y: 0, t: 0 }, { x: 0, y: -100, t: 50 }, { x: 0, y: -200, t: 100 }, { x: 0, y: -200, t: 100 + gap }], 800);
assert.equal(late(50).power, sw(0, -200, 100).power, 'a slow lift must not weaken a flick');
assert.equal(late(150), null, 'stopping before letting go cancels the throw');
console.log('ok');
