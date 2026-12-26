// Bots play whole matches through the real rules, checking nothing gets stuck and that
// difficulty climbs: standing still loses, a careful player clears early rounds, later rounds bite.
// Usage: node test/game.test.mjs [matches per bot]. Each bot runs in its own process.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createSim, HAND, STEP } from '../src/sim.js';
import { createGame } from '../src/game.js';

const seeded = (s) => () => ((s = (s * 16807) % 2147483647) / 2147483647);
const LIMIT = 900; // simulated seconds; nothing should take this long
const D = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

const bots = {
  idle: () => ({ x: 0, z: 0 }),
  // Runs for stones, never dodges, barges through the stack.
  reckless: (g, sim) => seek(g, sim, false),
  // Reacts to throws after a human-ish delay, slows down to place.
  careful: (g, sim, m) => {
    const w = g.fielders.find((f) => f.wind > 0);
    m.seen = w || g.ball.live ? (m.seen ?? 0) + STEP : 0;
    if (m.seen > 0.3) {
      const from = w ?? sim.ball.translation(), p = g.player, l = D(from, p) || 1;
      const nx = -(p.z - from.z) / l, nz = (p.x - from.x) / l;
      m.side ??= p.x * nx > 0 ? -1 : 1;
      return { x: nx * m.side, z: nz * m.side, dash: g.ball.live && D(from, p) < 2.6 };
    }
    m.side = undefined;
    return seek(g, sim, true);
  },
  // A first-timer: slow to react, ignores a third of throws, never dashes, sometimes barges in.
  casual: (g, sim, m, rng) => {
    const w = g.fielders.find((f) => f.wind > 0);
    if (!w && !g.ball.live) { m.seen = 0; m.skip = rng() < 0.35; m.side = rng() < 0.5 ? 1 : -1; m.neat ??= true; }
    else m.seen += STEP;
    if (m.seen > 0.5 && !m.skip) {
      const from = w ?? sim.ball.translation(), p = g.player, l = D(from, p) || 1;
      return { x: -(p.z - from.z) / l * m.side, z: (p.x - from.x) / l * m.side };
    }
    return seek(g, sim, g.stack.length % 3 !== 0);
  },
};
function seek(g, sim, neat) {
  const p = g.player;
  let to = g.anchor;
  if (!p.carry) {
    const loose = sim.stones.filter((s) => s.body.isEnabled() && !g.stack.some((t) => t.s === s)).map((s) => s.body.translation());
    if (!loose.length) return { x: 0, z: 0 };
    to = loose.sort((a, b) => D(a, p) - D(b, p))[0];
  } else if (neat && D(p, g.anchor) < 1.25) return { x: 0, z: 0 };
  const l = D(to, p) || 1;
  return { x: (to.x - p.x) / l, z: (to.z - p.z) / l };
}

async function play(bot, seed, maxRound = 12) {
  const rng = seeded(seed * 4321), sim = await createSim(rng), g = createGame(sim, rng), m = {}, count = {};
  const clears = [], outs = {};
  g.start();
  let t = 0;
  for (; g.phase !== 'over' && g.round <= maxRound && t < LIMIT; t += STEP) {
    if (g.phase === 'aim') g.throwAt(HAND, { x: (rng() - 0.5) * 0.8, power: 0.35 + rng() * 0.5 });
    g.step(g.phase === 'rebuild' ? bots[bot](g, sim, m, rng) : { x: 0, z: 0 });
    for (const e of g.events) {
      count[e.type] = (count[e.type] ?? 0) + 1;
      if (e.type === 'won') clears.push(e.time);
      if (e.type === 'out') outs[g.round] = (outs[g.round] ?? 0) + 1;
    }
    g.events.length = 0;
    for (const a of [g.player, ...g.fielders]) assert(Number.isFinite(a.x + a.z), 'actor position broke');
  }
  return { round: g.round, score: g.score, t, count, clears, outs, stuck: t >= LIMIT };
}

const N = +(process.argv[2] ?? 8), only = process.argv[3];
if (only) {
  const rs = [];
  for (let k = 1; k <= N; k++) rs.push(await play(only, k));
  const mean = (f) => rs.reduce((a, r) => a + f(r), 0) / rs.length;
  const c = (k) => mean((r) => r.count[k] ?? 0).toFixed(1);
  const cl = rs.flatMap((r) => r.clears);
  const rounds = mean((r) => r.round);
  console.log(JSON.stringify({ only, rounds, stuck: rs.some((r) => r.stuck), line: `${only.padEnd(9)} rounds ${rs.map((r) => r.round).join(' ')} | score ${mean((r) => r.score).toFixed(0)} len ${mean((r) => r.t).toFixed(0)}s clear ${(cl.reduce((a, b) => a + b, 0) / (cl.length || 1)).toFixed(0)}s | shots ${c('shot')} hits ${c('hit')} dodges ${c('dodge')} passes ${c('pass')} topples ${c('topple')} kicks ${c('kick')}` }));
} else {
  // The same soft throw, repeated, must keep making progress on the shrinking stack.
  for (let k = 1; k <= 6; k++) {
    const sim = await createSim(seeded(k * 99)), g = createGame(sim, seeded(k));
    g.start();
    const down = [];
    for (let i = 0; i < 9000 && down.length < 3 && g.phase !== 'rebuild'; i++) {
      if (g.phase === 'aim') g.throwAt(HAND, { x: 0, power: 0.15 });
      g.step({ x: 0, z: 0 });
      for (const e of g.events.splice(0)) if (e.type === 'result') down.push(e.fallen);
    }
    assert(down.at(-1) >= 3 && (down.length < 2 || down[1] > down[0]), `soft throws stalled: ${down}`);
  }
  const res = {};
  await Promise.all(Object.keys(bots).map((bot) => new Promise((ok, fail) =>
    execFile(process.execPath, [fileURLToPath(import.meta.url), N, bot], (err, out) => {
      if (err) return fail(err);
      const r = JSON.parse(out);
      console.log(r.line);
      if (r.stuck) return fail(new Error(`${bot}: a match never ended`));
      res[bot] = r.rounds;
      ok();
    }))));
  assert(res.idle === 1, 'standing still should never clear a round');
  assert(res.careful > res.reckless, 'dodging and care should pay off');
  assert(res.casual >= 2 && res.casual <= 6, 'a first-timer should see round 2 but not coast');
  assert(res.careful > 2.5, 'early rounds should be clearable');
  console.log('ok');
}
