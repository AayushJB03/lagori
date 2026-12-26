// Everything you see that isn't UI: the lane, the kids, the stones, and particles.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { LANE, BALL_R } from './sim.js';

const lambert = (opts) => new THREE.MeshLambertMaterial(opts);
const painted = lambert({ vertexColors: true });

// Give a geometry one flat colour so many can merge into a single draw call.
function paint(geo, color) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  const c = new THREE.Color(color), n = g.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) c.toArray(a, i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  g.deleteAttribute('uv');
  return g;
}
const box = (x, y, z, w, h, d, color) => paint(new THREE.BoxGeometry(w, h, d).translate(x, y, z), color);
function merged(parts, shadow = true) {
  const m = new THREE.Mesh(mergeGeometries(parts), painted);
  m.castShadow = m.receiveShadow = shadow;
  return m;
}
const seeded = (s) => () => ((s = (s * 16807) % 2147483647) / 2147483647);

function canvasTexture(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

// ---------- The gali at golden hour ----------
export function buildLane(scene) {
  const rnd = seeded(77), pick = (a) => a[Math.floor(rnd() * a.length)];
  scene.background = canvasTexture(4, 256, (x, w, h) => {
    const g = x.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, '#5f8fc4'); g.addColorStop(0.45, '#f7c07c'); g.addColorStop(0.62, '#ff9d5c'); g.addColorStop(1, '#e8824f');
    x.fillStyle = g; x.fillRect(0, 0, w, h);
  });
  scene.fog = new THREE.Fog(0xf5a869, 24, 60);
  scene.add(new THREE.HemisphereLight(0xffe9cf, 0xb06a45, 1.75));
  const sun = new THREE.DirectionalLight(0xffd59a, 2.7);
  sun.position.set(-5, 11, 7);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  Object.assign(sun.shadow.camera, { left: -11, right: 11, top: 12, bottom: -12, far: 40 });
  sun.shadow.normalBias = 0.04;
  scene.add(sun);

  // Packed earth with patches, pebbles and tyre marks.
  const earth = canvasTexture(512, 1024, (x, w, h) => {
    x.fillStyle = '#d8995f'; x.fillRect(0, 0, w, h);
    for (let i = 0; i < 90; i++) {
      x.fillStyle = pick(['#cf8d5322', '#e6ac7033', '#c27f4a22']);
      x.beginPath(); x.ellipse(rnd() * w, rnd() * h, 20 + rnd() * 80, 14 + rnd() * 50, rnd() * 3, 0, 7); x.fill();
    }
    for (let i = 0; i < 700; i++) { x.fillStyle = pick(['#b87747', '#edbb84', '#a86a3f']); const s = 1 + rnd() * 2.4; x.fillRect(rnd() * w, rnd() * h, s, s); }
  });
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(LANE.x * 2 + 1.2, 40), lambert({ map: earth }));
  ground.rotation.x = -Math.PI / 2;
  ground.position.z = 8;
  ground.receiveShadow = true;
  scene.add(ground);

  const parts = [];
  const WALLS = ['#e8b04a', '#4fa3a5', '#e07a5f', '#8fb06b', '#d98aa0', '#6f8fc0', '#efd9b0'];
  const WOOD = ['#5b3a29', '#2f5d62', '#7a2e2e', '#2d4a7c'];
  for (const side of [-1, 1]) {
    let z = -12, last;
    while (z < 26) {
      const w = 3.6 + rnd() * 2, h = 3.4 + rnd() * 2.6, x = side * (LANE.x + 2.5), face = side * LANE.x, mid = z + w / 2;
      let col; do col = pick(WALLS); while (col === last); last = col;
      const wood = pick(WOOD);
      const out = (o) => face - side * o; // o = how far it sticks into the lane
      parts.push(box(x, h / 2, mid, 5, h, w - 0.06, col));
      parts.push(box(x - side * 0.05, h + 0.12, mid, 5.2, 0.24, w, '#f6e7c8'));          // parapet
      parts.push(box(out(0.04), 0.3, mid, 0.12, 0.6, w - 0.1, '#a8533a'));                // painted plinth
      const door = z + 0.8 + rnd() * (w - 2.2);
      parts.push(box(out(0.02), 1.1, door, 0.14, 2.2, 1.15, '#f6e7c8'), box(out(0.06), 1.05, door, 0.14, 2.05, 0.92, wood));
      parts.push(box(out(0.12), 0.09, door, 0.3, 0.18, 1.3, '#c9b28e'));                  // step
      const wz = door > mid ? z + 0.9 : z + w - 0.9;
      for (const wy of h > 4.6 ? [1.7, 3.7] : [1.8]) {
        parts.push(box(out(0.02), wy, wz, 0.14, 1.05, 1, '#f6e7c8'), box(out(0.06), wy, wz, 0.14, 0.85, 0.8, '#33424f'));
        for (const b of [-0.22, 0, 0.22]) parts.push(box(out(0.1), wy, wz + b, 0.1, 0.85, 0.04, '#d9c7a3'));
        parts.push(box(out(0.18), wy + 0.62, wz, 0.45, 0.07, 1.2, wood));                  // sunshade
      }
      if (rnd() < 0.5) parts.push(paint(new THREE.CylinderGeometry(0.5, 0.5, 0.9, 10).translate(x, h + 0.7, mid), '#26282b')); // water tank
      z += w;
    }
  }
  // End wall, painted with the game's name and chalk cricket stumps.
  parts.push(box(0, 1.6, LANE.zMin - 0.35, LANE.x * 2 + 0.2, 3.2, 0.6, '#efd9b0'), box(0, 3.28, LANE.zMin - 0.35, LANE.x * 2 + 0.3, 0.18, 0.8, '#a8533a'));
  // Flower pots, a bench-like otla and a parked handcart keep the edges lived in.
  for (const [x, z] of [[-4.15, -5.9], [4.15, -6.2], [4.15, 3.1], [-4.15, 5.4]]) {
    parts.push(paint(new THREE.CylinderGeometry(0.22, 0.15, 0.35, 8).translate(x, 0.18, z), '#b3532f'));
    parts.push(paint(new THREE.IcosahedronGeometry(0.32, 0).translate(x, 0.6, z), '#5d8a3c'));
  }
  // Temple tower and palms beyond the wall.
  for (let i = 0; i < 6; i++) parts.push(box(-1.6, 3 + i * 1.05, -19, 4.6 - i * 0.68, 1, 4.6 - i * 0.68, i % 2 ? '#d9774f' : '#e9a05f'));
  parts.push(paint(new THREE.SphereGeometry(0.45, 8, 6).translate(-1.6, 9.5, -19), '#f2c14e'));
  for (const [x, z, h] of [[3.4, -15, 7], [-6, -17, 8]]) {
    parts.push(paint(new THREE.CylinderGeometry(0.12, 0.2, h, 6).translate(x, h / 2, z), '#7a5a3c'));
    for (let i = 0; i < 7; i++) {
      const leaf = new THREE.ConeGeometry(0.28, 2.4, 4).scale(1, 1, 0.25).translate(0, 1.2, 0).rotateX(1.95).rotateY((i / 7) * 6.28).translate(x, h, z);
      parts.push(paint(leaf, '#4c7a3f'));
    }
  }
  scene.add(merged(parts));

  // Marigold bunting strung across the lane.
  const flags = [];
  for (const [z, y] of [[-6.5, 3.9], [14, 5]])
    for (let i = 0; i <= 18; i++) {
      const t = i / 18, sag = Math.sin(t * Math.PI) * 0.75;
      flags.push(paint(new THREE.ConeGeometry(0.15, 0.32, 3).rotateX(Math.PI).translate((t - 0.5) * LANE.x * 2, y - sag, z), ['#ff8c1a', '#ffc53d', '#e84a5f', '#3da5a0'][i % 4]));
      flags.push(box((t - 0.5) * LANE.x * 2, y - sag + 0.17, z, 0.52, 0.02, 0.02, '#4a2413'));
    }
  scene.add(merged(flags, false));

  const sign = new THREE.Mesh(new THREE.PlaneGeometry(6.4, 2.4), new THREE.MeshBasicMaterial({
    transparent: true, map: canvasTexture(1024, 384, (x, w, h) => {
      x.textAlign = 'center'; x.textBaseline = 'middle';
      x.font = '800 230px "Baloo 2"';
      x.fillStyle = '#b5402c'; x.fillText('लगोरी', w * 0.4, h * 0.5);
      x.strokeStyle = '#7d8b8f'; x.lineWidth = 9; x.lineCap = 'round';
      for (const i of [0, 1, 2]) { x.beginPath(); x.moveTo(w * 0.86 + i * 36, h * 0.3); x.lineTo(w * 0.86 + i * 36, h * 0.97); x.stroke(); }
      x.beginPath(); x.moveTo(w * 0.85, h * 0.28); x.lineTo(w * 0.86 + 82, h * 0.28); x.stroke();
    }),
  }));
  sign.position.set(-0.2, 1.65, LANE.zMin - 0.03);
  scene.add(sign);
}

