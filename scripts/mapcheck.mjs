import { buildWorld } from '../src/map.js';
import { TILE } from '../src/config.js';

let fails = 0;
for (let seed = 0.1; seed < 0.95; seed += 0.2) {
  const w = buildWorld(seed);
  const idx = (x, y) => y * w.cols + x;
  const startC = [Math.floor(w.startX / TILE), Math.floor(w.startY / TILE)];
  const seen = new Uint8Array(w.cols * w.rows);
  const q = [startC]; seen[idx(startC[0], startC[1])] = 1;
  while (q.length) {
    const [x, y] = q.pop();
    for (const [dx, dy] of [[1,0],[-1,0],[0,1],[0,-1]]) {
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= w.cols || ny >= w.rows) continue;
      if (seen[idx(nx, ny)] || w.solid[idx(nx, ny)]) continue;
      seen[idx(nx, ny)] = 1; q.push([nx, ny]);
    }
  }
  const reach = (x, y) => seen[idx(Math.floor(x / TILE), Math.floor(y / TILE))] === 1;
  const bad = [];
  for (const c of w.crates) if (!reach(c.x, c.y)) bad.push('crate ' + c.id);
  for (const e of w.exits) if (!reach(e.x, e.y)) bad.push('exit ' + e.id);
  for (const s of w.stations) if (!reach(s.x, s.y)) bad.push('station');
  for (const g of w.generators) if (!reach(g.x, g.y)) bad.push('gen');
  for (const s of w.scanPoints) if (!reach(s.x, s.y)) bad.push('scan');
  for (const p of w.intelSpots) if (!reach(p.x, p.y)) bad.push('intel');
  for (const s of w.spawns) if (!reach(s.x, s.y)) bad.push('spawn ' + s.type);
  if (!reach(w.bossRoom.x, w.bossRoom.y)) bad.push('boss');
  const spawnedInWall = w.spawns.filter((s) => w.solid[idx(Math.floor(s.x/TILE), Math.floor(s.y/TILE))]).length;
  const cratesInWall = w.crates.filter((c) => w.solid[idx(Math.floor(c.x/TILE), Math.floor(c.y/TILE))]).length;
  console.log('seed', seed.toFixed(2), 'reachable cells', seen.reduce((a,b)=>a+b,0), bad.length ? 'UNREACHABLE: ' + bad.join(',') : 'all reachable', 'inWall spawns', spawnedInWall, 'crates', cratesInWall);
  if (bad.length || spawnedInWall || cratesInWall) fails++;
}
process.exit(fails ? 1 : 0);
