// Ties it together: input -> game rules -> what you see and hear.
import * as THREE from 'three';
import './style.css';
import { createSim, readSwipe, STEP, HAND } from './sim.js';
import { createGame, difficulty, KIDS, THROWS, NEED, PLACE_R } from './game.js';
import { buildLane, makeStone, makeBall, makeKid, animateKid, makeParticles } from './world.js';
import * as audio from './audio.js';

const $ = (id) => document.getElementById(id);
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const { clamp, lerp } = THREE.MathUtils;
const damp = (rate, dt) => 1 - Math.exp(-rate * dt);
const store = { // private mode can block localStorage
  get: (k) => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* scores just won't persist */ } },
};
const canvas = $('c');
$('title').close(); // it is open in the HTML so there is something to see while this file loads
$('title').showModal();

const [sim] = await Promise.all([createSim(), document.fonts.load('800 20px "Baloo 2"', 'लगोरी').catch(() => {})]);
const game = createGame(sim);
const { player, ball } = game;

// ---------- Scene ----------
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
let pixelRatio = Math.min(devicePixelRatio, 1.5);
renderer.shadowMap.enabled = true;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 120);
buildLane(scene);
const dust = makeParticles(scene);
const DUST = ['#e9bd8c', '#d9a673', '#f3d3a8'], PETALS = ['#ff8c1a', '#ffc53d', '#e84a5f', '#fff3df'];

const flat = (geo, color, opacity = 1) => {
  const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false }));
  m.rotation.x = -Math.PI / 2;
  m.position.y = 0.012;
  scene.add(m);
  return m;
};
const zone = flat(new THREE.RingGeometry(PLACE_R - 0.07, PLACE_R, 56), 0xfff3df);
const underfoot = flat(new THREE.RingGeometry(0.42, 0.52, 32), 0x2fc4b2);
const aimLine = flat(new THREE.PlaneGeometry(0.34, 1).translate(0, 0.5, 0), 0xff2a12, 0.6);
const aimSpot = flat(new THREE.RingGeometry(0.38, 0.55, 28), 0xff2a12, 0.9);

// A physics body and its mesh; drawn blended between the last two steps, which keeps slow motion smooth.
const view = (body, mesh) => {
  scene.add(mesh);
  return { body, mesh, p0: new THREE.Vector3(), q0: new THREE.Quaternion(), p1: new THREE.Vector3(), q1: new THREE.Quaternion() };
};
function snapshot(v) {
  v.p0.copy(v.p1); v.q0.copy(v.q1);
  v.p1.copy(v.body.translation()); v.q1.copy(v.body.rotation());
}
const settle = (v) => { snapshot(v); snapshot(v); };
const draw = (v, t) => { v.mesh.position.lerpVectors(v.p0, v.p1, t); v.mesh.quaternion.slerpQuaternions(v.q0, v.q1, t); };
const stones = sim.stones.map((s) => ({ ...view(s.body, makeStone(s.r, s.h, s.i)), s, mark: flat(new THREE.RingGeometry(s.r + 0.1, s.r + 0.17, 28), 0xffc53d) }));
const ballView = view(sim.ball, makeBall());
stones.forEach((v) => { settle(v); draw(v, 1); });

const TEAM = [{ shirt: '#17a398', shorts: '#fff3df', band: '#ffffff' }, { shirt: '#2f7fd1', shorts: '#fff3df', band: '#ffffff', skin: '#8a5433' }, { shirt: '#27b36a', shorts: '#fff3df', band: '#ffffff', skin: '#c08457' }];
const RIVALS = [['#c2344d', '#3a2233'], ['#d8572a', '#33262a'], ['#a12d6b', '#2b2233'], ['#c2344d', '#4a2413'], ['#d8572a', '#2b2233']];
const team = TEAM.map((c) => makeKid(c)), rivals = RIVALS.map(([shirt, shorts], i) => makeKid({ shirt, shorts, skin: ['#a9683f', '#8a5433', '#c08457'][i % 3] }));
[...team, ...rivals].forEach((k) => { k.root.visible = false; scene.add(k.root); });

