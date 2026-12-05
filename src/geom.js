export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const TAU = Math.PI * 2;

export function dist(ax, ay, bx, by) { return Math.hypot(bx - ax, by - ay); }
export function dist2(ax, ay, bx, by) { const dx = bx - ax, dy = by - ay; return dx * dx + dy * dy; }
export function angleDiff(a, b) {
  let d = (b - a) % TAU;
  if (d > Math.PI) d -= TAU;
  if (d < -Math.PI) d += TAU;
  return d;
}
export function rand(a = 0, b = 1) { return a + Math.random() * (b - a); }
export function randi(a, b) { return Math.floor(rand(a, b + 0.999999)); }
export function pick(arr) { return arr[Math.floor(Math.random() * arr.length)]; }

// ---- world grid helpers ----
export function isSolidAt(world, px, py) {
  const cx = Math.floor(px / world.tile);
  const cy = Math.floor(py / world.tile);
  if (cx < 0 || cy < 0 || cx >= world.cols || cy >= world.rows) return true;
  return world.solid[cy * world.cols + cx] === 1;
}

export function cellAt(world, px, py) {
  return [Math.floor(px / world.tile), Math.floor(py / world.tile)];
}

// Resolve a circle out of solid cells (2 passes).
export function resolveCircle(world, x, y, r) {
  const t = world.tile;
  let px = x, py = y;
  for (let pass = 0; pass < 2; pass++) {
    let moved = false;
    const minx = Math.floor((px - r) / t), maxx = Math.floor((px + r) / t);
    const miny = Math.floor((py - r) / t), maxy = Math.floor((py + r) / t);
    for (let cy = miny; cy <= maxy; cy++) {
      for (let cx = minx; cx <= maxx; cx++) {
        const solid = cx < 0 || cy < 0 || cx >= world.cols || cy >= world.rows || world.solid[cy * world.cols + cx] === 1;
        if (!solid) continue;
        const left = cx * t, top = cy * t, right = left + t, bottom = top + t;
        const nx = clamp(px, left, right);
        const ny = clamp(py, top, bottom);
        const dx = px - nx, dy = py - ny;
        const d2 = dx * dx + dy * dy;
        if (d2 >= r * r) continue;
        if (d2 > 0.000001) {
          const d = Math.sqrt(d2);
          const push = r - d;
          px += (dx / d) * push;
          py += (dy / d) * push;
        } else {
          // center inside the cell: push out along the shallowest edge
          const toLeft = px - left, toRight = right - px, toTop = py - top, toBottom = bottom - py;
          const m = Math.min(toLeft, toRight, toTop, toBottom);
          if (m === toLeft) px = left - r;
          else if (m === toRight) px = right + r;
          else if (m === toTop) py = top - r;
          else py = bottom + r;
        }
        moved = true;
      }
    }
    if (!moved) break;
  }
  return { x: px, y: py };
}

// Move a circle with wall collision; substeps prevent tunneling.
export function moveCircle(world, x, y, r, dx, dy) {
  const steps = Math.max(1, Math.ceil(Math.hypot(dx, dy) / (r * 0.7)));
  let px = x, py = y;
  for (let i = 0; i < steps; i++) {
    px += dx / steps;
    py += dy / steps;
    const res = resolveCircle(world, px, py, r);
    px = res.x; py = res.y;
  }
  return { x: px, y: py };
}

// Line of sight through the wall grid (samples at sub-tile steps).
export function lineOfSight(world, x1, y1, x2, y2) {
  const dx = x2 - x1, dy = y2 - y1;
  const len = Math.hypot(dx, dy);
  if (len < 1) return true;
  const step = Math.min(20, world.tile * 0.32);
  const n = Math.ceil(len / step);
  for (let i = 1; i < n; i++) {
    const t = i / n;
    if (isSolidAt(world, x1 + dx * t, y1 + dy * t)) return false;
  }
  return true;
}

// Distance from a point along an angle until a wall (or maxDist).
export function rayDist(world, x, y, ang, maxDist) {
  const cos = Math.cos(ang), sin = Math.sin(ang);
  const step = 14;
  let d = 0;
  while (d < maxDist) {
    d += step;
    const px = x + cos * d, py = y + sin * d;
    if (isSolidAt(world, px, py)) {
      // binary refine
      let lo = d - step, hi = d;
      for (let k = 0; k < 4; k++) {
        const mid = (lo + hi) / 2;
        if (isSolidAt(world, x + cos * mid, y + sin * mid)) hi = mid; else lo = mid;
      }
      return lo;
    }
  }
  return maxDist;
}

