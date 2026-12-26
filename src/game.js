// The rules of the match: no rendering, input devices or sound. test/game.test.mjs plays it with bots.
import { STEP, HAND, LANE, throwFor } from './sim.js';

export const NEED = 4;        // stones that must fall before the rebuild starts
export const THROWS = 3;
export const KIDS = 3;
export const PLACE_R = 1.35;  // stand this close to the stack to place a stone
const START_Z = 5; // where a kid runs in from
const DASH_TIME = 0.26, DASH_SPEED = 11, DASH_COOLDOWN = 1.1;

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

// Everything that gets harder, in one place.
export function difficulty(round) {
  const r = round - 1;
  return {
    fielders: Math.min(5, 2 + Math.ceil(r / 2)),
    run: Math.min(5, 3.2 + r * 0.25),
    windup: Math.max(0.4, 1.05 - r * 0.1),
    speed: Math.min(18, 8.5 + r),
    lead: Math.min(1, r * 0.2), // how well they aim where you're going, not where you are
    lock: Math.max(0.06, 0.24 - r * 0.025), // aim freezes this long before release: your cue to sidestep
    range: Math.min(8.5, 5.5 + r * 0.4),
    think: Math.max(0.1, 0.5 - r * 0.06), // pause between catching and doing something
  };
}

const actor = (x, z, face = Math.PI) => ({ x, z, px: x, pz: z, vx: 0, vz: 0, face });

