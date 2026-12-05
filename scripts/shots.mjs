import { chromium } from '/workspace/e2e/node_modules/playwright/index.mjs';
import fs from 'node:fs';
import path from 'node:path';

const DIST = '/workspace/projects/void-raid/dist';
const OUT = '/workspace/downloads/void-raid-qa';
fs.mkdirSync(OUT, { recursive: true });
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png' };
const browser = await chromium.launch({
  executablePath: '/workspace/.cache/ms-playwright/chromium-1140/chrome-linux/chrome',
  args: ['--autoplay-policy=no-user-gesture-required'],
});
const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, locale: 'ko-KR', timezoneId: 'Asia/Seoul' });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
await page.route('http://void-raid.local/**', async (route) => {
  const url = new URL(route.request().url());
  let p = url.pathname === '/' ? '/index.html' : url.pathname;
  const file = path.join(DIST, decodeURIComponent(p));
  if (!fs.existsSync(file)) return route.fulfill({ status: 404, body: '' });
  route.fulfill({ status: 200, contentType: MIME[path.extname(file)] || 'application/octet-stream', body: fs.readFileSync(file) });
});
await page.goto('http://void-raid.local/', { waitUntil: 'load' });
await page.waitForTimeout(1000);
await page.screenshot({ path: `${OUT}/20-hangar.png` });

await page.evaluate(() => {
  const s = window.__VOID__.save;
  s.data.materials = { alloy: 120, circuit: 40, cell: 30 };
  s.data.credits = 4200;
  s.data.warehouse = [{ id: 'rarealloy', qty: 2 }, { id: 'circuitcore', qty: 3 }, { id: 'modulecache', qty: 1 }];
  s.write();
  window.__VOID__.ui.refreshHangar();
});
await page.waitForTimeout(400);
await page.screenshot({ path: `${OUT}/21-hangar-warehouse.png` });

await page.click('#btnDeploy');
await page.waitForTimeout(300);
await page.screenshot({ path: `${OUT}/22-briefing.png` });
await page.click('#briefGo');
await page.waitForTimeout(900);
await page.screenshot({ path: `${OUT}/23-start.png` });

// move to cargo zone and show combat
await page.evaluate(() => {
  const g = window.__VOID__.game;
  g.player.x = 640; g.player.y = 640;
  g.player.angle = 0.2;
  g.player.invuln = 30;
});
await page.waitForTimeout(1300);
await page.screenshot({ path: `${OUT}/24-cargo.png` });

// combat: enemies near
await page.evaluate(() => {
  const g = window.__VOID__.game;
  g.spawnEnemy('chaser', g.player.x + 220, g.player.y - 60);
  g.spawnEnemy('sniper', g.player.x + 330, g.player.y + 90);
  g.spawnEnemy('shield', g.player.x - 160, g.player.y + 120);
  g.spawnEnemy('support', g.player.x + 140, g.player.y + 220);
  g.enemies.forEach((e) => { e.state = 'chase'; e.lastSeen = { x: g.player.x, y: g.player.y }; });
  g.player.ammo = 22;
});
await page.mouse.move(1000, 330);
await page.mouse.down();
for (let i = 0; i < 12; i++) {
  await page.mouse.move(1000 - i * 8, 330 + i * 4);
  await page.waitForTimeout(60);
}
await page.mouse.up();
await page.screenshot({ path: `${OUT}/25-combat.png` });
await page.keyboard.press('KeyQ');
await page.waitForTimeout(160);
await page.screenshot({ path: `${OUT}/26-emp.png` });

// boss room
await page.evaluate(() => {
  const g = window.__VOID__.game;
  g.player.x = g.world.bossRoom.x; g.player.y = g.world.bossRoom.y + 200;
  g.player.invuln = 999;
  g.enemies = [];
});
await page.waitForTimeout(1400);
const bossState = await page.evaluate(() => {
  const g = window.__VOID__.game;
  return { boss: !!g.boss, awake: g.boss?.awake, hp: g.boss?.hp, state: g.state };
});
await page.screenshot({ path: `${OUT}/27-boss.png` });
console.log('boss', JSON.stringify(bossState));

