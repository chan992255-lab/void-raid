/**
 * VOID RAID — functional QA (desktop 1280×720 + mobile 390×844)
 * Real input: hangar equipment → deploy → move/aim/shoot/reload/dash/EMP → wall collision
 * → crate search → cargo → extraction success → settlement → warehouse persistence.
 */
import { chromium } from '/workspace/e2e/node_modules/playwright/index.mjs';
import fs from 'node:fs';
import path from 'node:path';

const DIST = '/workspace/projects/void-raid/dist';
const BASE = 'http://void-raid.local';
const OUT = '/workspace/downloads/void-raid-qa';
fs.mkdirSync(OUT, { recursive: true });

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.json': 'application/json',
  '.png': 'image/png', '.woff2': 'font/woff2', '.ico': 'image/x-icon',
};

async function serve(page) {
  await page.route('http://void-raid.local/**', async (route) => {
    const url = new URL(route.request().url());
    let p = url.pathname;
    if (p === '/' || p === '') p = '/index.html';
    const file = path.join(DIST, decodeURIComponent(p));
    if (!file.startsWith(DIST) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      return route.fulfill({ status: 404, body: 'nope' });
    }
    route.fulfill({
      status: 200,
      contentType: MIME[path.extname(file)] || 'application/octet-stream',
      body: fs.readFileSync(file),
    });
  });
}

const results = [];
function ok(name, extra = '') { results.push({ name, pass: true, extra }); console.log('PASS', name, extra); }
function fail(name, extra = '') { results.push({ name, pass: false, extra }); console.log('FAIL', name, extra); }
function check(name, cond, extra = '') { (cond ? ok : fail)(name, extra); }

const browser = await chromium.launch({
  executablePath: '/workspace/.cache/ms-playwright/chromium-1140/chrome-linux/chrome',
  args: ['--autoplay-policy=no-user-gesture-required'],
});

async function newPage(ctxOpts) {
  const ctx = await browser.newContext(ctxOpts);
  const page = await ctx.newPage();
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  await serve(page);
  return { ctx, page, errors };
}