// ---------- HUD ----------
const hintEl = $('hint'), bigEl = $('big');
let bigUntil = 0, now = performance.now() / 1000;
const say = (t) => { if (hintEl.textContent !== t) hintEl.textContent = t; };
function big(text, secs = 1.4) {
  bigEl.textContent = text;
  bigEl.classList.remove('show');
  void bigEl.offsetWidth; // restart the pop
  bigEl.classList.add('show');
  bigUntil = now + secs;
}
const tmp = new THREE.Vector3();
function float(text, x, y, z) {
  tmp.set(x, y, z).project(camera);
  const el = document.createElement('span');
  el.textContent = text;
  el.style.left = `${clamp((tmp.x + 1) / 2, 0.15, 0.85) * innerWidth}px`;
  el.style.top = `${clamp((1 - tmp.y) / 2, 0.15, 0.9) * innerHeight}px`;
  $('floats').append(el);
  setTimeout(() => el.remove(), 900);
}
$('tower').innerHTML = sim.stones.map((s) => `<i style="width:${Math.round(s.r * 66)}px"></i>`).join('');
function hud() {
  $('score').textContent = game.score;
  $('round').textContent = `Round ${game.round}`;
  const row = (n, of, cls) => Array.from({ length: of }, (_, i) => `<i class="${cls}${i < n ? '' : ' off'}"></i>`).join('');
  const aiming = game.phase === 'aim' || game.phase === 'flight';
  $('pips').innerHTML = row(game.kids, KIDS, 'kid') + (aiming ? '<i class="gap"></i>' + row(game.throws, THROWS, '') : '');
  $('pips').setAttribute('aria-label', `${game.kids} players left${aiming ? `, ${game.throws} throws left` : ''}`);
  const up = aiming ? sim.stones.length - game.fallen : game.stack.length;
  [...$('tower').children].forEach((el, i) => el.classList.toggle('on', i < up));
}

// First-match coaching: each tip shows until the player does the thing.
const touch = matchMedia('(pointer: coarse)').matches;
const learned = new Set((store.get('lagori-tips') ?? '').split(',').filter(Boolean));
const learn = (k) => { if (!learned.has(k)) { learned.add(k); store.set('lagori-tips', [...learned].join(',')); } };
const TIPS = {
  throw: `Flick up! Knock down ${NEED} or more`,
  run: touch ? 'Drag anywhere to run. Touch a stone to pick it up' : 'Run with WASD or arrow keys. Touch a stone to pick it up',
  place: touch ? 'Carry it to the ring, then lift your thumb to place it neatly' : 'Carry it to the ring, then stop to place it neatly',
  dodge: touch ? 'Red line = a throw is coming. Move! Tap to dash' : 'Red line = a throw is coming. Move! Space to dash',
};
function coach() {
  const tip = (k) => (learned.has(k) ? '' : TIPS[k]);
  if (game.phase === 'aim') return tip('throw');
  if (game.phase !== 'rebuild') return '';
  if (game.fielders.some((f) => f.wind > 0) && !learned.has('dodge')) return TIPS.dodge;
  return player.carry ? tip('place') : tip('run');
}

// ---------- Feel: one owner each for game speed and camera shake ----------
let freezeUntil = 0, slowUntil = 0, slow = 1, speed = 1, trauma = 0, shakeT = 0, punch = 0;
function slowmo(freeze, secs, scale) {
  freezeUntil = Math.max(freezeUntil, now + freeze);
  slowUntil = Math.max(slowUntil, now + freeze + secs);
  slow = scale;
}
function timeScale(dt) {
  if (now < freezeUntil) speed = 0.02;
  else if (now < slowUntil) speed = slow;
  else speed = Math.min(1, speed + dt * 2.5);
  return speed;
}
const shake = (a) => { trauma = Math.min(1, trauma + a); };
const buzz = (ms) => navigator.vibrate?.(ms);

