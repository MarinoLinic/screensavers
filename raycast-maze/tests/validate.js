// Core level geometry, swarm determinism, and autopilot validation for 3D Maze.
//   node tests/validate.js
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
const WALL = t => t === 1 || t === 3 || t === 4;

let failures = 0;
const fail = msg => { failures += 1; console.log('FAIL  ' + msg); };

// ---------- Level geometry & reachability (all levels) ----------

const levelFiles = fs.readdirSync(path.join(ROOT, 'levels'))
  .filter(f => /^level\d+\.js$/.test(f))
  .map(f => ({ file: f, n: parseInt(f.match(/^level(\d+)\.js$/)[1], 10) }))
  .sort((a, b) => a.n - b.n);
levelFiles.forEach((entry, i) => {
  if (entry.n !== i + 1) fail(`level files not contiguous: ${entry.file}`);
});

const sandbox = { LEVELS: [] };
vm.createContext(sandbox);
levelFiles.forEach(({ file }) => {
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'levels', file), 'utf8'), sandbox, { filename: file });
});
const LEVELS = sandbox.LEVELS;

const reachableFrom = level => {
  const map = level.map, w = map[0].length;
  const sx = Math.floor(level.start.x), sy = Math.floor(level.start.y);
  const seen = new Set([sy * w + sx]), queue = [[sx, sy]];
  while (queue.length) {
    const [cx, cy] = queue.pop();
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = cx + dx, ny = cy + dy, k = ny * w + nx;
      if (nx < 0 || ny < 0 || nx >= w || ny >= map.length || seen.has(k) || WALL(map[ny][nx])) continue;
      seen.add(k);
      queue.push([nx, ny]);
    }
  }
  return seen;
};

const makeCanStand = level => {
  const map = level.map, r = 0.2;
  const isWall = (cx, cy) => cx < 0 || cy < 0 || cx >= map[0].length || cy >= map.length || WALL(map[cy][cx]);
  return (x, y) =>
    !isWall(Math.floor(x - r), Math.floor(y - r)) &&
    !isWall(Math.floor(x + r), Math.floor(y - r)) &&
    !isWall(Math.floor(x - r), Math.floor(y + r)) &&
    !isWall(Math.floor(x + r), Math.floor(y + r));
};

const findExit = level => {
  const exit = { x: 0, y: 0 };
  level.map.forEach((row, y) => row.forEach((t, x) => { if (t === 2) { exit.x = x; exit.y = y; } }));
  return exit;
};

LEVELS.forEach((level, i) => {
  const tag = `L${i + 1}`, map = level.map, h = map.length, w = map[0].length;
  const canStand = makeCanStand(level);
  map.forEach((row, y) => { if (row.length !== w) fail(`${tag} row ${y} not rectangular`); });
  for (let x = 0; x < w; x += 1) if (!WALL(map[0][x]) || !WALL(map[h - 1][x])) fail(`${tag} open border x=${x}`);
  for (let y = 0; y < h; y += 1) if (!WALL(map[y][0]) || !WALL(map[y][w - 1])) fail(`${tag} open border y=${y}`);

  let exitCount = 0, passableCount = 0, exit = null;
  map.forEach((row, y) => row.forEach((t, x) => {
    if (t === 2) { exitCount += 1; exit = { x, y }; }
    if (!WALL(t)) passableCount += 1;
  }));
  if (exitCount !== 1) fail(`${tag} has ${exitCount} exit tiles`);

  const seen = reachableFrom(level);
  if (seen.size !== passableCount) fail(`${tag} only ${seen.size}/${passableCount} passable cells reachable`);

  const checkPoint = (label, x, y) => {
    const t = (map[Math.floor(y)] || [])[Math.floor(x)];
    const k = Math.floor(y) * w + Math.floor(x);
    if (t === undefined || WALL(t) || !seen.has(k) || !canStand(x, y)) {
      fail(`${tag} ${label} (${x},${y}) invalid/unreachable`);
    }
  };
  checkPoint('start', level.start.x, level.start.y);
  (level.inversions || []).forEach((p, j) => checkPoint(`inversion${j}`, p.x, p.y));
  (level.relics || []).forEach((p, j) => checkPoint(`relic${j}`, p.x, p.y));
  if (exit) checkPoint('exit', exit.x + 0.5, exit.y + 0.5);
});

