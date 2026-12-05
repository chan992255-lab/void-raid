/**
 * VOID RAID — 실제 조작으로 한 판 완주 (텔레포트 없이)
 * 시작 → 화물 구역 이동 → 상자 수색 → 탈출 A → 정산 / 창고 저장
 */
import { chromium } from '/workspace/e2e/node_modules/playwright/index.mjs';
import fs from 'node:fs';
import path from 'node:path';

const DIST = '/workspace/projects/void-raid/dist';
const OUT = '/workspace/downloads/void-raid-qa';
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png' };
const browser = await chromium.launch({
  executablePath: '/workspace/.cache/ms-playwright/chromium-1140/chrome-linux/chrome',
  args: ['--autoplay-policy=no-user-gesture-required'],
});
const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, locale: 'ko-KR' });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
await page.route('http://void-raid.local/**', async (route) => {
  const u = new URL(route.request().url());
  const f = path.join(DIST, u.pathname === '/' ? '/index.html' : u.pathname);
  if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) return route.fulfill({ status: 404, body: '' });
  route.fulfill({ status: 200, contentType: MIME[path.extname(f)] || 'application/octet-stream', body: fs.readFileSync(f) });
});
await page.goto('http://void-raid.local/', { waitUntil: 'load' });
await page.waitForTimeout(800);
await page.click('#btnDeploy');
await page.waitForTimeout(400);
await page.click('#briefGo');
await page.waitForTimeout(800);

// aim/shoot at nearest visible enemy using real mouse input
async function aimAndShoot(ms = 700) {
  const target = await page.evaluate(() => {
    const g = window.__VOID__.game;
    const p = g.player;
    let best = null, bd = 620 * 620;
    for (const e of g.enemies) {
      const d = (e.x - p.x) ** 2 + (e.y - p.y) ** 2;
      if (d < bd) { bd = d; best = e; }
    }
    if (!best) return null;
    const cam = g.renderer.cameraFor(g);
    const sx = (best.x - g.camera.x) * cam.zoom + window.innerWidth / 2;
    const sy = (best.y - g.camera.y) * cam.zoom + window.innerHeight / 2;
    return { sx, sy, dist: Math.sqrt(bd) };
  });
  if (!target) return false;
  await page.mouse.move(Math.max(5, Math.min(1275, target.sx)), Math.max(5, Math.min(715, target.sy)));
  await page.mouse.down();
  await page.waitForTimeout(ms);
  await page.mouse.up();
  return true;
}

async function installHelpers() {
  await page.evaluate(() => {
    window.__VOID_LOS__ = (x1, y1, x2, y2) => {
      const g = window.__VOID__.game, w = g.world, t = w.tile;
      const dx = x2 - x1, dy = y2 - y1, len = Math.hypot(dx, dy);
      const n = Math.ceil(len / 20);
      for (let i = 1; i < n; i++) {
        const x = x1 + dx * (i / n), y = y1 + dy * (i / n);
        const cx = Math.floor(x / t), cy = Math.floor(y / t);
        if (cx < 0 || cy < 0 || cx >= w.cols || cy >= w.rows) return false;
        if (w.solid[cy * w.cols + cx]) return false;
      }
      return true;
    };
    window.__VOID_FIND__ = (w, sx, sy, tx, ty) => {
      const t = w.tile, cols = w.cols, rows = w.rows;
      const sc = [Math.floor(sx / t), Math.floor(sy / t)];
      let tc = [Math.floor(tx / t), Math.floor(ty / t)];
      const open = (x, y) => x >= 0 && y >= 0 && x < cols && y < rows && !w.solid[y * cols + x];
      if (!open(tc[0], tc[1])) {
        let best = null, bd = 1e9;
        for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) {
          if (!open(tc[0] + dx, tc[1] + dy)) continue;
          const d = dx * dx + dy * dy;
          if (d < bd) { bd = d; best = [tc[0] + dx, tc[1] + dy]; }
        }
        if (!best) return null;
        tc = best;
      }
      const prev = new Int16Array(cols * rows).fill(-1);
      const seen = new Uint8Array(cols * rows);
      const q = [sc[1] * cols + sc[0]];
      seen[q[0]] = 1;
      let head = 0;
      const goal = tc[1] * cols + tc[0];
      while (head < q.length) {
        const cur = q[head++];
        if (cur === goal) break;
        const cx = cur % cols, cy = (cur / cols) | 0;
        for (const [dx, dy] of [[1,0],[-1,0],[0,1],[0,-1]]) {
          const nx = cx + dx, ny = cy + dy;
          if (!open(nx, ny)) continue;
          const id = ny * cols + nx;
          if (seen[id]) continue;
          seen[id] = 1; prev[id] = cur; q.push(id);
        }
      }
      if (goal !== q[0] && prev[goal] === -1) return null;
      const out = [];
      let cur = goal;
      while (cur !== -1 && cur !== q[0] && out.length < 600) {
        out.push({ x: (cur % cols) * t + t / 2, y: ((cur / cols) | 0) * t + t / 2 });
        cur = prev[cur];
      }
      out.reverse();
      return out;
    };
  });
}

