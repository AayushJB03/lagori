// Paste-free page driver for play-testing: import('/test/autopilot.js') on the dev server.
// Uses only pointer events, like a thumb. window.pilot.run(seconds, neat) plays and reports.
const L = window.__lagori, c = document.getElementById('c'), wait = (ms) => new Promise((r) => setTimeout(r, ms));
c.setPointerCapture = () => {};
const fire = (t, x, y, id = 1) => c.dispatchEvent(new PointerEvent(t, { pointerId: id, clientX: x, clientY: y, bubbles: true, button: t === 'pointermove' ? -1 : 0 }));
const D = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
async function flick(dx, dy, ms) {
  const x = innerWidth / 2, y = innerHeight * 0.82, s = performance.now();
  fire('pointerdown', x, y);
  for (let k = 0; k < 1;) { await wait(8); k = Math.min(1, (performance.now() - s) / ms); fire('pointermove', x + dx * k, y + dy * k); }
  fire('pointerup', x + dx, y + dy);
}
let down = false;
const X = () => innerWidth / 2, Y = () => innerHeight * 0.75;
function push(x, z) {
  if (!x && !z) { if (down) fire('pointerup', X(), Y()); down = false; return; }
  if (!down) fire('pointerdown', X(), Y());
  down = true;
  fire('pointermove', X() + x * 48, Y() + z * 48);
}
const log = [];
async function run(secs, neat = true, stop) {
  const { game: g, sim } = L, end = performance.now() + secs * 1000;
  let frames = 0, last = '';
  while (performance.now() < end && g.phase !== 'over') {
    await new Promise(requestAnimationFrame);
    frames++;
    const tag = `${g.phase} r${g.round} kids${g.kids} stack${g.stack.length} score${g.score}`;
    if (tag !== last) log.push(last = tag);
    if (stop?.(g)) break;
    if (g.phase === 'aim' && g.time === 0) { push(0, 0); await wait(500); await flick((Math.random() - 0.5) * 30, -innerHeight * 0.28, 110); await wait(200); continue; }
    if (g.phase !== 'rebuild') { push(0, 0); continue; }
    const p = g.player, w = g.fielders.find((f) => f.wind > 0 && f.wind < 0.45);
    if (neat && (w || g.ball.live)) { const f = w ?? sim.ball.translation(), l = D(f, p) || 1, s = p.x > 0 ? 1 : -1, z = (p.x - f.x) / l, x = -(p.z - f.z) / l, k = x * s > 0 ? -1 : 1; push(x * k, z * k); continue; }
    let to = g.anchor;
    if (!p.carry) to = sim.stones.filter((s) => s.body.isEnabled() && !g.stack.some((t) => t.s === s)).map((s) => s.body.translation()).sort((a, b) => D(a, p) - D(b, p))[0];
    else if (neat && D(p, to) < 1.2) { push(0, 0); continue; }
    if (!to) { push(0, 0); continue; }
    const l = D(to, p) || 1;
    push((to.x - p.x) / l, (to.z - p.z) / l);
  }
  push(0, 0);
  return { phase: g.phase, round: g.round, score: g.score, kids: g.kids, fps: Math.round(frames / secs), log: log.splice(0) };
}
window.pilot = { run, flick, push };