// ---------- Stones and ball ----------
const STONE = ['#8d7b6c', '#b0603f', '#a39585', '#6f6259', '#c67f5c', '#8b8580', '#d3a67e'];
// A cylinder with chipped edges. Visual only: the collider stays a clean cylinder.
export function makeStone(r, h, i) {
  const geo = new THREE.CylinderGeometry(r, r, h, 11, 3).toNonIndexed(), pos = geo.attributes.position;
  const chips = Array.from({ length: 11 }, () => 0.94 + Math.random() * 0.1);
  for (let v = 0; v < pos.count; v++) {
    const x = pos.getX(v), y = pos.getY(v), z = pos.getZ(v);
    if (Math.hypot(x, z) < 0.01) continue;
    const side = Math.round((Math.atan2(x, z) / (Math.PI * 2)) * 11 + 11) % 11;
    const s = chips[side] * (Math.abs(y) > h * 0.4 ? 0.93 : 1);
    pos.setXYZ(v, x * s, y, z * s);
  }
  geo.computeVertexNormals();
  const m = new THREE.Mesh(geo, lambert({ color: STONE[i] }));
  m.castShadow = m.receiveShadow = true;
  return m;
}
export function makeBall() {
  const m = new THREE.Mesh(mergeGeometries([
    paint(new THREE.SphereGeometry(BALL_R, 20, 14), '#e0281f'),
    paint(new THREE.TorusGeometry(BALL_R, 0.02, 6, 28), '#fff3df'), // the seam makes spin visible
  ]), painted);
  m.castShadow = true;
  return m;
}