let power = 0, rewindT = 1, overAt = 0;
const on = {
  round: ({ round }) => {
    big(`Round ${round}`, 1.3);
    if (round > 1 && difficulty(round).fielders > difficulty(round - 1).fielders) setTimeout(() => float('New opponent!', 0, 2.4, -3), 700);
  },
  restack: () => { // stones glide from where they lay to the new stack
    for (const v of stones) {
      v.p0.copy(v.mesh.position); v.q0.copy(v.mesh.quaternion);
      v.p1.copy(v.body.translation()); v.q1.copy(v.body.rotation());
    }
    rewindT = 0;
    audio.rewind();
  },
  throw: () => { audio.whoosh(power); learn('throw'); },
  impact: () => {
    slowmo(0.04 + power * 0.05, 0.35 + power * 0.45, 0.2);
    shake(0.35 + power * 0.6);
    punch = 1;
    audio.smash(power);
    buzz(30 + power * 40);
    dust.emit(26, sim.ball.translation(), { colors: DUST, speed: 4, up: 3, size: 0.085, life: 0.8 });
  },
  result: ({ fallen, gained, hit }) => {
    if (!gained) big(hit ? 'Too soft!' : power > 0.88 ? 'Too wild!' : 'Missed!');
    else if (fallen < NEED) big(`${fallen} down, ${NEED - fallen} to go`);
    if (!gained || fallen < NEED) audio.crowd(false);
  },
  rebuild: ({ fallen }) => {
    big(fallen >= 6 ? 'Full smash!' : 'Rebuild it!', 0.9);
    audio.crowd(true);
  },
  knock: ({ jolt, size }) => audio.clack(jolt, size),
  bounce: () => {
    const v = sim.ball.linvel(), s = Math.hypot(v.x, v.y, v.z);
    if (s < 2) return;
    audio.bounce(s);
    dust.emit(4, sim.ball.translation(), { colors: DUST, speed: 1, up: 1, size: 0.07, life: 0.4 });
  },
  grab: () => { audio.grab(); buzz(12); learn('run'); },
  place: ({ neat, count, gain, x, y, z }) => {
    audio.place(count - 1, neat);
    buzz(18);
    if (neat) learn('place');
    float(neat ? `Neat! +${gain}` : `Wobbly +${gain}`, x, y + 0.6, z);
    dust.emit(6, { x, y: y + 0.05, z }, { colors: DUST, speed: 1.6, up: 0.8, size: 0.07, life: 0.4, spread: 0.3 });
  },
  topple: ({ count }) => {
    big(count > 2 ? 'It fell!' : 'Knocked off!', 1);
    slowmo(0, 0.3, 0.35); shake(0.35); audio.crowd(false);
    dust.emit(16, { ...game.anchor, y: 0.4 }, { colors: DUST, speed: 2.5, up: 2 });
  },
  catch: () => audio.catchBall(),
  pass: () => audio.whoosh(0.1),
  windup: () => audio.warn(),
  shot: () => audio.whoosh(0.6),
  dash: () => { audio.dash(); dust.emit(8, { x: player.x, y: 0.1, z: player.z }, { colors: DUST, speed: 1.4, up: 1 }); },
  dodge: ({ gain }) => { learn('dodge'); slowmo(0, 0.16, 0.35); audio.dodge(); float(`Close one! +${gain}`, player.x, 2.1, player.z); },
  kick: ({ gain }) => { audio.bounce(18); float(`Kicked away! +${gain}`, player.x, 1.8, player.z); },
  hit: ({ x, y, z }) => {
    slowmo(0.11, 0.45, 0.25); shake(0.8); punch = 0.8; audio.hit(); buzz(120);
    dust.emit(18, { x, y, z }, { colors: ['#fff3df', '#ffc53d'], speed: 3.5, up: 3, size: 0.1 });
  },
  out: ({ why, kids }) => { big(why === 'throws' ? 'Out of throws!' : kids ? 'You\'re out!' : 'All out!', 1.5); audio.crowd(false); },
  swap: () => { big('Next player!', 1); },
  won: ({ bonus }) => {
    big('Lagori!', 2.6);
    slowmo(0, 0.5, 0.35); punch = 0.6;
    audio.fanfare(); audio.crowd(true); buzz([40, 60, 40, 60, 90]);
    for (const y of [1, 2.6]) dust.emit(60, { ...game.anchor, y }, { colors: PETALS, speed: 4.5, up: 6, size: 0.075, life: 2.4, gravity: 2.5, flat: 0.2 });
    float(`Bonus +${bonus}`, game.anchor.x, 2.6, game.anchor.z);
  },
  over: () => { overAt = now + 0.9; },
};

