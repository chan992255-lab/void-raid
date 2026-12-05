import { TILE, ZONES } from './config.js';
import { clamp, rand, pick } from './geom.js';

export const MAP_COLS = 50;
export const MAP_ROWS = 38;

export const ROOMS = [
  { zone: 'outer', x: 2, y: 24, w: 18, h: 12 },
  { zone: 'cargo', x: 2, y: 4, w: 19, h: 11 },
  { zone: 'repair', x: 30, y: 24, w: 17, h: 11 },
  { zone: 'security', x: 30, y: 4, w: 18, h: 12 },
  { zone: 'power', x: 20, y: 16, w: 10, h: 8 },
];

const CORRIDORS = [
  { x: 9, y: 14, w: 4, h: 11 },   // cargo ↔ outer
  { x: 19, y: 29, w: 12, h: 3 },  // outer ↔ repair
  { x: 20, y: 8, w: 11, h: 3 },   // cargo ↔ security
  { x: 24, y: 15, w: 3, h: 2 },   // security ↔ power
  { x: 22, y: 23, w: 3, h: 2 },   // power ↔ outer
  { x: 29, y: 23, w: 3, h: 5 },   // power ↔ repair
];

// Solid cover islands inside rooms (cell units).
const COVER = [
  // outer
  [6, 26, 2, 1], [14, 26, 2, 1], [11, 28, 1, 2], [7, 31, 3, 1], [16, 33, 2, 2], [4, 28, 1, 1], [15, 30, 1, 1],
  // cargo
  [5, 6, 2, 2], [10, 5, 1, 3], [15, 6, 2, 1], [7, 11, 3, 1], [13, 12, 2, 2], [18, 9, 1, 2], [3, 9, 1, 2],
  // repair
  [33, 26, 2, 2], [38, 25, 1, 3], [43, 27, 2, 1], [35, 31, 3, 1], [41, 32, 2, 1], [45, 25, 1, 2],
  // security
  [33, 6, 2, 2], [37, 5, 1, 3], [42, 7, 2, 2], [45, 11, 2, 1], [34, 12, 3, 1], [40, 13, 2, 2], [46, 8, 1, 1],
  // power
  [21, 17, 1, 2], [28, 22, 1, 2], [21, 22, 2, 1], [27, 17, 2, 1],
];

const CRATES = [
  // outer (safe pickings)
  { x: 4, y: 25, zone: 'outer', kind: 'debris' },
  { x: 16, y: 27, zone: 'outer', kind: 'crate' },
  { x: 8, y: 34, zone: 'outer', kind: 'debris' },
  { x: 17, y: 31, zone: 'outer', kind: 'crate' },
  { x: 12, y: 33, zone: 'outer', kind: 'crate' },
  // cargo
  { x: 3, y: 13, zone: 'cargo', kind: 'crate' },
  { x: 8, y: 8, zone: 'cargo', kind: 'crate' },
  { x: 17, y: 5, zone: 'cargo', kind: 'crate' },
  { x: 19, y: 12, zone: 'cargo', kind: 'debris' },
  { x: 12, y: 9, zone: 'cargo', kind: 'crate' },
  { x: 6, y: 13, zone: 'cargo', kind: 'crate' },
  // security (high value)
  { x: 31, y: 5, zone: 'security', kind: 'crate' },
  { x: 36, y: 10, zone: 'security', kind: 'crate' },
  { x: 44, y: 5, zone: 'security', kind: 'crate' },
  { x: 46, y: 14, zone: 'security', kind: 'crate' },
  { x: 39, y: 8, zone: 'security', kind: 'crate' },
  // repair
  { x: 31, y: 33, zone: 'repair', kind: 'crate' },
  { x: 36, y: 28, zone: 'repair', kind: 'crate' },
  { x: 45, y: 31, zone: 'repair', kind: 'crate' },
  { x: 42, y: 25, zone: 'repair', kind: 'debris' },
  // power
  { x: 20, y: 17, zone: 'power', kind: 'crate' },
  { x: 29, y: 22, zone: 'power', kind: 'crate' },
];

