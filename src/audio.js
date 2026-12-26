// All sound and music is synthesised, so there is nothing to download.
let ctx, out, bus, noise;
let muted = false, mode = 'off', beat = 0, nextBeat = 0;
let recent = []; // recent clacks, limited so a collapse doesn't turn to mush

// Browsers only allow audio after a user gesture; call this from one.
export function unlock() {
  if (!ctx) {
    ctx = new AudioContext();
    out = ctx.createGain();
    out.gain.value = muted ? 0 : 0.8;
    out.connect(ctx.createDynamicsCompressor()).connect(ctx.destination);
    bus = ctx.createGain();
    bus.gain.value = 0.5;
    bus.connect(out);
    noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    setInterval(schedule, 60);
  }
  if (ctx.state !== 'running') ctx.resume();
}
export const suspend = () => ctx?.suspend();
export function setMuted(m) {
  muted = m;
  if (out) out.gain.value = m ? 0 : 0.8;
}

function env(vol, dur, at, to, attack = 0) {
  const g = ctx.createGain();
  if (attack) { g.gain.setValueAtTime(0.0001, at); g.gain.exponentialRampToValueAtTime(vol, at + attack); }
  else g.gain.setValueAtTime(vol, at);
  g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  g.connect(to);
  return g;
}
function tone(freq, vol, dur, { end = freq, at = ctx.currentTime, to = out, type = 'sine', attack = 0 } = {}) {
  const o = ctx.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(freq, at);
  o.frequency.exponentialRampToValueAtTime(end, at + dur);
  o.connect(env(vol, dur, at, to, attack));
  o.start(at);
  o.stop(at + dur);
}
function hiss(type, freq, vol, dur, { end = freq, at = ctx.currentTime, to = out, attack = 0, q = 1 } = {}) {
  const s = ctx.createBufferSource(), f = ctx.createBiquadFilter();
  s.buffer = noise;
  f.type = type;
  f.Q.value = q;
  f.frequency.setValueAtTime(freq, at);
  f.frequency.exponentialRampToValueAtTime(end, at + dur);
  s.connect(f).connect(env(vol, dur, at, to, attack));
  s.start(at, Math.random() * 0.4);
  s.stop(at + dur);
}
const sfx = (fn) => (...a) => { if (ctx?.state === 'running') fn(...a); };

// Stone on stone: a click plus two clashing rings. Smaller stones ring higher.
export const clack = sfx((jolt, size) => {
  const now = ctx.currentTime;
  recent = recent.filter((t) => now - t < 0.06);
  if (recent.length >= 4) return;
  recent.push(now);
  const vol = Math.min(jolt / 9, 1) * 0.5, f = (620 / size) * (0.9 + Math.random() * 0.2);
  hiss('highpass', 2200, vol, 0.03);
  tone(f, vol * 0.7, 0.07);
  tone(f * 2.37, vol * 0.35, 0.04);
});
export const smash = sfx((p) => { tone(150, 0.5 + p * 0.5, 0.28, { end: 42 }); hiss('lowpass', 2600, 0.5 + p * 0.4, 0.2, { end: 300 }); });
export const whoosh = sfx((p) => hiss('bandpass', 500, 0.25 + p * 0.4, 0.32, { end: 1500 + p * 1500 }));
export const bounce = sfx((v) => tone(190, Math.min(v / 20, 1) * 0.35, 0.11, { end: 85 }));
export const rewind = sfx(() => tone(180, 0.12, 0.28, { end: 620 }));
export const grab = sfx(() => { tone(330, 0.2, 0.09, { end: 520, type: 'triangle' }); });
// Each stone placed climbs the scale, so the tower sounds closer to done.
const SCALE = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24];
const note = (i, base = 262) => base * 2 ** (SCALE[i] / 12);
export const place = sfx((n, neat) => {
  tone(110, 0.4, 0.12, { end: 60 });
  tone(note(n), 0.3, 0.35, { type: 'triangle' });
  if (neat) tone(note(n + 2), 0.2, 0.4, { type: 'triangle', at: ctx.currentTime + 0.07 });
});
export const catchBall = sfx(() => hiss('bandpass', 900, 0.4, 0.06));
export const warn = sfx(() => { for (const t of [0, 0.13]) tone(880, 0.14, 0.08, { type: 'square', at: ctx.currentTime + t }); });
export const dodge = sfx(() => { tone(700, 0.2, 0.18, { end: 1400, type: 'triangle' }); });
export const dash = sfx(() => hiss('bandpass', 900, 0.3, 0.2, { end: 2600 }));
export const hit = sfx(() => { tone(220, 0.8, 0.35, { end: 55, type: 'square' }); hiss('lowpass', 1800, 0.7, 0.18, { end: 200 }); });
// A crowd of kids: overlapping voices sliding up (cheer) or down (groan).
export const crowd = sfx((happy) => {
  const now = ctx.currentTime;
  for (let i = 0; i < 9; i++) {
    const f = 260 + Math.random() * 300;
    tone(f, 0.05, 0.7 + Math.random() * 0.6, { end: f * (happy ? 1.5 : 0.6), at: now + Math.random() * 0.18, type: 'sawtooth', attack: 0.08 });
  }
  hiss('bandpass', 1300, happy ? 0.3 : 0.14, happy ? 1.5 : 0.8, { attack: 0.12, q: 0.6 });
});
export const fanfare = sfx(() => [0, 2, 4, 5, 7].forEach((n, i) => tone(note(n, 392), 0.25, 0.45, { type: 'triangle', at: ctx.currentTime + i * 0.11 })));

// ---------- Music: a dhol loop that picks up a melody during the rebuild ----------
export function music(m) { if (m !== mode) { mode = m; nextBeat = 0; } }
const DHA = 'x..x..x.x..xx.x.', TIN = '..x..x.x..x..x.x', TUNE = [0, -1, 2, 3, -1, 2, 4, -1, 5, 4, -1, 3, 2, -1, 1, -1];
function schedule() {
  if (mode === 'off' || ctx.state !== 'running') return;
  if (nextBeat < ctx.currentTime) nextBeat = ctx.currentTime + 0.05;
  const len = 60 / (mode === 'chase' ? 138 : 98) / 4 * (mode === 'chase' ? 1 : 1.1);
  while (nextBeat < ctx.currentTime + 0.18) {
    const i = beat % 16, bar = Math.floor(beat / 16), o = { at: nextBeat, to: bus };
    if (DHA[i] === 'x') tone(i % 8 ? 125 : 105, 0.55, 0.2, { ...o, end: 52 });
    if (TIN[i] === 'x') { tone(560, 0.13, 0.06, { ...o, end: 430 }); hiss('highpass', 4000, 0.1, 0.03, o); }
    if (mode === 'chase') {
      const n = TUNE[(i + (bar % 2) * 4) % 16];
      if (n >= 0) tone(note(n + (bar % 4 === 3 ? 2 : 0), 294), 0.13, 0.2, { ...o, type: 'triangle' });
      if (i % 4 === 0) tone(73.5, 0.22, 0.24, { ...o, type: 'triangle' });
    }
    beat++;
    nextBeat += len;
  }
}