// ---------- Input ----------
const keys = new Set();
let samples = null, pointer = null, stick = { x: 0, z: 0 }, origin = null, wantDash = false;
const hand = new THREE.Vector3().copy(HAND), handTo = hand.clone();
const STICK = 48; // px of drag for full speed
const playing = () => !document.querySelector('dialog[open]');
const sample = (e) => { samples.push({ x: e.clientX, y: e.clientY, t: e.timeStamp }); if (samples.length > 60) samples.shift(); };

canvas.addEventListener('pointerdown', (e) => {
  audio.unlock();
  if (!playing() || e.button) return;
  if (pointer !== null) { wantDash = true; return; } // a second finger dashes
  pointer = e.pointerId;
  canvas.setPointerCapture(pointer);
  samples = [];
  sample(e);
  origin = { x: e.clientX, y: e.clientY, t: e.timeStamp, far: false, aim: game.phase === 'aim' };
});
canvas.addEventListener('pointermove', (e) => {
  if (e.pointerId !== pointer) return;
  sample(e);
  const dx = e.clientX - origin.x, dy = e.clientY - origin.y;
  if (origin.aim) { // the ball leans with the finger, but never covers the stack
    handTo.set(clamp(dx / innerHeight * 3, -0.5, 0.5), HAND.y + clamp(-dy / innerHeight * 3, -0.45, 0.4), HAND.z);
    return;
  }
  const l = Math.hypot(dx, dy);
  if (l > 10) origin.far = true;
  if (!origin.far) return;
  stick = { x: dx / Math.max(l, STICK), z: dy / Math.max(l, STICK) };
  if (l > STICK * 1.5) { // drag the stick along so turning back is instant
    origin.x = e.clientX - dx / l * STICK * 1.5;
    origin.y = e.clientY - dy / l * STICK * 1.5;
  }
});
function lift(e, cancelled) {
  if (e.pointerId !== pointer) return;
  pointer = null;
  stick = { x: 0, z: 0 };
  handTo.copy(HAND);
  if (cancelled) return;
  audio.unlock(); // iOS only counts the end of a touch as a gesture
  sample(e);
  if (origin.aim) {
    if (game.phase !== 'aim') return;
    const aim = readSwipe(samples, innerHeight);
    if (!aim) return say('Flick up, towards the stones');
    if (rewindT < 1) rewindT = 1;
    stones.forEach(settle);
    power = aim.power;
    game.throwAt(hand, aim);
    settle(ballView);
  } else if (!origin.far && e.timeStamp - origin.t < 250) wantDash = true;
}
canvas.addEventListener('pointerup', (e) => lift(e, false));
canvas.addEventListener('pointercancel', (e) => lift(e, true));
canvas.addEventListener('contextmenu', (e) => e.preventDefault());