const SPAWNS = [
  // outer
  { type: 'chaser', x: 16, y: 26, patrol: [[16, 26], [18, 31], [13, 34]] },
  { type: 'chaser', x: 11, y: 34, patrol: [[11, 34], [17, 34], [13, 30]] },
  // cargo
  { type: 'chaser', x: 6, y: 9, patrol: [[6, 9], [9, 5], [16, 8]] },
  { type: 'sniper', x: 17, y: 7, patrol: [[17, 7], [18, 12], [13, 13]] },
  { type: 'shield', x: 11, y: 7, patrol: [[11, 7], [14, 10], [8, 12]] },
  { type: 'support', x: 4, y: 6, patrol: [[4, 6], [7, 9], [5, 12]] },
  // corridor guard
  { type: 'chaser', x: 10, y: 19, patrol: [[10, 19], [10, 22], [10, 16]] },
  // repair (light)
  { type: 'chaser', x: 33, y: 30, patrol: [[33, 30], [37, 32], [40, 27]] },
  { type: 'support', x: 44, y: 33, patrol: [[44, 33], [41, 30], [45, 28]] },
  // security
  { type: 'sniper', x: 46, y: 6, patrol: [[46, 6], [43, 10], [46, 13]] },
  { type: 'sniper', x: 32, y: 8, patrol: [[32, 8], [31, 13], [36, 14]] },
  { type: 'shield', x: 38, y: 11, patrol: [[38, 11], [42, 12], [39, 6]] },
  { type: 'chaser', x: 45, y: 13, patrol: [[45, 13], [42, 5], [46, 9]] },
  { type: 'support', x: 33, y: 13, patrol: [[33, 13], [36, 12], [31, 8]] },
  // elite guardian
  { type: 'elite', x: 40, y: 4, patrol: [[40, 4], [44, 8], [37, 8]] },
  // power room guards
  { type: 'chaser', x: 22, y: 18, patrol: [[22, 18], [26, 17], [24, 22]] },
  { type: 'chaser', x: 27, y: 21, patrol: [[27, 21], [23, 21], [26, 17]] },
];

const EXITS_DEF = [
  { id: 'A', x: 4, y: 33, zone: 'outer' },
  { id: 'B', x: 45, y: 6, zone: 'security' },
];

const STATIONS = [
  { x: 34, y: 30, name: '정비 스테이션' },
  { x: 43, y: 30, name: '보급 스테이션' },
];

const GENERATORS = [
  { x: 32, y: 11, name: '보안 발전기 1' },
  { x: 46, y: 9, name: '보안 발전기 2' },
];

const SCAN_POINTS = [
  { x: 18, y: 12, zone: 'cargo', name: '화물 구역 신호탐지' },
  { x: 39, y: 33, zone: 'repair', name: '정비 구역 신호탑' },
];

const INTEL_SPOTS = [
  { x: 43, y: 14 }, { x: 35, y: 7 }, { x: 32, y: 5 },
];

function idx(world, cx, cy) { return cy * world.cols + cx; }

function carve(world, cx, cy, w, h) {
  for (let y = cy; y < cy + h; y++) {
    for (let x = cx; x < cx + w; x++) {
      if (x > 0 && y > 0 && x < world.cols - 1 && y < world.rows - 1) world.solid[idx(world, x, y)] = 0;
    }
  }
}

function fillRoom(world, r, zoneIndex) {
  carve(world, r.x, r.y, r.w, r.h);
  for (let y = r.y; y < r.y + r.h; y++) {
    for (let x = r.x; x < r.x + r.w; x++) {
      world.zone[idx(world, x, y)] = zoneIndex;
    }
  }
}