// ---------- Kids ----------
export function makeKid({ shirt, shorts, skin = '#a9683f', hair = '#231815', band }) {
  const root = new THREE.Group(), tilt = new THREE.Group();
  root.add(tilt);
  const head = 1.42;
  const parts = [
    paint(new THREE.CapsuleGeometry(0.25, 0.3, 4, 10).translate(0, 0.86, 0), shirt),
    paint(new THREE.CylinderGeometry(0.26, 0.29, 0.26, 10).translate(0, 0.6, 0), shorts),
    paint(new THREE.SphereGeometry(0.3, 14, 10).translate(0, head, 0), skin),
    paint(new THREE.SphereGeometry(0.32, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.5).rotateX(-0.35).translate(0, head + 0.03, -0.02), hair),
  ];
  for (const s of [-1, 1]) parts.push(paint(new THREE.SphereGeometry(0.045, 6, 5).translate(s * 0.11, head, 0.275), '#1b1311'));
  if (band) parts.push(paint(new THREE.TorusGeometry(0.305, 0.04, 6, 20).rotateX(Math.PI / 2 - 0.2).translate(0, head + 0.09, 0), band));
  tilt.add(merged(parts));
  const limb = (x, y, len, r, c1, c2) => {
    const g = new THREE.Group();
    g.position.set(x, y, 0);
    g.add(merged([paint(new THREE.CapsuleGeometry(r, len * 0.35, 3, 8).translate(0, -len * 0.25, 0), c1), paint(new THREE.CapsuleGeometry(r * 0.85, len * 0.5, 3, 8).translate(0, -len * 0.65, 0), c2)]));
    tilt.add(g);
    return g;
  };
  const arms = [limb(-0.31, 1.06, 0.5, 0.085, shirt, skin), limb(0.31, 1.06, 0.5, 0.085, shirt, skin)];
  const legs = [limb(-0.13, 0.55, 0.5, 0.1, shorts, skin), limb(0.13, 0.55, 0.5, 0.1, shorts, skin)];
  return { root, tilt, arms, legs, run: Math.random() * 6, fall: 0, look: '' };
}
const DOWN = [0, 0];
// pose: run | carry | hold | wind | throw | cheer | sulk | fall
export function animateKid(k, speed, dt, pose, wind = 0) {
  k.run += dt * (3 + speed * 2.6);
  const amp = Math.min(speed / 4, 1), s = Math.sin(k.run), ease = 1 - Math.exp(-dt * 16);
  k.legs[0].rotation.x = s * amp * 0.95;
  k.legs[1].rotation.x = -s * amp * 0.95;
  let l = DOWN, r = DOWN, lean = amp * 0.16, y = Math.abs(Math.cos(k.run)) * amp * 0.09;
  if (pose === 'run') { l = [-s * amp * 1.1, -0.15]; r = [s * amp * 1.1, 0.15]; }
  if (pose === 'carry') { l = [-2.85, 0.25]; r = [-2.85, -0.25]; }
  if (pose === 'hold') { l = [0.2, -0.3]; r = [-1.2, 0]; }
  if (pose === 'wind') { l = [-1.5, 0]; r = [-1.6 + wind * -2.2, 0.3]; lean = -0.32 * wind; }
  if (pose === 'throw') { l = [0.6, 0]; r = [-0.7, 0]; lean = 0.45; }
  if (pose === 'cheer') { l = [-2.8, -0.35 + s * 0.2]; r = [-2.8, 0.35 - s * 0.2]; y = Math.abs(Math.sin(k.run * 1.6)) * 0.4; }
  if (pose === 'sulk') { l = [-2.5, 0.75]; r = [-2.5, -0.75]; lean = 0.25; }
  k.fall += ((pose === 'fall' ? 1 : 0) - k.fall) * (1 - Math.exp(-dt * 9));
  [l, r].forEach(([x, z], i) => {
    k.arms[i].rotation.x += (x - k.arms[i].rotation.x) * ease;
    k.arms[i].rotation.z += (z - k.arms[i].rotation.z) * ease;
  });
  k.tilt.rotation.x += (lean - k.fall * 1.5 - k.tilt.rotation.x) * ease;
  k.tilt.position.y = y + k.fall * 0.22;
}

