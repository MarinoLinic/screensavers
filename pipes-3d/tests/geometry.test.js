import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../vendor/three.module.min.js';
import { DIRS, OPPOSITE } from '../js/engine.js';
import {
  elbowPlacement, makeTubeGeometry, makeElbowGeometry, makeBallGeometry,
  planTransition, planPending, pendingTipPoint,
  TUBE_RADIUS, BEND_RADIUS, vAdd, vScale,
} from '../js/geometry.js';

const EPS = 1e-6;
const close = (a, b, eps = 1e-5) =>
  assert.ok(Math.abs(a[0] - b[0]) < eps && Math.abs(a[1] - b[1]) < eps && Math.abs(a[2] - b[2]) < eps);

test('elbowPlacement: all 24 turn orientations produce orthonormal tangent frame', () => {
  const joint = [3, -2, 5];
  let checked = 0;
  for (let dIn = 0; dIn < 6; dIn++) {
    for (let dOut = 0; dOut < 6; dOut++) {
      if (dOut === dIn || dOut === OPPOSITE[dIn]) continue;
      const din = DIRS[dIn], dout = DIRS[dOut];
      const { entry, exit, basis } = elbowPlacement(din, dout, joint, BEND_RADIUS);
      checked++;
      const p0 = new THREE.Vector3(BEND_RADIUS, 0, 0).applyMatrix4(basis);
      const p1 = new THREE.Vector3(0, BEND_RADIUS, 0).applyMatrix4(basis);
      close([p0.x, p0.y, p0.z], entry);
      close([p1.x, p1.y, p1.z], exit);
      assert.ok(Math.abs(basis.determinant() - 1) < 1e-5);
    }
  }
  assert.equal(checked, 24);
});

test('tube, elbow, and ball geometries are finite and within expected radii', () => {
  const tube = makeTubeGeometry();
  const tp = tube.getAttribute('position');
  let minY = Infinity, maxY = -Infinity;
  for (let i = 0; i < tp.count; i++) {
    const x = tp.getX(i), y = tp.getY(i), z = tp.getZ(i);
    assert.ok(Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z));
    minY = Math.min(minY, y); maxY = Math.max(maxY, y);
    assert.ok(Math.hypot(x, z) <= TUBE_RADIUS + EPS);
  }
  assert.ok(Math.abs(minY) < EPS && Math.abs(maxY - 1) < EPS);
  tube.dispose();

  const elbow = makeElbowGeometry();
  const ep = elbow.getAttribute('position');
  for (let i = 0; i < ep.count; i++) {
    const x = ep.getX(i), y = ep.getY(i), z = ep.getZ(i);
    const inPlane = Math.hypot(x, y);
    assert.ok(inPlane >= BEND_RADIUS - TUBE_RADIUS - EPS && inPlane <= BEND_RADIUS + TUBE_RADIUS + EPS);
    assert.ok(Math.abs(z) <= TUBE_RADIUS + EPS);
  }
  elbow.dispose();

  const ball = makeBallGeometry();
  const bp = ball.getAttribute('position');
  for (let i = 0; i < bp.count; i++) {
    assert.ok(Math.abs(Math.hypot(bp.getX(i), bp.getY(i), bp.getZ(i)) - TUBE_RADIUS * 1.28) < EPS);
  }
  ball.dispose();
});

test('planPending matches committed planTransition and reaches elbow exit', () => {
  const path = {
    cells: [[-1, 0, 0], [0, 0, 0]], dirs: [0], terminalDir: null,
    pending: { from: [0, 0, 0], to: [1, 0, 0], dir: 0, progress: 0, next: { to: [1, 1, 0], dir: 2 } },
  };
  const plan = planPending(path, 'elbows');
  assert.equal(plan.hasArc, true);
  assert.equal(plan.endJoint, 'elbow');
  close(pendingTipPoint(plan, 0).point, vAdd([0, 0, 0], vScale(DIRS[0], plan.s)));
  close(pendingTipPoint(plan, 1).point, elbowPlacement(DIRS[0], DIRS[2], [1, 0, 0], BEND_RADIUS).exit, 1e-4);

  const committed = {
    cells: [[-1, 0, 0], [0, 0, 0], [1, 0, 0]], dirs: [0, 0], terminalDir: null,
    pending: { from: [1, 0, 0], to: [1, 1, 0], dir: 2, progress: 0, next: null },
  };
  const post = planTransition(committed, 1, 'elbows');
  assert.equal(post.joint, 'elbow');
  assert.ok(Math.abs(post.segLen - plan.segLen) < 1e-9);
});