export function buildWorld(seed = Math.random()) {
  let s = Math.floor(seed * 1e9) || 12345;
  const rnd = () => { s = (s * 1103515245 + 12345) & 0x7fffffff; return s / 0x7fffffff; };

  const world = {
    cols: MAP_COLS,
    rows: MAP_ROWS,
    tile: TILE,
    width: MAP_COLS * TILE,
    height: MAP_ROWS * TILE,
    solid: new Uint8Array(MAP_COLS * MAP_ROWS).fill(1),
    cover: new Uint8Array(MAP_COLS * MAP_ROWS),
    zone: new Uint8Array(MAP_COLS * MAP_ROWS),
    explored: new Uint8Array(MAP_COLS * MAP_ROWS),
    zoneDefs: ZONES,
    crates: [],
    spawns: [],
    exits: [],
    stations: [],
    generators: [],
    scanPoints: [],
    intelSpots: [],
    decals: [],
    bossRoom: null,
    startX: 0,
    startY: 0,
  };

  const zi = {};
  let n = 1;
  for (const k of Object.keys(ZONES)) zi[k] = n++;

  for (const r of ROOMS) fillRoom(world, r, zi[r.zone]);
  for (const c of CORRIDORS) {
    carve(world, c.x, c.y, c.w, c.h);
    for (let y = c.y; y < c.y + c.h; y++) {
      for (let x = c.x; x < c.x + c.w; x++) {
        if (world.zone[idx(world, x, y)] === 0) world.zone[idx(world, x, y)] = zi.corridor;
      }
    }
  }

  for (const [x, y, w, h] of COVER) {
    for (let yy = y; yy < y + h; yy++) {
      for (let xx = x; xx < x + w; xx++) {
        if (xx > 0 && yy > 0 && xx < world.cols - 1 && yy < world.rows - 1) {
          world.solid[idx(world, xx, yy)] = 1;
          world.cover[idx(world, xx, yy)] = 1;
        }
      }
    }
  }

  // openings / doors — decorative floor markings are added as decals
  for (const c of CORRIDORS) {
    world.decals.push({ type: 'door', x: c.x * TILE, y: c.y * TILE, w: c.w * TILE, h: c.h * TILE, zone: zi.corridor });
  }

  // helper: nearest open cell to a requested cell
  const openNear = (cx, cy, maxR = 4) => {
    if (!world.solid[idx(world, clamp(cx, 0, world.cols - 1), clamp(cy, 0, world.rows - 1))]) return { x: cx, y: cy };
    for (let r = 1; r <= maxR; r++) {
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
          const x = cx + dx, y = cy + dy;
          if (x < 1 || y < 1 || x >= world.cols - 1 || y >= world.rows - 1) continue;
          if (!world.solid[idx(world, x, y)]) return { x, y };
        }
      }
    }
    return { x: cx, y: cy };
  };

  for (const c of CRATES) {
    const p = openNear(c.x, c.y);
    world.crates.push({
      id: `crate-${world.crates.length}`,
      x: (p.x + 0.5) * TILE,
      y: (p.y + 0.5) * TILE,
      zone: c.zone,
      kind: c.kind,
      searched: false,
      loot: null,
      seed: rnd(),
    });
  }

  for (const sp of SPAWNS) {
    const p = openNear(sp.x, sp.y);
    world.spawns.push({
      type: sp.type,
      x: (p.x + 0.5) * TILE,
      y: (p.y + 0.5) * TILE,
      patrol: sp.patrol.map(([x, y]) => {
        const q = openNear(x, y);
        return { x: (q.x + 0.5) * TILE, y: (q.y + 0.5) * TILE };
      }),
    });
  }

  for (const e of EXITS_DEF) {
    const p = openNear(e.x, e.y);
    world.exits.push({ ...e, x: (p.x + 0.5) * TILE, y: (p.y + 0.5) * TILE, discovered: false });
  }

  for (const st of STATIONS) {
    const p = openNear(st.x, st.y);
    world.stations.push({ ...st, x: (p.x + 0.5) * TILE, y: (p.y + 0.5) * TILE, used: false });
  }

  for (const g of GENERATORS) {
    const p = openNear(g.x, g.y);
    world.generators.push({ ...g, x: (p.x + 0.5) * TILE, y: (p.y + 0.5) * TILE, hp: 130, maxHp: 130, destroyed: false });
  }

  for (const sp of SCAN_POINTS) {
    const p = openNear(sp.x, sp.y);
    world.scanPoints.push({ ...sp, x: (p.x + 0.5) * TILE, y: (p.y + 0.5) * TILE, scanned: false });
  }

  world.intelSpots = INTEL_SPOTS.map((p) => {
    const q = openNear(p.x, p.y);
    return { x: (q.x + 0.5) * TILE, y: (q.y + 0.5) * TILE };
  });

  const bossCell = openNear(25, 20);
  world.bossRoom = {
    x: (bossCell.x + 0.5) * TILE,
    y: (bossCell.y + 0.5) * TILE,
    r: 330,
    triggered: false,
  };

  const start = openNear(5, 30);
  world.startX = (start.x + 0.5) * TILE;
  world.startY = (start.y + 0.5) * TILE;

  // ambient decals for map identity
  for (let i = 0; i < 90; i++) {
    const cx = 2 + Math.floor(rnd() * (world.cols - 4));
    const cy = 2 + Math.floor(rnd() * (world.rows - 4));
    if (world.solid[idx(world, cx, cy)]) continue;
    world.decals.push({
      type: rnd() < 0.5 ? 'scuff' : 'star',
      x: (cx + rnd()) * TILE,
      y: (cy + rnd()) * TILE,
      size: 6 + rnd() * 26,
      a: 0.04 + rnd() * 0.09,
    });
  }

  world.zoneName = (cx, cy) => {
    const z = world.zone[idx(world, clamp(cx, 0, world.cols - 1), clamp(cy, 0, world.rows - 1))];
    for (const k of Object.keys(zi)) if (zi[k] === z) return ZONES[k];
    return ZONES.outer;
  };

  world.cellZone = (cx, cy) => {
    if (cx < 0 || cy < 0 || cx >= world.cols || cy >= world.rows) return null;
    return world.zone[idx(world, cx, cy)];
  };

  world.zoneId = zi;
  return world;
}

export const ZONE_IDS = { outer: 1, cargo: 2, repair: 3, security: 4, power: 5, corridor: 6 };