// Point-in-world solid check used for bullets
export function bulletHitsWall(world, x, y) { return isSolidAt(world, x, y); }

// BFS path over the walkable grid (4-way + diagonals when both orthogonal are free).
export function findPath(world, sx, sy, tx, ty, maxNodes = 2200) {
  const t = world.tile;
  let scx = clamp(Math.floor(sx / t), 0, world.cols - 1);
  let scy = clamp(Math.floor(sy / t), 0, world.rows - 1);
  let tcx = clamp(Math.floor(tx / t), 0, world.cols - 1);
  let tcy = clamp(Math.floor(ty / t), 0, world.rows - 1);
  if (world.solid[scy * world.cols + scx]) return null; // caller can recover
  if (world.solid[tcy * world.cols + tcx]) {
    // find nearest open cell around target
    let best = null, bd = 1e9;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
      const cx = tcx + dx, cy = tcy + dy;
      if (cx < 0 || cy < 0 || cx >= world.cols || cy >= world.rows) continue;
      if (world.solid[cy * world.cols + cx]) continue;
      const d = dx * dx + dy * dy;
      if (d < bd) { bd = d; best = [cx, cy]; }
    }
    if (!best) return null;
    tcx = best[0]; tcy = best[1];
  }
  const W = world.cols;
  const start = scy * W + scx;
  const goal = tcy * W + tcx;
  if (start === goal) return [{ x: tx, y: ty }];
  const prev = new Int32Array(world.cols * world.rows).fill(-1);
  const seen = new Uint8Array(world.cols * world.rows);
  const q = new Int32Array(maxNodes);
  let qh = 0, qt = 0;
  q[qt++] = start; seen[start] = 1;
  let found = false;
  let visited = 0;
  const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
  while (qh < qt && visited < maxNodes) {
    const cur = q[qh++]; visited++;
    if (cur === goal) { found = true; break; }
    const cx = cur % W, cy = (cur / W) | 0;
    for (const [dx, dy] of dirs) {
      const nx = cx + dx, ny = cy + dy;
      if (nx < 0 || ny < 0 || nx >= W || ny >= world.rows) continue;
      const idx = ny * W + nx;
      if (seen[idx] || world.solid[idx]) continue;
      if (dx !== 0 && dy !== 0) {
        // avoid cutting corners
        if (world.solid[cy * W + nx] || world.solid[ny * W + cx]) continue;
      }
      seen[idx] = 1;
      prev[idx] = cur;
      if (qt < maxNodes) q[qt++] = idx;
    }
  }
  if (!found) return null;
  const path = [];
  let cur = goal;
  let guard = 0;
  while (cur !== start && cur !== -1 && guard++ < 4000) {
    path.push({ x: (cur % W) * t + t / 2, y: ((cur / W) | 0) * t + t / 2 });
    cur = prev[cur];
  }
  path.reverse();
  // replace the final node with the exact target
  if (path.length) path[path.length - 1] = { x: tx, y: ty };
  return path;
}

// Ray-circle intersection fraction [0,1] or null — used for fast bullets.
export function segCircle(x1, y1, x2, y2, cx, cy, r) {
  const dx = x2 - x1, dy = y2 - y1;
  const fx = x1 - cx, fy = y1 - cy;
  const a = dx * dx + dy * dy;
  if (a < 1e-9) return null;
  const b = 2 * (fx * dx + fy * dy);
  const c = fx * fx + fy * fy - r * r;
  let disc = b * b - 4 * a * c;
  if (disc < 0) return null;
  disc = Math.sqrt(disc);
  const t1 = (-b - disc) / (2 * a);
  const t2 = (-b + disc) / (2 * a);
  if (t1 >= 0 && t1 <= 1) return t1;
  if (t2 >= 0 && t2 <= 1) return t2;
  if (t1 < 0 && t2 > 1) return 0; // started inside
  return null;
}

export function segSeg(ax, ay, bx, by, cx, cy, dx, dy) {
  const r1 = bx - ax, r2 = by - ay, s1 = dx - cx, s2 = dy - cy;
  const denom = r1 * s2 - r2 * s1;
  if (Math.abs(denom) < 1e-9) return null;
  const t = ((cx - ax) * s2 - (cy - ay) * s1) / denom;
  const u = ((cx - ax) * r2 - (cy - ay) * r1) / denom;
  if (t >= 0 && t <= 1 && u >= 0 && u <= 1) return t;
  return null;
}

export function formatTime(sec) {
  const s = Math.max(0, Math.floor(sec));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

export function uuid() { return Math.random().toString(36).slice(2, 10); }