addEventListener('keydown', (e) => {
  if (e.code === 'KeyP' || e.code === 'Escape') { if (playing()) { e.preventDefault(); pause(); } return; }
  if (!playing()) return;
  if (e.code === 'Space' && !e.repeat) wantDash = true;
  if (/^(Arrow|Space)/.test(e.code) && e.target.tagName !== 'BUTTON') e.preventDefault();
  keys.add(e.code);
});
addEventListener('keyup', (e) => keys.delete(e.code));
addEventListener('blur', () => keys.clear());
const key = (...c) => c.some((k) => keys.has(k));
function readInput() {
  const x = key('ArrowRight', 'KeyD') - key('ArrowLeft', 'KeyA'), z = key('ArrowDown', 'KeyS') - key('ArrowUp', 'KeyW');
  const i = x || z ? { x, z } : { ...stick };
  i.dash = wantDash;
  return i;
}

// ---------- Menus ----------
function begin() {
  for (const d of document.querySelectorAll('dialog[open]')) d.close();
  audio.unlock();
  $('hud').hidden = false;
  overAt = 0;
  $('floats').textContent = '';
  if (game.phase === 'idle') cam.set(HAND_CAM);
  game.start();
  canvas.focus?.();
}
function pause() {
  if (!playing() || game.phase === 'idle' || game.phase === 'over') return;
  keys.clear(); stick = { x: 0, z: 0 }; pointer = null; handTo.copy(HAND);
  audio.suspend();
  $('paused').showModal();
}
function resume() { $('paused').close(); audio.unlock(); }
$('play').onclick = $('again').onclick = $('restart').onclick = begin;
$('resume').onclick = resume;
$('pauseBtn').onclick = pause;
$('paused').addEventListener('cancel', (e) => { e.preventDefault(); resume(); });
for (const id of ['title', 'over']) { // these need a choice, so Esc must not dismiss them
  $(id).addEventListener('cancel', (e) => e.preventDefault());
  $(id).addEventListener('keydown', (e) => { if (e.key === 'Escape') e.preventDefault(); });
}
document.addEventListener('visibilitychange', () => { if (document.hidden) { pause(); audio.suspend(); } else if (playing()) audio.unlock(); });
function setMute(m) {
  $('mute').setAttribute('aria-pressed', m);
  $('mute').textContent = `Sound: ${m ? 'off' : 'on'}`;
  audio.setMuted(m);
  store.set('lagori-muted', m ? '1' : '');
}
$('mute').onclick = () => setMute($('mute').getAttribute('aria-pressed') !== 'true');
setMute(store.get('lagori-muted') === '1');
const best = () => +store.get('lagori-best') || 0;
function showOver() {
  const old = best(), record = game.score > old;
  if (record) store.set('lagori-best', game.score);
  $('overHead').textContent = record ? 'New best!' : 'All out!';
  $('overScore').textContent = game.score;
  $('overInfo').textContent = `You reached round ${game.round}. ${record ? (old ? `Old best: ${old}` : '') : `Best: ${old}`}`;
  $('share').textContent = 'Share score';
  $('over').showModal();
}
$('share').onclick = async () => {
  const text = `I scored ${game.score} and reached round ${game.round} in Lagori. Beat that!`, url = location.origin + location.pathname;
  try {
    if (navigator.share) await navigator.share({ title: 'Lagori', text, url });
    else { await navigator.clipboard.writeText(`${text} ${url}`); $('share').textContent = 'Copied!'; }
  } catch (e) { if (e.name !== 'AbortError') $('share').textContent = 'Couldn\'t share'; }
};

