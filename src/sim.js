// Physics only: no rendering or DOM, so test/sim.test.mjs can run it in Node.
import RAPIER from '@dimforge/rapier3d-compat';

export const STEP = 1 / 120;
export const GRAVITY = 14; // stronger than real: the stack is oversized, so this reads as snappy
export const BALL_R = 0.22;
export const HAND = { x: 0, y: 1, z: 8 }; // where the ball waits; the stack is at the origin

// The lane. Walls sit on these lines and keep every stone and the ball reachable.
export const LANE = { x: 4.4, zMin: -7, zMax: 9 };

// Collision groups. A stone is LOOSE once it has fallen and passes through the rebuilt stack,
// so debris leaning on the base can't blow the tower apart when a stone is placed next to it.
const FIXED = 1, STACK = 2, LOOSE = 4, BALL = 8;
const groups = (is, hits) => (is << 16) | hits;
const G_STACK = groups(STACK, FIXED | STACK | BALL);
const G_LOOSE = groups(LOOSE, FIXED | LOOSE | BALL);

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const lerp = (a, b, t) => a + (b - a) * t;

// Bottom to top: [radius, height]
const SIZES = [[0.66, 0.24], [0.6, 0.21], [0.55, 0.23], [0.5, 0.19], [0.45, 0.21], [0.4, 0.18], [0.34, 0.2]];

export async function createSim(rng = Math.random) {
  await RAPIER.init();
  const world = new RAPIER.World({ x: 0, y: -GRAVITY, z: 0 });
  world.timestep = STEP;
  world.numSolverIterations = 8;
  const events = new RAPIER.EventQueue(true);

  world.createCollider(RAPIER.ColliderDesc.cuboid(80, 1, 80).setTranslation(0, -1, 0).setFriction(0.9));
  for (const [hx, hz, x, z] of [
    [1, 20, LANE.x + 1, 0], [1, 20, -LANE.x - 1, 0], [20, 1, 0, LANE.zMin - 1], [20, 1, 0, LANE.zMax + 1],
  ]) world.createCollider(RAPIER.ColliderDesc.cuboid(hx, 12, hz).setTranslation(x, 12, z).setFriction(0.3).setRestitution(0.4));

  const stones = SIZES.map(([r, h], i) => {
    const body = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setAngularDamping(0.4).setCcdEnabled(true));
    const collider = world.createCollider(
      // Cylinders, not convex hulls: irregular hulls made 18 of 20 untouched stacks fall over.
      RAPIER.ColliderDesc.cylinder(h / 2, r).setDensity(4).setFriction(0.5).setRestitution(0.1), body);
    return { i, r, h, body, collider, home: null, vel: { x: 0, y: 0, z: 0 } };
  });

  const ball = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setCcdEnabled(true).setAngularDamping(0.5));
  const ballCollider = world.createCollider(
    RAPIER.ColliderDesc.ball(BALL_R).setMass(1.6).setFriction(0.6).setRestitution(0.55)
      .setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS), ball);
  ball.setEnabled(false);

  const still = { x: 0, y: 0, z: 0 };

  // Build a fresh stack. Each is slightly crooked in its own way, so identical throws fall
  // differently. It settles here, unseen: Rapier misses contacts between just-placed stones for
  // a few steps, which showed as a visible sag. `home` is the settled pose.
  function restack() {
    ball.setEnabled(false);
    let y = 0;
    for (const s of stones) {
      const a = rng() * Math.PI * 2;
      s.body.setEnabled(true);
      s.collider.setCollisionGroups(G_STACK);
      s.body.setTranslation({ x: (rng() - 0.5) * 0.09, y: y + s.h / 2, z: (rng() - 0.5) * 0.09 }, true);
      s.body.setRotation({ x: 0, y: Math.sin(a / 2), z: 0, w: Math.cos(a / 2) }, true);
      s.body.setLinvel(still, true);
      s.body.setAngvel(still, true);
      y += s.h;
    }
    for (let i = 0; i < 300; i++) {
      for (const s of stones) s.body.wakeUp();
      world.step(events);
    }
    events.clear();
    for (const s of stones) {
      s.home = { p: s.body.translation(), q: s.body.rotation() };
      s.vel = still;
    }
  }

  // Launch so the ball passes through `to`, travelling at `speed` along the ground.
  function throwBall(from, to, speed, mass = 1.6) {
    const dx = to.x - from.x, dz = to.z - from.z;
    const t = Math.max(Math.hypot(dx, dz), 0.1) / speed;
    ballCollider.setMass(mass);
    ball.setEnabled(true);
    ball.setTranslation(from, true);
    ball.setRotation({ x: 0, y: 0, z: 0, w: 1 }, true);
    ball.setLinvel({ x: dx / t, y: (to.y - from.y) / t + (GRAVITY * t) / 2, z: dz / t }, true);
    ball.setAngvel({ x: (dz / t) * 2, y: 0, z: (-dx / t) * 2 }, true);
  }

  // How upright a stone is: 1 flat, 0 on its edge.
  function flatness(s) {
    const q = s.body.rotation();
    return Math.abs(1 - 2 * (q.x * q.x + q.z * q.z));
  }

  // A stone leaves the stack. `burst` hops it clear of (x, z).
  function loosen(s, x, z, burst) {
    s.collider.setCollisionGroups(G_LOOSE);
    if (!burst) return;
    const p = s.body.translation();
    let dx = p.x - x, dz = p.z - z;
    if (Math.hypot(dx, dz) < 0.2) { const a = rng() * Math.PI * 2; dx = Math.cos(a); dz = Math.sin(a); }
    const k = (2.6 + rng() * 2.4) / Math.hypot(dx, dz);
    s.body.setLinvel({ x: dx * k, y: 2.4 + rng() * 1.6, z: dz * k }, true);
    s.body.setAngvel({ x: rng() * 8 - 4, y: 0, z: rng() * 8 - 4 }, true);
  }

  // Set a stone down flat with its underside at height y.
  function place(s, x, y, z) {
    const a = rng() * Math.PI * 2;
    s.body.setEnabled(true);
    s.collider.setCollisionGroups(G_STACK);
    s.body.setTranslation({ x, y: y + s.h / 2, z }, true);
    s.body.setRotation({ x: 0, y: Math.sin(a / 2), z: 0, w: Math.cos(a / 2) }, true);
    s.body.setLinvel(still, true);
    s.body.setAngvel(still, true);
    s.vel = still;
  }

  // One fixed step. Returns what happened, for sound and effects.
  function step() {
    world.step(events);
    const out = { ballHitStone: false, ballBounced: false, knocks: [] };
    events.drainCollisionEvents((a, b, started) => {
      if (!started) return;
      const other = a === ballCollider.handle ? b : a;
      if (stones.some((s) => s.collider.handle === other)) out.ballHitStone = true;
      else out.ballBounced = true;
    });
    for (const s of stones) {
      if (!s.body.isEnabled()) continue;
      const v = s.body.linvel();
      const jolt = Math.hypot(v.x - s.vel.x, v.y - s.vel.y, v.z - s.vel.z); // sudden change = knock
      if (jolt > 0.7) out.knocks.push({ jolt, size: s.r });
      s.vel = v;
    }
    return out;
  }

  // Fallen = dropped from its height. A tower that merely slid sideways is still standing.
  // The bottom stone can't drop, so it counts once it has been shoved off its spot.
  const isDown = (s) => {
    const p = s.body.translation();
    return s.i ? s.home.p.y - p.y > 0.12 : Math.hypot(p.x - s.home.p.x, p.z - s.home.p.z) > 0.5;
  };
  const knocked = () => stones.filter(isDown).length;
  const standingTop = () => Math.max(0, ...stones.filter((s) => !isDown(s)).map((s) => s.home.p.y + s.h / 2));

  restack();
  return { world, stones, ball, restack, throwBall, step, knocked, standingTop, flatness, loosen, place };
}