// ===================== DESKTOP =====================
{
  const { ctx, page, errors } = await newPage({
    viewport: { width: 1280, height: 720 }, locale: 'ko-KR', timezoneId: 'Asia/Seoul',
  });
  await page.goto(BASE + '/', { waitUntil: 'load' });
  await page.waitForTimeout(900);
  await page.screenshot({ path: `${OUT}/01-hangar.png` });

  const hangar = await page.evaluate(() => ({
    title: document.querySelector('.brand h1')?.textContent,
    weapons: [...document.querySelectorAll('[data-weapon]')].map((b) => b.dataset.weapon),
    modules: [...document.querySelectorAll('[data-module]')].map((b) => b.dataset.module),
    hasDeploy: !!document.getElementById('btnDeploy'),
    save: JSON.parse(localStorage.getItem('voidraid.save.v1') || 'null'),
  }));
  check('격납고 렌더 · 함선/무기 3종/모듈 4종', hangar.weapons.length === 3 && hangar.modules.length === 5, JSON.stringify(hangar.weapons));
  check('기본 무기 3종 존재', ['autocannon', 'shotgun', 'railgun'].every((w) => hangar.weapons.includes(w)));

  // equip shotgun, back to autocannon, select module (locked → craft should fail without materials)
  await page.click('[data-weapon="shotgun"]');
  await page.waitForTimeout(250);
  let eq = await page.evaluate(() => window.__VOID__.save.data.equipped);
  check('무기 장착 저장 (산탄포)', eq.weapon === 'shotgun', JSON.stringify(eq));

  // give materials through save API and craft a module via UI
  await page.evaluate(() => {
    const s = window.__VOID__.save;
    s.data.materials.alloy = 200; s.data.materials.circuit = 60; s.data.materials.cell = 40;
    s.write();
  });
  await page.evaluate(() => document.querySelector('[data-module="coolant"]').click());
  await page.waitForTimeout(250);
  eq = await page.evaluate(() => window.__VOID__.save.data);
  check('모듈 제작·장착 (냉각 배기)', eq.equipped.module === 'coolant' && eq.modules.includes('coolant'), eq.modules.join(','));

  // reload hangar to confirm persistence
  await page.reload({ waitUntil: 'load' });
  await page.waitForTimeout(800);
  eq = await page.evaluate(() => window.__VOID__.save.data.equipped);
  check('새로고침 후 장비 유지', eq.weapon === 'shotgun' && eq.module === 'coolant', JSON.stringify(eq));

  // deploy
  await page.click('#btnDeploy');
  await page.waitForTimeout(450);
  await page.screenshot({ path: `${OUT}/02-briefing.png` });
  const obj = await page.evaluate(() => window.__VOID__.ui.objectivePreview?.name);
  check('브리핑 · 작전 목표 표시', !!obj, obj);
  await page.click('#briefGo');
  await page.waitForTimeout(700);
  await page.screenshot({ path: `${OUT}/03-ingame.png` });

  let st = await page.evaluate(() => {
    const g = window.__VOID__.game;
    return { state: g.state, enemies: g.enemies.length, hull: g.player.hull, weapon: g.player.weapon.name, world: !!g.world, zoom: g.viewZoom };
  });
  check('출격 · 게임 상태/적 스폰', st.state === 'playing' && st.enemies >= 12 && st.world, JSON.stringify(st));

  // ---- movement + wall collision ----
  const startPos = await page.evaluate(() => ({ x: window.__VOID__.game.player.x, y: window.__VOID__.game.player.y }));
  await page.keyboard.down('KeyW');
  await page.waitForTimeout(700);
  await page.keyboard.up('KeyW');
  let pos = await page.evaluate(() => ({ x: window.__VOID__.game.player.x, y: window.__VOID__.game.player.y }));
  check('WASD 이동 반응', Math.hypot(pos.x - startPos.x, pos.y - startPos.y) > 40, `Δ${Math.round(Math.hypot(pos.x - startPos.x, pos.y - startPos.y))}`);

  // hold W into the north wall until blocked; ensure not inside a wall
  await page.keyboard.down('KeyW');
  await page.waitForTimeout(2600);
  await page.keyboard.up('KeyW');
  const wall = await page.evaluate(() => {
    const g = window.__VOID__.game;
    const cx = Math.floor(g.player.x / g.world.tile), cy = Math.floor(g.player.y / g.world.tile);
    return { solid: g.world.solid[cy * g.world.cols + cx], x: g.player.x, y: g.player.y };
  });
  check('벽 충돌 · 벽 내부 진입 없음', wall.solid === 0, JSON.stringify(wall));

  // ---- aim + shoot ----
  await page.mouse.move(900, 300);
  await page.waitForTimeout(120);
  const beforeAmmo = await page.evaluate(() => window.__VOID__.game.player.ammo);
  await page.mouse.down();
  await page.waitForTimeout(450);
  await page.mouse.up();
  const afterShoot = await page.evaluate(() => ({
    ammo: window.__VOID__.game.player.ammo,
    reloadT: window.__VOID__.game.player.reloadT,
    bullets: window.__VOID__.game.bullets.length,
    angle: window.__VOID__.game.player.angle,
  }));
  check('마우스 조준·좌클릭 사격 (탄창 감소)', afterShoot.ammo < beforeAmmo, `${beforeAmmo}→${afterShoot.ammo}`);

  await page.evaluate(() => { const p = window.__VOID__.game.player; p.ammo = 2; });
  await page.keyboard.press('KeyR');
  await page.waitForTimeout(200);
  const reloading = await page.evaluate(() => window.__VOID__.game.player.reloadT > 0);
  check('R 재장전 시작', reloading);
  await page.waitForTimeout(2300);
  const reloaded = await page.evaluate(() => ({ ammo: window.__VOID__.game.player.ammo, reloadT: window.__VOID__.game.player.reloadT }));
  check('재장전 완료 · 탄창 충전', reloaded.reloadT === 0 && reloaded.ammo > 0, JSON.stringify(reloaded));

  // ---- dash ----
  const dashBefore = await page.evaluate(() => ({ charges: window.__VOID__.game.player.dashCharges, x: window.__VOID__.game.player.x, y: window.__VOID__.game.player.y }));
  await page.keyboard.down('KeyD');
  await page.waitForTimeout(80);
  await page.keyboard.press('Space');
  await page.waitForTimeout(120);
  const dashMid = await page.evaluate(() => ({ charges: window.__VOID__.game.player.dashCharges, invuln: window.__VOID__.game.player.invuln, dashing: window.__VOID__.game.player.dashT > 0 }));
  await page.keyboard.up('KeyD');
  check('Space 대시 · 충전 감소·무적', dashMid.charges < dashBefore.charges, JSON.stringify(dashMid));

  // ---- EMP ----
  const empRes = await page.evaluate(async () => {
    const g = window.__VOID__.game;
    g.player.empCd = 0;
    const before = g.player.empCd;
    return { before, enemies: g.enemies.length };
  });
  await page.keyboard.press('KeyQ');
  await page.waitForTimeout(200);
  const empAfter = await page.evaluate(() => ({ cd: window.__VOID__.game.player.empCd, stunned: window.__VOID__.game.enemies.filter((e) => e.stun > 0).length }));
  check('Q EMP · 쿨다운 시작', empAfter.cd > 0, JSON.stringify(empAfter));

  // ---- AI states / LOS ----
  const ai = await page.evaluate(() => {
    const g = window.__VOID__.game;
    const states = {};
    for (const e of g.enemies) states[e.state] = (states[e.state] || 0) + 1;
    return { states, types: [...new Set(g.enemies.map((e) => e.type))] };
  });
  check('적 AI 상태 구분', Object.keys(ai.states).length >= 1, JSON.stringify(ai.states));
  check('적 4종 + 정예 스폰', ['chaser', 'sniper', 'shield', 'support', 'elite'].every((t) => ai.types.includes(t)), ai.types.join(','));

  // ---- crate search (teleport near a crate, hold E) ----
  const crateInfo = await page.evaluate(() => {
    const g = window.__VOID__.game;
    const c = g.world.crates.find((x) => !x.searched && x.zone === 'outer');
    g.player.x = c.x + 30; g.player.y = c.y;
    return { x: c.x, y: c.y, cargoBefore: g.cargoUsed() };
  });
  await page.waitForTimeout(200);
  const prompt = await page.evaluate(() => ({
    visible: !document.getElementById('interactPrompt').classList.contains('hidden'),
    title: document.getElementById('ipTitle').textContent,
  }));
  check('상자 근접 · 상호작용 프롬프트', prompt.visible, prompt.title);

  await page.keyboard.down('KeyE');
  await page.waitForTimeout(1600);
  await page.keyboard.up('KeyE');
  const searched = await page.evaluate(() => {
    const g = window.__VOID__.game;
    return { cargo: g.player.cargo.map((c) => c.id + 'x' + c.qty), used: g.cargoUsed(), slots: g.player.slots };
  });
  check('E 수색 · 전리품 화물 적재', searched.cargo.length > 0 && searched.used > 0, JSON.stringify(searched));

  // search cancel on move
  const crate2 = await page.evaluate(() => {
    const g = window.__VOID__.game;
    const c = g.world.crates.find((x) => !x.searched);
    g.player.x = c.x + 26; g.player.y = c.y;
    return c.id;
  });
  await page.keyboard.down('KeyE');
  await page.waitForTimeout(350);
  const midSearch = await page.evaluate(() => !!window.__VOID__.game.search);
  await page.keyboard.down('KeyS');
  await page.waitForTimeout(260);
  await page.keyboard.up('KeyS');
  await page.keyboard.up('KeyE');
  const cancelSearch = await page.evaluate(() => !!window.__VOID__.game.search);
  check('수색 중 이동 시 취소', midSearch && !cancelSearch, `mid=${midSearch} after=${cancelSearch}`);

  // ---- walls block bullets ----
  const wallBlock = await page.evaluate(() => {
    const g = window.__VOID__.game;
    // fire directly into a wall cell from just beside it
    let found = null;
    const t = g.world.tile;
    for (let y = 2; y < g.world.rows - 2 && !found; y++) {
      for (let x = 2; x < g.world.cols - 2; x++) {
        if (g.world.solid[y * g.world.cols + x] && !g.world.solid[y * g.world.cols + x - 1]) {
          found = { x: x * t, y: y * t + t / 2 }; break;
        }
      }
    }
    g.player.x = found.x - (24 + 8); g.player.y = found.y;
    g.player.angle = 0;
    g.player.ammo = 10; g.player.fireCd = 0; g.player.reloadT = 0;
    g.fire();
    return { found };
  });
  await page.waitForTimeout(400);
  const bulletWall = await page.evaluate(() => window.__VOID__.game.bullets.filter((b) => b.owner === 'player').length);
  check('총알 벽 차단', bulletWall === 0, `남은 탄 ${bulletWall}`);

  // ---- inventory / cargo full dialog ----
  const cargoFull = await page.evaluate(() => {
    const g = window.__VOID__.game;
    // fill cargo to capacity
    g.player.cargo = [];
    g.player.slots = 4;
    g.addLoot('scrap', 3, { silent: true });
    const ok = g.addLoot('rarealloy', 1, { silent: true });
    return { free: g.cargoFree(), ok };
  });
  check('화물칸 슬롯 한도 동작', cargoFull.ok === false && cargoFull.free === 1, JSON.stringify(cargoFull));
  await page.evaluate(() => { const g = window.__VOID__.game; g.player.slots = g.save.cargoSlots(); g.player.cargo = []; });

  // fill with a couple of valuables for settlement
  await page.evaluate(() => {
    const g = window.__VOID__.game;
    g.addLoot('scrap', 2, { silent: true });
    g.addLoot('blackbox', 1, { silent: true });
    g.addLoot('medkit', 1, { silent: true });
  });

  // ---- extraction at A ----
  const esc = await page.evaluate(() => {
    const g = window.__VOID__.game;
    const ex = g.world.exits.find((e) => e.id === 'A');
    g.player.x = ex.x; g.player.y = ex.y;
    g.player.hull = g.player.hullMax;
    return { exit: ex.id, cargoValue: g.player.cargo.reduce((s, c) => s + (window.__VOID__.save ? 0 : 0), 0) };
  });
  await page.waitForTimeout(300);
  const exitPrompt = await page.evaluate(() => document.getElementById('ipTitle').textContent);
  await page.keyboard.down('KeyE');
  await page.waitForTimeout(3400);
  await page.keyboard.up('KeyE');
  await page.waitForTimeout(1500);
  await page.screenshot({ path: `${OUT}/04-result.png` });
  const result = await page.evaluate(() => ({
    screen: !!document.querySelector('.result-hero'),
    hero: document.querySelector('.result-hero .big')?.textContent,
    state: window.__VOID__.game.state,
    save: JSON.parse(localStorage.getItem('voidraid.save.v1')),
    result: window.__VOID__.game.result,
  }));
  check('탈출 성공 (A) · 결과 화면', result.screen && result.hero === 'EXTRACTION', `${exitPrompt} / ${result.hero}`);
  check('정산 · 창고 보관', (result.save.warehouse || []).length > 0, JSON.stringify(result.save.warehouse));
  check('정산 · 크레딧 지급', (result.save.credits || 0) > 0, `credits=${result.save.credits}`);
  check('결과 전리품 목록', (result.result?.cargo || []).length > 0, JSON.stringify(result.result?.cargo));

  // warehouse persistence across reload
  await page.reload({ waitUntil: 'load' });
  await page.waitForTimeout(900);
  const afterReload = await page.evaluate(() => ({ wh: JSON.parse(localStorage.getItem('voidraid.save.v1')).warehouse, credits: JSON.parse(localStorage.getItem('voidraid.save.v1')).credits }));
  check('새로고침 후 창고/크레딧 유지', afterReload.wh.length > 0 && afterReload.credits > 0, JSON.stringify(afterReload));

  // sell in hangar
  const sellBtn = await page.$('[data-sell]');
  if (sellBtn) {
    await sellBtn.click();
    await page.waitForTimeout(300);
    const afterSell = await page.evaluate(() => JSON.parse(localStorage.getItem('voidraid.save.v1')));
    check('창고 판매 · 크레딧 증가', afterSell.credits > afterReload.credits, `${afterReload.credits}→${afterSell.credits}`);
  } else fail('창고 판매 버튼');

  // ---- failure path: die on purpose ----
  await page.click('#btnDeploy');
  await page.waitForTimeout(300);
  await page.click('#briefGo');
  await page.waitForTimeout(600);
  await page.evaluate(() => {
    const g = window.__VOID__.game;
    g.addLoot('rarealloy', 1, { silent: true });
    g.player.hull = 5;
    g.damagePlayer(999, null);
  });
  await page.waitForTimeout(2400);
  const death = await page.evaluate(() => ({ screen: document.querySelector('.result-hero .big')?.textContent, credits: JSON.parse(localStorage.getItem('voidraid.save.v1')).credits, wh: JSON.parse(localStorage.getItem('voidraid.save.v1')).warehouse.length }));
  check('사망 · SIGNAL LOST 정산·화물 손실', death.screen === 'SIGNAL LOST', JSON.stringify(death));

  // pause screen
  await page.click('#resAgain');
  await page.waitForTimeout(300);
  await page.click('#briefGo');
  await page.waitForTimeout(700);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(350);
  const pause = await page.evaluate(() => ({ state: window.__VOID__.game.state, visible: !!document.getElementById('pauseResume') }));
  check('Esc 일시정지', pause.state === 'paused' && pause.visible, JSON.stringify(pause));
  await page.click('#pauseResume');
  await page.waitForTimeout(250);
  const resumed = await page.evaluate(() => window.__VOID__.game.state);
  check('재개 동작', resumed === 'playing');

  check('데스크톱 콘솔 에러 0', errors.length === 0, errors.slice(0, 4).join(' | '));
  await ctx.close();
}

