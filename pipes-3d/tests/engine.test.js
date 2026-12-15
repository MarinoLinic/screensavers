import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PipeWorld, DIRS, OPPOSITE } from '../js/engine.js';
import { validateSettings, DEFAULTS } from '../js/settings.js';

function makeWorld(settingOver = {}, engineOver = {}) {
  const { settings } = validateSettings({ ...DEFAULTS, ...settingOver });
  return new PipeWorld(settings, { prewarmSteps: 0, ...engineOver });
}

function assertWorldConsistent(world) {
  const owned = new Map();
  const claim = (c, id) => {
    const k = world.cellKey(c);
    assert.ok(!owned.has(k), `cell ${c} claimed twice`);
    owned.set(k, id);
    for (const v of c) assert.ok(Number.isInteger(v));
    assert.ok(world.inBounds(c), `cell ${c} out of bounds`);
  };
  for (const p of world.paths.values()) {
    for (const c of p.cells) claim(c, p.id);
    if (p.pending) {
      claim(p.pending.to, p.id);
      if (p.pending.next) claim(p.pending.next.to, p.id);
    }
    assert.ok(p.cells.length <= world.cfg.maxPathCells);
    for (let i = 1; i < p.cells.length; i++) {
      const a = p.cells[i - 1], b = p.cells[i], d = p.dirs[i - 1];
      assert.deepEqual([b[0] - a[0], b[1] - a[1], b[2] - a[2]], DIRS[d]);
      assert.notEqual(p.dirs[i], OPPOSITE[d]);
    }
  }
  assert.equal(world.occupancy.size, owned.size);
  for (const [k, id] of owned) assert.equal(world.occupancy.get(k), id);
}

test('deterministic replay: same seed and dt sequence match; different seeds diverge', () => {
  const a = makeWorld({ seed: 0 });
  const b = makeWorld({ seed: 0 });
  const c = makeWorld({ seed: 1 });
  const dts = [0.05, 0.1, 0.016, 0.2];
  for (let i = 0; i < 200; i++) {
    const dt = dts[i % dts.length];
    a.step(dt); b.step(dt); c.step(dt);
  }
  assert.equal(a.serialize(), b.serialize());
  assert.notEqual(a.serialize(), c.serialize());
  assert.equal(a.seed, 0);
});

test('living mode stays lattice-consistent and bounded while retiring and respawning', () => {
  const w = makeWorld(
    { seed: 5, pipeCount: 8, density: 0.7, speed: 4 },
    { dimension: 5, maxPaths: 10, prewarmSteps: 40 }
  );
  let resets = 0;
  for (let i = 0; i < 4000; i++) {
    w.step(0.05);
    if (i % 200 === 0) {
      for (const ev of w.drainEvents()) if (ev.type === 'reset') resets++;
    }
    if (w.events.length > 4096) w.drainEvents();
    assert.ok(w.paths.size <= 10);
    assert.ok(w.occupancy.size <= 125);
  }
  assert.equal(resets, 0);
  assert.ok(w.counts().retired > 0);
  assert.ok(w.counts().occupied > 0);
  assertWorldConsistent(w);
});

test('classic mode fades everything and reseeds', () => {
  const w = makeWorld(
    { seed: 3, mode: 'classic', density: 0.3, pipeCount: 4 },
    { dimension: 5, prewarmSteps: 0 }
  );
  let sawReset = false;
  for (let i = 0; i < 10000 && !sawReset; i++) {
    w.step(0.05);
    for (const ev of w.drainEvents()) if (ev.type === 'reset') sawReset = true;
  }
  assert.ok(sawReset);
  assert.ok(w.stats.cycles >= 1 && w.counts().occupied > 0);
  assertWorldConsistent(w);
});

test('pause and invalid dt semantics', () => {
  const w = makeWorld({ seed: 8 });
  const s0 = w.serialize(), t0 = w.time;
  w.step(0); w.step(-1); w.step(NaN);
  assert.equal(w.time, t0);
  assert.equal(w.serialize(), s0);
  w.step(1000);
  assert.ok(w.time - t0 <= 0.25 + 1e-9);
});