// ---------- Particles: dust puffs and marigold petals ----------
export function makeParticles(scene, max = 160) {
  const mesh = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 0), lambert({}), max);
  mesh.frustumCulled = false;
  const ps = Array.from({ length: max }, () => ({ life: 0, max: 1, p: new THREE.Vector3(), v: new THREE.Vector3(), size: 0, g: 0 }));
  const m = new THREE.Matrix4(), c = new THREE.Color(), e = new THREE.Euler(), sc = new THREE.Vector3();
  let next = 0;
  ps.forEach((_, i) => { mesh.setMatrixAt(i, m.makeScale(0, 0, 0)); mesh.setColorAt(i, c); });
  scene.add(mesh);
  const R = (a) => (Math.random() - 0.5) * 2 * a;
  return {
    emit(n, at, { colors, speed = 2, up = 2, size = 0.12, life = 0.7, gravity = 2, spread = 0.2, flat = 1 }) {
      for (let k = 0; k < n; k++) {
        const i = next, p = ps[i];
        next = (next + 1) % max;
        p.life = p.max = life * (0.6 + Math.random() * 0.8);
        p.p.set(at.x + R(spread), at.y + R(spread * 0.5), at.z + R(spread));
        p.v.set(R(speed), Math.random() * up, R(speed));
        p.size = size * (0.5 + Math.random());
        p.g = gravity;
        p.flat = flat;
        mesh.setColorAt(i, c.set(colors[k % colors.length]));
      }
      mesh.instanceColor.needsUpdate = true;
    },
    update(dt) {
      ps.forEach((p, i) => {
        if (p.life <= 0) return;
        p.life -= dt;
        p.v.y -= p.g * dt;
        p.v.multiplyScalar(Math.exp(-dt * 1.6));
        p.p.addScaledVector(p.v, dt);
        if (p.p.y < 0.04) { p.p.y = 0.04; p.v.y = 0; }
        const s = p.size * Math.max(0, Math.min(1, (p.life / p.max) * 1.6));
        mesh.setMatrixAt(i, m.makeRotationFromEuler(e.set(p.life * 5 * (1 - p.flat), i, p.life * 3 * (1 - p.flat))).scale(sc.set(s, s * p.flat, s)).setPosition(p.p));
      });
      mesh.instanceMatrix.needsUpdate = true;
    },
  };
}