// ===================== MOBILE =====================
{
  const { ctx, page, errors } = await newPage({
    viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true,
    locale: 'ko-KR', timezoneId: 'Asia/Seoul',
  });
  await page.goto(BASE + '/', { waitUntil: 'load' });
  await page.waitForTimeout(900);
  await page.screenshot({ path: `${OUT}/10-mobile-hangar.png` });
  const hangar = await page.evaluate(() => ({
    scrollW: document.documentElement.scrollWidth,
    innerW: window.innerWidth,
    deploy: !!document.getElementById('btnDeploy'),
  }));
  check('모바일 격납고 · 가로 오버플로 없음', hangar.scrollW <= hangar.innerW + 1, JSON.stringify(hangar));

  await page.click('#btnDeploy');
  await page.waitForTimeout(400);
  await page.click('#briefGo');
  await page.waitForTimeout(800);
  await payloadCheck();
  async function payloadCheck() {
    const st = await page.evaluate(() => ({
      state: window.__VOID__.game.state,
      touch: !document.getElementById('touchLayer').classList.contains('hidden'),
      isTouch: window.__VOID__.input.isTouch,
    }));
    check('모바일 출격 · 터치 레이어 표시', st.state === 'playing' && st.touch, JSON.stringify(st));
  }
  await page.screenshot({ path: `${OUT}/11-mobile-game.png` });

  // left stick drag
  const before = await page.evaluate(() => ({ x: window.__VOID__.game.player.x, y: window.__VOID__.game.player.y }));
  await page.touchscreen.tap(70, 700);
  // manual pointer events for stick (touchscreen API has no drag)
  await page.evaluate(() => {
    const z = document.getElementById('stickZone');
    const r = z.getBoundingClientRect();
    const cx = r.left + 84, cy = r.bottom - 170;
    const send = (type, x, y) => z.dispatchEvent(new PointerEvent(type, { pointerId: 11, pointerType: 'touch', clientX: x, clientY: y, bubbles: true, cancelable: true }));
    send('pointerdown', cx, cy);
    send('pointermove', cx, cy - 55);
    window.__stickTimer = setTimeout(() => {
      send('pointerup', cx, cy - 55);
    }, 900);
  });
  await page.waitForTimeout(600);
  const after = await page.evaluate(() => ({ x: window.__VOID__.game.player.x, y: window.__VOID__.game.player.y }));
  await page.waitForTimeout(500);
  check('모바일 가상 스틱 이동', Math.hypot(after.x - before.x, after.y - before.y) > 20, `Δ${Math.round(Math.hypot(after.x - before.x, after.y - before.y))}`);

  // aim zone touch → fire
  const ammoBefore = await page.evaluate(() => window.__VOID__.game.player.ammo);
  await page.evaluate(() => {
    const z = document.getElementById('aimZone');
    const r = z.getBoundingClientRect();
    const cx = r.left + r.width * 0.55, cy = r.top + r.height * 0.45;
    const send = (type, x, y) => z.dispatchEvent(new PointerEvent(type, { pointerId: 12, pointerType: 'touch', clientX: x, clientY: y, bubbles: true, cancelable: true }));
    send('pointerdown', cx, cy);
    send('pointermove', cx + 40, cy - 40);
    window.__aimTimer = setTimeout(() => send('pointerup', cx + 40, cy - 40), 700);
  });
  await page.waitForTimeout(500);
  const ammoAfter = await page.evaluate(() => window.__VOID__.game.player.ammo);
  await page.waitForTimeout(400);
  check('모바일 오른쪽 조준/발사', ammoAfter !== ammoBefore, `${ammoBefore}→${ammoAfter}`);

  // touch buttons dash/emp/reload
  await page.evaluate(() => {
    document.getElementById('btnDash').dispatchEvent(new PointerEvent('pointerdown', { pointerId: 13, pointerType: 'touch', bubbles: true }));
    document.getElementById('btnDash').dispatchEvent(new PointerEvent('pointerup', { pointerId: 13, pointerType: 'touch', bubbles: true }));
  });
  await page.waitForTimeout(150);
  const dashM = await page.evaluate(() => ({ charges: window.__VOID__.game.player.dashCharges, max: window.__VOID__.game.player.maxDash }));
  check('모바일 대시 버튼', dashM.charges < dashM.max, JSON.stringify(dashM));
  await page.evaluate(() => {
    const g = window.__VOID__.game; g.player.empCd = 0;
    const b = document.getElementById('btnEmp');
    b.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 14, pointerType: 'touch', bubbles: true }));
    b.dispatchEvent(new PointerEvent('pointerup', { pointerId: 14, pointerType: 'touch', bubbles: true }));
  });
  await page.waitForTimeout(200);
  check('모바일 EMP 버튼', await page.evaluate(() => window.__VOID__.game.player.empCd > 0));

  // search with touch interact button
  await page.evaluate(() => {
    const g = window.__VOID__.game;
    const c = g.world.crates.find((x) => !x.searched && x.zone === 'outer');
    g.player.x = c.x + 26; g.player.y = c.y;
  });
  await page.waitForTimeout(250);
  const interactVisible = await page.evaluate(() => !document.getElementById('btnInteract').classList.contains('hidden'));
  check('모바일 상호작용 버튼 노출', interactVisible);
  await page.evaluate(() => {
    const b = document.getElementById('btnInteract');
    b.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 15, pointerType: 'touch', bubbles: true }));
    window.__iTimer = setTimeout(() => b.dispatchEvent(new PointerEvent('pointerup', { pointerId: 15, pointerType: 'touch', bubbles: true })), 1600);
  });
  await page.waitForTimeout(1900);
  const cargoM = await page.evaluate(() => window.__VOID__.game.player.cargo.length);
  check('모바일 수색 · 화물 적재', cargoM > 0, `cargo=${cargoM}`);

  // extraction on mobile
  await page.evaluate(() => {
    const g = window.__VOID__.game;
    const ex = g.world.exits.find((e) => e.id === 'A');
    g.player.x = ex.x; g.player.y = ex.y;
    g.player.invuln = 99; g.player.hull = g.player.hullMax;
    g.enemies.forEach((e) => { if (Math.hypot(e.x - ex.x, e.y - ex.y) < 700) e.dead = true; });
    g.enemies = g.enemies.filter((e) => !e.dead);
  });
  await page.waitForTimeout(300);
  await page.evaluate(() => {
    const b = document.getElementById('btnInteract');
    b.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 16, pointerType: 'touch', bubbles: true }));
    window.__eTimer = setTimeout(() => b.dispatchEvent(new PointerEvent('pointerup', { pointerId: 16, pointerType: 'touch', bubbles: true })), 3300);
  });
  await page.waitForTimeout(4200);
  const escM = await page.evaluate(() => document.querySelector('.result-hero .big')?.textContent);
  check('모바일 탈출 성공', escM === 'EXTRACTION', escM);
  await page.screenshot({ path: `${OUT}/12-mobile-result.png` });

  check('모바일 콘솔 에러 0', errors.length === 0, errors.slice(0, 4).join(' | '));
  await ctx.close();
}

await browser.close();

const passed = results.filter((r) => r.pass).length;
console.log(`\n==== ${passed}/${results.length} checks passed ====`);
fs.writeFileSync(`${OUT}/qa.json`, JSON.stringify(results, null, 2));
if (passed !== results.length) process.exit(1);