// A soft throw lobs and taps the top; a hard one flies flat and takes out the base. The last bit
// of power is wild and climbs over the ~1.46 tall stack.
export function throwFor(power) {
  const good = Math.min(power / 0.88, 1), wild = clamp((power - 0.88) / 0.12, 0, 1);
  return { speed: lerp(11, 24, power), y: lerp(1.2, 0.32, good) + wild * 1.6 };
}

// Turn the end of a swipe into a throw. samples: [{x, y, t(ms)}] in pixels, oldest first.
// Direction aims, flick speed sets power. Returns null when it wasn't really a throw.
export function readSwipe(samples, screenH) {
  // The finger lifts a moment after its last movement. Don't count that gap as slow swiping,
  // unless it's long enough to be a deliberate stop.
  const [prev, up_] = samples.slice(-2);
  if (up_ && up_.x === prev.x && up_.y === prev.y && up_.t - prev.t < 70) samples = samples.slice(0, -1);
  const end = samples.at(-1);
  const recent = samples.filter((s) => end.t - s.t <= 140);
  const start = recent[0];
  const dt = (end.t - start.t) / 1000;
  const dx = end.x - start.x;
  const up = start.y - end.y;
  if (dt <= 0 || up < 12 || up < Math.abs(dx) * 0.5) return null;
  const v = Math.hypot(dx, up) / screenH / dt; // screen heights per second
  if (v < 0.35) return null;
  const power = clamp((v - 0.4) / 4.6, 0, 1);
  return {
    power,
    x: (dx / up) * 3, // less than the true on-screen angle on purpose: gentle aim assist
    ...throwFor(power),
  };
}