// ---------- Camera ----------
const HAND_CAM = [0, 2.3, 11, 0, 0.75, 0];
const cam = { p: new THREE.Vector3(), l: new THREE.Vector3(), set([a, b, c, d, e, f]) { this.p.set(a, b, c); this.l.set(d, e, f); } };
cam.set([2, 2.2, 7, 0, 1.6, 0]);
const wantP = new THREE.Vector3(), wantL = new THREE.Vector3();
function updateCamera(dt) {
  const tall = camera.aspect < 0.8, a = game.anchor;
  let rate = 5;
  if (game.phase === 'idle') { wantP.set(Math.sin(now * 0.25) * 2.4, 2.1, 7.5); wantL.set(0, tall ? 0.2 : 0.5, 0); rate = 2; }
  else if (game.phase === 'aim') { wantP.set(...HAND_CAM.slice(0, 3)); wantL.set(...HAND_CAM.slice(3)); rate = 6; }
  else if (game.phase === 'flight') { wantP.set(0, 1.8, 6.8); wantL.set(0, 0.75, 0); rate = 3.2; }
  else if (game.phase === 'won') { const t = game.time * 0.5; wantP.set(a.x + Math.sin(t) * 5, 2.8, a.z + Math.cos(t) * 5.6); wantL.set(a.x, 1.2, a.z); rate = 3; }
  else if (game.phase !== 'over') {
    const k = tall ? 1.3 : 1.05, x = lerp(a.x, player.x, 0.55), z = lerp(a.z, player.z, 0.5);
    wantL.set(x * (tall ? 1 : 0.6), 0.3, z);
    wantP.set(wantL.x, 9.6 * k, z + 7.4 * k);
    rate = 4;
  }
  cam.p.lerp(wantP, damp(rate, dt));
  cam.l.lerp(wantL, damp(rate, dt));
  trauma = Math.max(0, trauma - dt * 1.3);
  punch *= Math.exp(-dt * 5);
  shakeT += dt * 30;
  const s = calm.matches ? 0 : trauma * trauma;
  camera.position.copy(cam.p);
  camera.position.x += Math.sin(shakeT * 1.7) * 0.17 * s;
  camera.position.y += Math.sin(shakeT * 2.3) * 0.13 * s;
  camera.lookAt(cam.l);
  camera.rotateZ(Math.sin(shakeT * 1.1) * 0.03 * s);
  camera.fov = 45 - (calm.matches ? 0 : punch * 5);
  camera.updateProjectionMatrix();
}
function resize() {
  renderer.setPixelRatio(pixelRatio);
  renderer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight;
}
addEventListener('resize', resize);
resize();