export function createGame(sim, rng = Math.random) {
  const g = {
    phase: 'idle', // idle | aim | flight | rebuild | out | won | over
    round: 0, score: 0, kids: KIDS, throws: THROWS, fallen: 0, time: 0, clock: 0,
    player: { ...actor(0, HAND.z), carry: null, dash: 0, cool: 0, safe: 0 },
    fielders: [], stack: [], anchor: { x: 0, z: 0 },
    ball: { state: 'hand', by: -1, to: -1, live: false, age: 0, near: false }, // hand | loose | held | air
    events: [], hit: false,
  };
  const { player, ball } = g;
  let d = difficulty(1), placeT = 0, quiet = 0, passes = 0;
  const emit = (type, data = {}) => g.events.push({ type, ...data });
  const go = (phase) => { g.phase = phase; g.time = 0; };

  g.start = () => { g.score = 0; g.round = 0; g.kids = KIDS; nextRound(); };

  function nextRound() {
    g.round++;
    d = difficulty(g.round);
    g.throws = THROWS;
    g.fielders = Array.from({ length: d.fielders }, (_, i) => {
      const a = (i + 0.5) / d.fielders;
      return { ...actor((a - 0.5) * 7, -3 - (i % 2) * 1.6, 0), wind: 0, wait: 0, aim: null, mood: rng(), hands: 0 };
    });
    setStack();
    emit('round', { round: g.round });
  }

  function setStack() {
    sim.restack();
    g.stack = [];
    g.fallen = 0;
    readyBall();
    emit('restack');
  }

  function readyBall() {
    sim.ball.setEnabled(false);
    Object.assign(ball, { state: 'hand', by: -1, to: -1, live: false });
    Object.assign(player, actor(0, HAND.z), { carry: null, dash: 0, cool: 0, safe: 0 });
    g.hit = false;
    go('aim');
  }

  // aim: { x, power } from the swipe
  g.throwAt = (from, aim) => {
    if (g.phase !== 'aim') return;
    let { y, speed } = throwFor(aim.power);
    // A soft lob aims at the top; after a partial hit the top is lower. Wild throws still fly over.
    if (aim.power <= 0.9) y = Math.min(y, Math.max(sim.standingTop() - 0.12, 0.3));
    sim.throwBall(from, { x: aim.x, y, z: 0 }, speed);
    g.throws--;
    ball.state = 'loose';
    ball.age = 0;
    quiet = 0;
    go('flight');
    emit('throw', { power: aim.power });
  };

  function endThrow() {
    const before = g.fallen;
    g.fallen = Math.max(before, sim.knocked());
    emit('result', { fallen: g.fallen, gained: g.fallen - before, hit: g.hit });
    if (g.fallen >= NEED) return startRebuild();
    if (g.throws > 0) return readyBall();
    loseKid('throws');
  }

  function startRebuild() {
    const base = sim.stones[0], bp = base.body.translation();
    const baseOk = sim.flatness(base) > 0.95 && bp.y < base.h && Math.hypot(bp.x, bp.z) < 2;
    g.anchor = baseOk ? { x: bp.x, z: bp.z } : { x: 0, z: 0 };
    g.stack = [];
    for (const s of sim.stones) {
      const standing = baseOk && (s === base || s.home.p.y - s.body.translation().y < 0.12);
      if (standing) g.stack.push(track(s));
      else sim.loosen(s, g.anchor.x, g.anchor.z, near(s));
    }
    g.score += g.fallen * 10;
    g.clock = 0;
    Object.assign(player, actor(0, START_Z), { safe: 1.2 });
    placeT = 0;
    ball.age = 1;
    go('rebuild');
    emit('rebuild', { fallen: g.fallen });
  }

  const near = (s) => { const p = s.body.translation(); return Math.hypot(p.x - g.anchor.x, p.z - g.anchor.z) < 1.6; };
  const track = (s) => ({ s, y: s.body.translation().y });
  g.topOf = () => { // where the next stone rests
    const t = g.stack.at(-1);
    if (!t) return { x: g.anchor.x, y: 0, z: g.anchor.z };
    const p = t.s.body.translation();
    return { x: p.x, y: p.y + t.s.h / 2, z: p.z };
  };

  function loseKid(why) {
    if (player.carry) {
      sim.place(player.carry, player.x, 0.5, player.z);
      sim.loosen(player.carry, player.x, player.z, false);
      player.carry = null;
    }
    g.kids--;
    g.outWhy = why;
    go('out');
    emit('out', { why, kids: g.kids });
  }

  function afterOut() {
    if (g.kids <= 0) { sim.ball.setEnabled(ball.state !== 'held'); go('over'); return emit('over', { score: g.score, round: g.round }); }
    if (g.outWhy === 'throws') { g.throws = THROWS; return setStack(); }
    Object.assign(player, actor(0, START_Z), { dash: 0, cool: 0, safe: 2 });
    for (const f of g.fielders) { f.wind = 0; f.wait = 0.8; }
    go('rebuild');
    emit('swap');
  }

  // ---------- Player ----------
  function movePlayer(input) {
    const p = player;
    p.cool -= STEP; p.safe -= STEP;
    const len = Math.hypot(input.x, input.z);
    const nx = len > 0.01 ? input.x / len : 0, nz = len > 0.01 ? input.z / len : 0;
    if (input.dash && p.dash <= 0 && p.cool <= 0) {
      p.dash = DASH_TIME; p.cool = DASH_COOLDOWN;
      p.dx = len > 0.01 ? nx : Math.sin(p.face);
      p.dz = len > 0.01 ? nz : Math.cos(p.face);
      emit('dash');
    }
    if (p.dash > 0) {
      p.dash -= STEP;
      p.vx = p.dx * DASH_SPEED; p.vz = p.dz * DASH_SPEED;
    } else {
      const top = (p.carry ? 5.1 - p.carry.r : 5.4) * Math.min(len, 1);
      const k = 1 - Math.exp(-STEP * 14);
      p.vx += (nx * top - p.vx) * k;
      p.vz += (nz * top - p.vz) * k;
    }
    advance(p, 0.95);
    if (len > 0.15) p.face = turn(p.face, Math.atan2(nx, nz), STEP * 14);

    if (!p.carry) {
      const s = sim.stones.find((s) => s.body.isEnabled() && !g.stack.some((t) => t.s === s)
        && dist(s.body.translation(), p) < 0.75 && s.body.translation().y < 0.7);
      if (s) { p.carry = s; s.body.setEnabled(false); placeT = 0; emit('grab'); }
    } else if (dist(p, g.anchor) < PLACE_R) {
      // Slow down to set it neatly; barge through and it lands crooked.
      placeT += STEP;
      const v = Math.hypot(p.vx, p.vz);
      if ((v < 1.6 && placeT > 0.1) || placeT > 0.3) placeStone(v);
    } else placeT = 0;
  }

  function placeStone(v) {
    const s = player.carry, top = g.topOf(), neat = v < 1.6;
    // Neat stones pull the tower back towards its centre; sloppy ones add to the lean.
    const slip = neat ? 0 : clamp(v / 5, 0.4, 1.2) * 0.17;
    const x = neat ? top.x + clamp(g.anchor.x - top.x, -0.08, 0.08) : top.x + (player.vx / v) * slip;
    const z = neat ? top.z + clamp(g.anchor.z - top.z, -0.08, 0.08) : top.z + (player.vz / v) * slip;
    sim.place(s, x, top.y, z);
    g.stack.push(track(s));
    player.carry = null;
    quiet = 0;
    const gain = neat ? 20 : 10;
    g.score += gain;
    emit('place', { neat, count: g.stack.length, gain, x, y: top.y, z });
  }

  function watchStack() {
    const i = g.stack.findIndex((t) => t.y - t.s.body.translation().y > 0.12 || sim.flatness(t.s) < 0.85);
    if (i < 0) return;
    const gone = g.stack.splice(i);
    for (const t of gone) sim.loosen(t.s, g.anchor.x, g.anchor.z, near(t.s));
    if (!g.stack.length) g.anchor = { x: 0, z: 0 };
    emit('topple', { count: gone.length });
  }

  // ---------- Fielders ----------
  function moveFielders() {
    const bp = sim.ball.translation(), fs = g.fielders;
    if (ball.state === 'loose') {
      // Chase with the nearest, sticking with the current chaser unless another is clearly closer.
      let best = 0;
      const cost = (i) => dist(fs[i], bp) - (i === ball.by ? 0.8 : 0) + (fs[i].wait > 0 ? 3 : 0);
      for (let i = 1; i < fs.length; i++) if (cost(i) < cost(best)) best = i;
      ball.by = best;
    }
    fs.forEach((f, i) => {
      f.wait -= STEP;
      f.hands = Math.max(0, f.hands - STEP);
      let goal = null;
      if (ball.state === 'held' && ball.by === i) return holdBall(f, i);
      if (ball.state === 'loose' && ball.by === i) {
        const v = sim.ball.linvel();
        goal = { x: bp.x + v.x * 0.25, z: bp.z + v.z * 0.25 };
      } else if (ball.state === 'air' && ball.to === i) goal = bp;
      else goal = post(f, i);
      if (f.wait > 0 && ball.to !== i) goal = f;
      const dx = goal.x - f.x, dz = goal.z - f.z, l = Math.hypot(dx, dz);
      const v = l < 0.15 ? 0 : d.run * Math.min(1, l);
      const k = 1 - Math.exp(-STEP * 8);
      f.vx += ((l ? dx / l : 0) * v - f.vx) * k;
      f.vz += ((l ? dz / l : 0) * v - f.vz) * k;
      for (const o of fs) { // keep apart
        const s = dist(f, o);
        if (o !== f && s < 0.9 && s > 0.01) { f.vx += (f.x - o.x) / s * 0.2; f.vz += (f.z - o.z) / s * 0.2; }
      }
      advance(f, 0.9);
      const look = v > 0.6 ? Math.atan2(f.vx, f.vz) : Math.atan2(player.x - f.x, player.z - f.z);
      f.face = turn(f.face, look, STEP * 9);
      if ((ball.state === 'loose' && ball.age > 0.35 && f.wait <= 0) || (ball.state === 'air' && ball.to === i && ball.age > 0.15))
        if (dist(f, bp) < 0.75 && bp.y < 2) catchBall(f, i);
    });
  }

  // Spread around the stack, shifting towards the player's side.
  function post(f, i) {
    const n = g.fielders.length;
    const a = Math.atan2(player.x - g.anchor.x, player.z - g.anchor.z) * 0.5 + ((i + 0.5) / n) * Math.PI * 2 + f.mood;
    const pull = clamp((player.z - g.anchor.z) * 0.35, -2, 2.5); // follow the player up and down the lane
    return { x: clamp(g.anchor.x + Math.sin(a) * 3.4, -LANE.x + 0.5, LANE.x - 0.5), z: g.anchor.z + pull + Math.cos(a) * 4.2 };
  }

  function catchBall(f, i) {
    Object.assign(ball, { state: 'held', by: i, to: -1, live: false });
    sim.ball.setEnabled(false);
    f.wind = 0;
    f.vx = f.vz = 0;
    f.wait = d.think * (0.7 + rng() * 0.6);
    f.pass = null;
    emit('catch');
  }

  // Whoever holds the ball must stand still: pass it closer, or wind up and throw.
  function holdBall(f, i) {
    f.vx = f.vz = 0;
    f.px = f.x; f.pz = f.z;
    f.face = turn(f.face, Math.atan2(player.x - f.x, player.z - f.z), STEP * 8);
    if (f.wind <= 0) {
      if (f.wait > 0 || player.safe > 0.3) return;
      const far = dist(f, player);
      const mate = g.fielders.map((m, j) => ({ j, m, s: dist(m, player) })).filter((o) => o.j !== i && o.s > 1.5).sort((a, b) => a.s - b.s)[0];
      if (mate && passes < 2 && (far > d.range || (mate.s < far - 1.5 && rng() < 0.6))) return passTo(f, mate);
      f.wind = d.windup;
      passes = 0;
      emit('windup');
    }
    f.wind -= STEP;
    if (f.wind > d.lock || !f.aim) {
      const t = dist(f, player) / d.speed + d.lock;
      f.aim = { x: player.x + player.vx * t * d.lead, z: player.z + player.vz * t * d.lead };
    }
    if (f.wind <= 0) {
      const to = { ...f.aim, y: 0.75 };
      launch(f, to, d.speed, true, -1);
      f.aim = null;
      f.wind = 0;
      f.wait = 0.7;
      emit('shot');
    }
  }

  function passTo(f, { j, m }) {
    launch(f, { x: m.x, z: m.z, y: 1.1 }, 8.5, false, j);
    f.wait = 0.4;
    passes++;
    emit('pass');
  }

  function launch(f, to, speed, live, mate) {
    const l = Math.max(dist(f, to), 0.1);
    sim.throwBall({ x: f.x + (to.x - f.x) / l * 0.4, y: 1.35, z: f.z + (to.z - f.z) / l * 0.4 }, to, speed, 0.35);
    Object.assign(ball, { state: 'air', by: -1, to: mate, live, age: 0, near: false });
    f.hands = 0.3;
  }

  function watchBall(bounced) {
    if (ball.state !== 'air' && ball.state !== 'loose') return;
    ball.age += STEP;
    const bp = sim.ball.translation(), gap = dist(bp, player);
    if (ball.live) {
      if (gap < 0.5 && bp.y < 1.75) {
        if (player.dash > 0 || player.safe > 0) ball.near = true;
        else { ball.live = false; ball.state = 'loose'; emit('hit', { x: bp.x, y: bp.y, z: bp.z }); return loseKid('hit'); }
      } else if (gap < 1.05) ball.near = true;
      const v = sim.ball.linvel();
      const passed = (bp.x - player.x) * v.x + (bp.z - player.z) * v.z > 0;
      if (ball.near && passed && gap > 0.5) {
        ball.live = false; // it's behind them now
        g.score += 15;
        emit('dodge', { gain: 15 });
      }
      if (bounced || ball.age > 2) ball.live = false; // only a ball on the full counts
    }
    if (ball.state === 'air' && ball.age > (ball.to < 0 ? 0.35 : 1.4)) { ball.state = 'loose'; ball.to = -1; }
    // Dash through a loose ball to kick it away.
    if (player.dash > 0 && ball.state === 'loose' && gap < 0.8 && bp.y < 0.9 && ball.age > 0.2) {
      sim.ball.setLinvel({ x: player.dx * 11, y: 3, z: player.dz * 11 }, true);
      ball.age = 0;
      g.score += 5;
      emit('kick', { gain: 5 });
    }
  }

  // ---------- Shared ----------
  function advance(a, gap) {
    a.px = a.x; a.pz = a.z;
    a.x = clamp(a.x + a.vx * STEP, -LANE.x + 0.35, LANE.x - 0.35);
    a.z = clamp(a.z + a.vz * STEP, LANE.zMin + 0.35, LANE.zMax - 0.35);
    const s = dist(a, g.anchor);
    if (s < gap && s > 0.001) { // slide around the stack
      a.x = g.anchor.x + (a.x - g.anchor.x) / s * gap;
      a.z = g.anchor.z + (a.z - g.anchor.z) / s * gap;
    }
  }
  function turn(from, to, k) {
    const diff = Math.atan2(Math.sin(to - from), Math.cos(to - from));
    return from + diff * Math.min(1, k);
  }

  // One fixed step. input: { x, z, dash } with x, z in -1..1.
  g.step = (input) => {
    if (g.phase === 'idle' || g.phase === 'aim') return;
    g.time += STEP;
    const e = sim.step();
    for (const k of e.knocks) emit('knock', k);
    if (e.ballBounced) emit('bounce');

    if (g.phase === 'flight') {
      if (e.ballHitStone && !g.hit) { g.hit = true; g.time = 0; emit('impact'); }
      quiet = e.knocks.length ? 0 : quiet + STEP;
      if (g.hit ? (g.time > 1 && quiet > 0.35) || g.time > 2.5 : g.time > 1.5) endThrow();
    } else if (g.phase === 'rebuild') {
      g.clock += STEP;
      movePlayer(input);
      watchStack();
      moveFielders();
      watchBall(e.ballBounced);
      quiet += STEP;
      if (g.phase === 'rebuild' && g.stack.length === sim.stones.length && quiet > 0.7) {
        const bonus = Math.max(0, Math.round(60 - g.clock)) * 2 + g.round * 50;
        g.score += bonus;
        if (g.kids < KIDS && g.round % 2 === 0) g.kids++; // a teammate returns every second round
        ball.live = false;
        go('won');
        emit('won', { bonus, time: g.clock });
      }
    } else if (g.phase === 'out') {
      if (g.time > 1.4) afterOut();
    } else if (g.phase === 'won') {
      if (g.time > 3) nextRound();
    }
  };
  return g;
}