// hit boss to phase 2
await page.evaluate(() => {
  const g = window.__VOID__.game;
  if (g.boss) { g.boss.awake = true; g.damageBoss(900); }
});
await page.waitForTimeout(900);
await page.screenshot({ path: `${OUT}/28-boss-phase2.png` });
const boss2 = await page.evaluate(() => ({ phase2: window.__VOID__.game.boss?.phase2, hp: window.__VOID__.game.boss?.hp, bullets: window.__VOID__.game.bullets.length }));
console.log('boss2', JSON.stringify(boss2));

// cargo full dialog
await page.evaluate(() => {
  const g = window.__VOID__.game;
  g.player.cargo = [];
  g.player.slots = 3;
  g.addLoot('scrap', 2, { silent: true });
  g.addLoot('rarealloy', 1, { silent: false });
});
await page.waitForTimeout(500);
await page.screenshot({ path: `${OUT}/29-cargo-full.png` });
const modal = await page.evaluate(() => !!document.getElementById('cargoModal'));
console.log('cargoModal', modal);
if (modal) {
  await page.click('[data-drop="scrap"]');
  await page.waitForTimeout(300);
  const after = await page.evaluate(() => ({ state: window.__VOID__.game.state, cargo: window.__VOID__.game.player.cargo, modal: !!document.getElementById('cargoModal') }));
  console.log('afterDrop', JSON.stringify(after));
  await page.screenshot({ path: `${OUT}/30-after-drop.png` });
}

// pause + settings
await page.evaluate(() => { const g = window.__VOID__.game; g.player.slots = g.save.cargoSlots(); if (g.state === 'playing') g.pause(); });
await page.waitForTimeout(300);
await page.screenshot({ path: `${OUT}/31-pause.png` });
await page.click('#pauseSettings');
await page.waitForTimeout(300);
await page.screenshot({ path: `${OUT}/32-settings.png` });
await page.click('#settingsClose');
await page.waitForTimeout(200);
await page.click('#pauseQuit');
await page.waitForTimeout(200);
await page.screenshot({ path: `${OUT}/33-quit-confirm.png` });
await page.click('#cfYes');
await page.waitForTimeout(1600);
await page.screenshot({ path: `${OUT}/34-result-quit.png` });

// mobile landscape + portrait
const mctx = await browser.newContext({ viewport: { width: 844, height: 390 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'ko-KR' });
const mp = await mctx.newPage();
await mp.route('http://void-raid.local/**', async (route) => {
  const url = new URL(route.request().url());
  let p = url.pathname === '/' ? '/index.html' : url.pathname;
  const file = path.join(DIST, decodeURIComponent(p));
  if (!fs.existsSync(file)) return route.fulfill({ status: 404, body: '' });
  route.fulfill({ status: 200, contentType: MIME[path.extname(file)] || 'application/octet-stream', body: fs.readFileSync(file) });
});
await mp.goto('http://void-raid.local/', { waitUntil: 'load' });
await mp.waitForTimeout(900);
await mp.screenshot({ path: `${OUT}/40-mobile-landscape-hangar.png` });
await mp.click('#btnDeploy');
await mp.waitForTimeout(300);
await mp.click('#briefGo');
await mp.waitForTimeout(1000);
await mp.screenshot({ path: `${OUT}/41-mobile-landscape-game.png` });
await mp.evaluate(() => {
  const g = window.__VOID__.game;
  g.player.x = 700; g.player.y = 700;
  g.spawnEnemy('chaser', g.player.x + 180, g.player.y);
  g.spawnEnemy('sniper', g.player.x + 300, g.player.y + 80);
  g.enemies.forEach((e) => { e.state = 'chase'; });
});
await mp.waitForTimeout(1200);
await mp.screenshot({ path: `${OUT}/42-mobile-landscape-combat.png` });

console.log('errors', errors.length, errors.slice(0, 5));
await browser.close();