// ---------- Drawing the match ----------
const SHOWN = new Set(['rebuild', 'out', 'won', 'over']);
function standKid(k, a, t) {
  k.root.position.set(lerp(a.px, a.x, t), 0, lerp(a.pz, a.z, t));
  k.root.rotation.y = a.face;
}
function drawMatch(dt, t) {
  const live = SHOWN.has(game.phase), dead = game.phase === 'out' || game.phase === 'over';
  // Your current player: one of three kids, by how many are left.
  const lost = KIDS - game.kids - (dead && game.outWhy === 'hit' ? 1 : 0);
  team.forEach((k, i) => { k.root.visible = live && i === clamp(lost, 0, KIDS - 1); });
  const me = team[clamp(lost, 0, KIDS - 1)];
  if (live) {
    standKid(me, player, t);
    const v = Math.hypot(player.vx, player.vz);
    animateKid(me, dead ? 0 : v, dt, dead ? 'fall' : game.phase === 'won' ? 'cheer' : player.carry ? 'carry' : 'run');
    if (game.phase === 'rebuild' && player.safe > 0 && Math.sin(now * 30) > 0.3) me.root.visible = false; // blink while safe
  }
  underfoot.visible = game.phase === 'rebuild';
  underfoot.position.set(player.x, 0.014, player.z);
  underfoot.scale.setScalar(player.cool > 0 ? 0.75 : 1); // full ring = dash ready

  rivals.forEach((k, i) => {
    const f = game.fielders[i];
    k.root.visible = !!f && game.phase !== 'idle';
    if (!f) return;
    standKid(k, f, t);
    if (game.phase === 'won' && k.root.position.distanceTo(camera.position) < Math.hypot(camera.position.x - game.anchor.x, camera.position.y, camera.position.z - game.anchor.z) + 0.5) k.root.visible = false; // don't block the winning shot
    const holds = ball.state === 'held' && ball.by === i, v = Math.hypot(f.vx, f.vz);
    const pose = game.phase === 'won' || (game.phase === 'flight' && game.hit) ? 'sulk' : dead ? 'cheer' : f.wind > 0 ? 'wind' : f.hands > 0 ? 'throw' : holds ? 'hold' : 'run';
    animateKid(k, live && !dead && game.phase !== 'won' ? v : 0, dt, pose, f.wind > 0 ? clamp(1 - f.wind / difficulty(game.round).windup, 0, 1) : 0);
  });

  // Ball: in your hand, in a rival's hand, or free.
  const bm = ballView.mesh;
  if (ball.state === 'hand') {
    hand.lerp(handTo, damp(25, dt));
    bm.position.copy(hand);
    if (pointer === null) bm.position.y += Math.sin(now * 2.5) * 0.03;
    bm.rotation.set(0.5, 0.7, 0);
    bm.visible = game.phase === 'aim';
  } else if (ball.state === 'held') {
    const f = game.fielders[ball.by], w = f.wind > 0 ? 1 - f.wind / difficulty(game.round).windup : 0;
    const s = Math.sin(f.face), c = Math.cos(f.face), ahead = lerp(0.5, -0.35, w);
    bm.visible = true;
    bm.position.set(f.x + s * ahead - c * 0.32, lerp(1.1, 1.75, w), f.z + c * ahead + s * 0.32);
    settle(ballView);
    ballView.p0.copy(bm.position); ballView.p1.copy(bm.position);
  } else { bm.visible = true; draw(ballView, t); }

  // Telegraph: a red line that fills towards where the throw will land.
  const w = game.phase === 'rebuild' ? game.fielders.find((f) => f.wind > 0 && f.aim) : null;
  aimLine.visible = aimSpot.visible = !!w;
  if (w) {
    const d = difficulty(game.round), dx = w.aim.x - w.x, dz = w.aim.z - w.z, fill = clamp(1 - w.wind / d.windup, 0.05, 1);
    aimLine.position.set(w.x, 0.016, w.z);
    aimLine.rotation.set(-Math.PI / 2, 0, Math.atan2(-dx, -dz));
    aimLine.scale.set(1, Math.hypot(dx, dz) * fill, 1);
    aimSpot.position.set(w.aim.x, 0.018, w.aim.z);
    aimSpot.scale.setScalar(1.7 - fill * 0.7);
    aimLine.material.opacity = w.wind < d.lock ? 1 : 0.55;
  }

  // Stones: carried overhead, marked when loose.
  const collecting = game.phase === 'rebuild' && !player.carry;
  if (rewindT < 1) rewindT = Math.min(1, rewindT + dt / 0.4);
  for (const v of stones) {
    if (player.carry === v.s) {
      v.mesh.position.set(me.root.position.x, 1.98 + me.tilt.position.y, me.root.position.z);
      v.mesh.rotation.set(0, player.face, 0);
    } else draw(v, rewindT < 1 ? 1 - (1 - rewindT) ** 3 : t);
    v.mark.visible = collecting && v.mesh.position.y < 0.7 && !game.stack.some((k) => k.s === v.s);
    v.mark.position.set(v.mesh.position.x, 0.013, v.mesh.position.z);
    v.mark.scale.setScalar(1 + Math.sin(now * 5) * 0.06);
  }
  zone.position.set(game.anchor.x, 0.012, game.anchor.z);
  zone.material.color.set(player.carry && game.phase === 'rebuild' ? 0xffc53d : 0xfff3df);
  zone.scale.setScalar(player.carry ? 1 + Math.sin(now * 7) * 0.04 : 1);
}

