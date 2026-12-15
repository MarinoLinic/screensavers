import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FlyWorld, VIEW } from '../js/engine.js';
import { deformFlowerBox } from '../js/flowerbox.js';
import { DEFAULTS, MOTION_ORDER } from '../js/settings.js';

const mk = (over = {}) => new FlyWorld({ ...DEFAULTS, ...over });
const stepN = (w, n, dt = 1 / 30) => { for (let i = 0; i < n; i++) w.step(dt); };

test('seed 0 is valid and deterministic; different seeds differ', () => {
  const a = mk({ seed: 0 });
  const b = mk({ seed: 0 });
  const c = mk({ seed: 1 });
  stepN(a, 60); stepN(b, 60); stepN(c, 60);
  const sa = JSON.stringify(a.sample().bodies);
  assert.equal(sa, JSON.stringify(b.sample().bodies));
  assert.notEqual(sa, JSON.stringify(c.sample().bodies));
  assert.equal(a.seed, 0);
});

test('equal elapsed partition matches and invalid dt is ignored', () => {
  const a = mk({ seed: 99 });
  const b = mk({ seed: 99 });
  a.step(-1); a.step(NaN); a.step(Infinity); a.step(0);
  assert.equal(a.simTime, 0);
  a.step(2.4);
  for (let i = 0; i < 24; i++) b.step(0.1);
  const sa = a.sample();
  const sb = b.sample();
  assert.equal(sa.bodies.length, sb.bodies.length);
  for (let i = 0; i < sa.bodies.length; i++) {
    for (let k = 0; k < 3; k++) {
      assert.ok(Math.abs(sa.bodies[i].position[k] - sb.bodies[i].position[k]) < 1e-9);
      assert.ok(Math.abs(sa.bodies[i].rotation[k] - sb.bodies[i].rotation[k]) < 1e-9);
    }
  }
});

test('all motions stay finite and bounded across aspects', () => {
  const hh = Math.tan((VIEW.fov * Math.PI) / 360) * VIEW.dist;
  for (const motion of MOTION_ORDER) {
    for (const aspect of [0.45, 1.8]) {
      const w = mk({ motion, count: 16, spread: 1.5, scale: 1.8 });
      w.setAspect(aspect);
      const maxX = Math.max(15 * 1.5, hh * Math.max(0.35, aspect) * 0.7 * 1.5) * 1.25 + 3;
      const maxY = 8.5 * 1.5 * 1.25 + 3;
      const maxZ = 12 * 1.5 + 3;
      for (let i = 0; i < 10; i++) {
        stepN(w, 20, 0.05);
        const snap = w.sample();
        assert.equal(snap.count, motion === 'classic' || motion === 'flowerbox' ? 1 : 16);
        for (const b of snap.bodies) {
          assert.ok(b.position.every(Number.isFinite) && b.rotation.every(Number.isFinite));
          assert.ok(
            Math.abs(b.position[0]) <= maxX &&
            Math.abs(b.position[1]) <= maxY &&
            Math.abs(b.position[2]) <= maxZ
          );
          assert.ok(b.opacity >= 0 && b.opacity <= 1);
        }
      }
    }
  }
});

test('flowerbox morph is deterministic, bounded, and keeps seam vertices coincident', () => {
  const n = 6;
  const faces = [
    (u, v) => [1, v, u], (u, v) => [-1, v, -u],
    (u, v) => [u, 1, -v], (u, v) => [u, -1, v],
    (u, v) => [u, v, 1], (u, v) => [-u, v, -1],
  ];
  const base = new Float32Array(faces.length * (n + 1) * (n + 1) * 3);
  let o = 0;
  for (const f of faces) {
    for (let i = 0; i <= n; i++) {
      for (let j = 0; j <= n; j++) {
        const [x, y, z] = f(-1 + (2 * j) / n, -1 + (2 * i) / n);
        base[o++] = x; base[o++] = y; base[o++] = z;
      }
    }
  }
  const a = new Float32Array(base.length);
  const b = new Float32Array(base.length);
  deformFlowerBox(base, a, 2.3);
  deformFlowerBox(base, b, 2.3);
  assert.deepEqual([...a], [...b]);
  for (const v of a) assert.ok(Number.isFinite(v) && Math.abs(v) <= 1.4);
  const byBase = new Map();
  for (let i = 0; i < base.length; i += 3) {
    const k = `${base[i]},${base[i + 1]},${base[i + 2]}`;
    if (!byBase.has(k)) byBase.set(k, []);
    byBase.get(k).push(i);
  }
  for (const idx of byBase.values()) {
    for (let m = 1; m < idx.length; m++) {
      for (let k = 0; k < 3; k++) assert.ok(a[idx[m] + k] === a[idx[0] + k]);
    }
  }
});