// ---------- Runtime simulation: Swarm determinism + AutoPilot smoke ----------

const simSandbox = { window: {}, console };
simSandbox.window.Maze3D = simSandbox.Maze3D = {};
vm.createContext(simSandbox);
for (const f of ['config.js', 'autopilot.js', 'interactions.js', 'entities.js']) {
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'js', f), 'utf8'), simSandbox);
}
const { CONFIG, AutoPilot, CreatureSwarm, hasLineOfSight, isWallCell } = simSandbox.Maze3D;

for (const i of [0, 24, 49]) {
  const level = LEVELS[i], canStand = makeCanStand(level), exit = findExit(level);
  const avoid = [...(level.inversions || []), ...(level.relics || []), { x: exit.x + 0.5, y: exit.y + 0.5 }];

  // Swarm determinism, bounds & rail invariants
  const a = new CreatureSwarm(), b = new CreatureSwarm();
  const cfg = { types: level.creatureTypes, count: level.creatureCount, start: level.start, avoid };
  a.reset(level.map, cfg, 73);
  b.reset(level.map, cfg, 73);
  for (let s = 0; s < 120; s += 1) { a.update(1 / 60); b.update(1 / 60); }
  a.update(0); a.update(-1); a.update(NaN);
  a.creatures.forEach((c, ci) => {
    if (!Number.isFinite(c.x) || !Number.isFinite(c.y) || !canStand(c.x, c.y)) {
      fail(`L${i + 1} creature ${ci} invalid pos ${c.x},${c.y}`);
    }
    if (c.x !== b.creatures[ci].x || c.y !== b.creatures[ci].y) {
      fail(`L${i + 1} swarm not deterministic`);
    }
  });

  // AutoPilot smart exit + movement bounds
  const auto = new AutoPilot(CONFIG);
  const items = {
    relics: level.relics.map(p => ({ x: p.x, y: p.y, collected: false })),
    anomalies: level.inversions.map(p => ({ x: p.x, y: p.y, consumed: false })),
  };
  auto.reset(level.map, { ...level.start }, exit, (i + 1) * 613 + 17, { smart: true, items, interact: true });
  const player = { x: level.start.x, y: level.start.y, angle: level.start.angle || 0 };
  const moveScale = (level.theme && level.theme.moveScale) || 1;
  let completed = false;
  for (let step = 0; step < 36000; step += 1) {
    const px = player.x, py = player.y, phase = auto.phase;
    auto.advance(player, 1 / 60, CONFIG.moveSpeed * moveScale, canStand);
    if (!Number.isFinite(player.x) || !Number.isFinite(player.y) || !canStand(player.x, player.y)) {
      fail(`L${i + 1} smart pilot hit wall or went non-finite`);
      break;
    }
    if (phase === 'navigate' && Math.abs(player.x - px) > 1e-9 && Math.abs(player.y - py) > 1e-9) {
      fail(`L${i + 1} smart pilot moved diagonally`);
      break;
    }
    items.relics.forEach(r => { if (!r.collected && Math.hypot(r.x - player.x, r.y - player.y) < 0.42) r.collected = true; });
    items.anomalies.forEach(n => { if (!n.consumed && Math.hypot(n.x - player.x, n.y - player.y) < 0.45) n.consumed = true; });
    if (level.map[Math.floor(player.y)][Math.floor(player.x)] === 2 && !auto.itemsPending) {
      completed = true;
      break;
    }
  }
  if (!completed) fail(`L${i + 1} smart pilot never exited`);
}

// LOS & out-of-bounds wall primitive sanity
const ROOM = [
  [1, 1, 1, 1, 1],
  [1, 0, 1, 0, 1],
  [1, 0, 0, 0, 1],
  [1, 1, 1, 1, 1],
];
if (!hasLineOfSight(ROOM, 1.5, 2.5, 3.5, 2.5) || hasLineOfSight(ROOM, 1.5, 1.5, 3.5, 1.5)) {
  fail('LOS wall check failed');
}
if (!isWallCell(ROOM, -1, 0) || !isWallCell(ROOM, 2, 1)) fail('isWallCell failed');

console.log(failures === 0 ? `ALL VALID (${LEVELS.length} levels)` : `${failures} FAILURES`);
process.exit(failures === 0 ? 0 : 1);