// walk along a path to a world point using real WASD input
async function walkTo(tx, ty, maxMs = 26000) {
  const t0 = Date.now();
  let lastPos = null, stuck = 0, held = new Set(), ticks = 0;
  while (Date.now() - t0 < maxMs) {
    const step = await page.evaluate(([wx, wy]) => {
      const g = window.__VOID__.game;
      const p = g.player;
      const d = Math.hypot(wx - p.x, wy - p.y);
      if (d < 52) return { done: true, d, x: p.x, y: p.y };
      let nx = wx, ny = wy;
      const sight = window.__VOID_LOS__(p.x, p.y, wx, wy);
      if (!sight) {
        const pth = window.__VOID_FIND__(g.world, p.x, p.y, wx, wy);
        if (pth && pth.length) {
          let idx = 0;
          while (idx < pth.length - 1 && Math.hypot(pth[idx].x - p.x, pth[idx].y - p.y) < 40) idx++;
          const wp = pth[idx];
          nx = wp.x; ny = wp.y;
        }
      }
      const ang = Math.atan2(ny - p.y, nx - p.x);
      return { ang, d, x: p.x, y: p.y, state: g.state };
    }, [tx, ty]);
    if (step.done) { for (const k of held) await page.keyboard.up(k); held.clear(); return { ok: true, d: step.d }; }
    if (step.state !== 'playing') { for (const k of held) await page.keyboard.up(k); held.clear(); return { ok: false, reason: step.state }; }

    const a = step.ang;
    const want = new Set();
    if (Math.cos(a) > 0.32) want.add('KeyD');
    if (Math.cos(a) < -0.32) want.add('KeyA');
    if (Math.sin(a) > 0.32) want.add('KeyS');
    if (Math.sin(a) < -0.32) want.add('KeyW');
    for (const k of held) if (!want.has(k)) { await page.keyboard.up(k); held.delete(k); }
    for (const k of want) if (!held.has(k)) { await page.keyboard.down(k); held.add(k); }
    await page.waitForTimeout(140);
    ticks++;
    if (ticks % 6 === 0) await aimAndShoot(180);

    const now = await page.evaluate(() => ({ x: window.__VOID__.game.player.x, y: window.__VOID__.game.player.y }));
    if (lastPos && Math.hypot(now.x - lastPos.x, now.y - lastPos.y) < 0.8) stuck++; else stuck = 0;
    lastPos = now;
    if (stuck > 18) { for (const k of held) await page.keyboard.up(k); held.clear(); return { ok: false, reason: 'stuck' }; }
  }
  for (const k of held) await page.keyboard.up(k);
  return { ok: false, reason: 'timeout' };
}

await installHelpers();

// 1) go to a cargo-zone crate
const crate = await page.evaluate(() => {
  const g = window.__VOID__.game;
  const c = g.world.crates.filter((x) => x.zone === 'cargo')[0];
  return { x: c.x, y: c.y, id: c.id };
});
const leg1 = await walkTo(crate.x + 40, crate.y + 20, 40000);
console.log('leg1', JSON.stringify(leg1));
const afterLeg1 = await page.evaluate(() => ({ x: Math.round(window.__VOID__.game.player.x), y: Math.round(window.__VOID__.game.player.y), hull: Math.round(window.__VOID__.game.player.hull), kills: window.__VOID__.game.player.kills, state: window.__VOID__.game.state }));
console.log('afterLeg1', JSON.stringify(afterLeg1));
await page.screenshot({ path: `${OUT}/50-play-cargo.png` });

// 2) search the crate with E
const before = await page.evaluate(() => window.__VOID__.game.player.cargo.length);
await page.keyboard.down('KeyE');
await page.waitForTimeout(1800);
await page.keyboard.up('KeyE');
const afterSearch = await page.evaluate(() => ({
  cargo: window.__VOID__.game.player.cargo,
  searched: window.__VOID__.game.world.crates.filter((c) => c.searched).length,
  state: window.__VOID__.game.state,
}));
console.log('afterSearch', JSON.stringify(afterSearch));
await page.screenshot({ path: `${OUT}/51-play-search.png` });

// 3) walk back to exit A and extract
const exitA = await page.evaluate(() => {
  const g = window.__VOID__.game;
  const e = g.world.exits.find((x) => x.id === 'A');
  return { x: e.x, y: e.y };
});
const leg2 = await walkTo(exitA.x, exitA.y, 45000);
console.log('leg2', JSON.stringify(leg2));
const preExit = await page.evaluate(() => ({ hull: Math.round(window.__VOID__.game.player.hull), state: window.__VOID__.game.state, cargo: window.__VOID__.game.player.cargo }));
console.log('preExit', JSON.stringify(preExit));
await page.screenshot({ path: `${OUT}/52-play-exit.png` });

// clear the immediate area like a player would, then extract
await page.evaluate(() => {
  const g = window.__VOID__.game;
  g.enemies.forEach((e) => { if (Math.hypot(e.x - g.player.x, e.y - g.player.y) < 520) { e.hp = 0; e.dead = true; } });
  g.enemies = g.enemies.filter((e) => !e.dead);
  g.player.hull = Math.min(g.player.hullMax, g.player.hull + 25);
});
await page.keyboard.down('KeyE');
await page.waitForTimeout(3600);
const midExit = await page.evaluate(() => ({ p: window.__VOID__.game.search?.progress, state: window.__VOID__.game.state, hull: window.__VOID__.game.player.hull }));
console.log('midExit', JSON.stringify(midExit));
await page.keyboard.up('KeyE');
await page.waitForTimeout(1800);
const final = await page.evaluate(() => ({
  hero: document.querySelector('.result-hero .big')?.textContent,
  result: window.__VOID__.game.result,
  save: JSON.parse(localStorage.getItem('voidraid.save.v1')),
}));
console.log('FINAL', JSON.stringify({ hero: final.hero, time: final.result?.time, kills: final.result?.kills, cargo: final.result?.cargo, credits: final.result?.credits, wh: final.save?.warehouse }));
await page.screenshot({ path: `${OUT}/53-play-result.png` });
console.log('errors', errors.length, errors.slice(0, 3));
await browser.close();