// Point at an off-screen ball so a throw is never a surprise.
function drawArrow() {
  const el = $('arrow'), p = tmp.copy(ballView.mesh.position).project(camera);
  const off = game.phase === 'rebuild' && (Math.abs(p.x) > 1 || Math.abs(p.y) > 1);
  el.hidden = !off;
  if (!off) return;
  const x = clamp(p.x, -0.88, 0.88), y = clamp(p.y, -0.84, 0.76);
  el.style.transform = `translate(${(x + 1) / 2 * innerWidth}px, ${(1 - y) / 2 * innerHeight}px) rotate(${Math.atan2(-(p.y - y) * innerHeight, (p.x - x) * innerWidth)}rad)`;
}
function drawStick() {
  const el = $('stick'), show = pointer !== null && !origin.aim && origin.far && playing();
  el.hidden = !show;
  if (!show) return;
  el.style.left = `${origin.x}px`; el.style.top = `${origin.y}px`;
  el.firstElementChild.style.transform = `translate(${stick.x * STICK}px, ${stick.z * STICK}px)`;
}

// ---------- Loop ----------
let accumulator = 0, slowFrames = 0, frames = 0;
function tuneQuality(raw) { // drop resolution, then shadows, if the device can't keep up
  frames++;
  if (raw > 1 / 28) slowFrames++; // below 28 fps; a steady 30 is usually a battery saver, not a slow GPU
  if (frames < 120) return;
  if (slowFrames > 80) {
    if (pixelRatio > 1) { pixelRatio = 1; resize(); }
    else if (renderer.shadowMap.enabled) { renderer.shadowMap.enabled = false; scene.traverse((o) => { if (o.material) o.material.needsUpdate = true; }); }
  }
  frames = slowFrames = 0;
}
let last = performance.now();
renderer.setAnimationLoop(() => {
  const ms = performance.now(), raw = (ms - last) / 1000, dt = clamp(raw, 0, 0.1); // a stalled tab must not launch the stones
  last = ms;
  const running = playing() || game.phase === 'idle';
  if (running) {
    now += dt;
    if (document.visibilityState === 'visible') tuneQuality(raw);
    accumulator += dt * timeScale(dt);
    const input = readInput();
    let changed = false;
    while (accumulator >= STEP) {
      accumulator -= STEP;
      if (game.phase === 'idle' || game.phase === 'aim') continue;
      game.step(input);
      input.dash = false;
      if (player.dash > 0 || game.phase !== 'rebuild') wantDash = false;
      if (rewindT >= 1) { stones.forEach(snapshot); snapshot(ballView); }
      if (game.events.length) {
        changed = true;
        const frozen = game.events.some((e) => e.type === 'impact' || e.type === 'hit');
        for (const e of game.events.splice(0)) on[e.type]?.(e);
        if (frozen) accumulator = Math.min(accumulator, STEP * 0.99);
      }
    }
    wantDash = false;
    if (game.events.length) { changed = true; for (const e of game.events.splice(0)) on[e.type]?.(e); }
    if (changed) hud();
    if (now > bigUntil) bigEl.classList.remove('show');
    say(coach() || (pointer === null && hintEl.textContent.startsWith('Flick up, t') && game.phase === 'aim' ? hintEl.textContent : ''));
    drawMatch(dt, clamp(accumulator / STEP, 0, 1));
    dust.update(dt * speed);
    updateCamera(dt);
    drawArrow();
    drawStick();
    audio.music(game.phase === 'rebuild' ? 'chase' : game.phase === 'over' ? 'off' : 'calm');
    if (overAt && now > overAt) { overAt = 0; showOver(); }
  }
  renderer.render(scene, camera);
});

$('play').disabled = false;
$('play').textContent = 'Play';
if (!touch) $('play').focus();
if (best()) $('best').textContent = `Your best: ${best()}`;

if (import.meta.env.DEV) window.__lagori = { sim, game, renderer, camera, get speed() { return speed; } };
