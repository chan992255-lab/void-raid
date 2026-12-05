/**
 * VOID RAID — deep system QA: objectives, exit B gate, elite, boss, cargo, multitouch, perf.
 */
import { chromium } from '/workspace/e2e/node_modules/playwright/index.mjs';
import fs from 'node:fs';
import path from 'node:path';

const DIST = '/workspace/projects/void-raid/dist';
const OUT = '/workspace/downloads/void-raid-qa';
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png战术': 'image/png' };
const results = [];
const ok = (n, e = '') => { results.push([n, true, e]); console.log('PASS', n, e); };
const bad = (n, e = '') => { results.push([n, false, e]); console.log('FAIL', n, e); };
const check = (n, c, e = '') => (c ? ok : bad)(n, e);

const browser = await chromium.launch({
  executablePath: '/workspace/.cache/ms-playwright/chromium-1140/chrome-linux/chrome',
  args: ['--autoplay-policy=no-user-gesture-required'],
});

async function makePage(opts) {
  const ctx = await browser.newContext(opts);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.route('http://void-raid.local/**', async (route) => {
    const url = new URL(route.request().url());
    const p = url.pathname === '/' ? '/index.html' : url.pathname;
    const file = path.join(DIST, decodeURIComponent(p));
    if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) return route.fulfill({ status: 404, body: '' });
    route.fulfill({ status: 200, contentType: MIME[path.extname(file)] || 'application/octet-stream', body: fs.readFileSync(file) });
  });
  await page.goto('http://void-raid.local/', { waitUntil: 'load' });
  await page.waitForTimeout(900);
  return { ctx, page, errors };
}

async function deploy(page, objective) {
  await page.evaluate((objId) => {
    const ui = window.__VOID__.ui, g = window.__VOID__.game;
    ui.hideScreens();
    document.getElementById('hud').classList.remove('hidden');
    ui.current = 'game';
    g.start(objId);
  }, objective);
  await page.waitForTimeout(600);
}

// ---------------- desktop deep tests ----------------
{
  const { ctx, page, errors } = await makePage({ viewport: { width: 1440, height: 810 }, locale: 'ko-KR', timezoneId: 'Asia/Seoul' });
  await page.evaluate(() => localStorage.removeItem('voidraid.save.v1'));
  await page.reload({ waitUntil: 'load' });
  await page.waitForTimeout(800);

  // ---- objective: sabotage ----
  await deploy(page, 'sabotage');
  let o = await page.evaluate(() => ({
    obj: window.__VOID__.game.mission.objective.id,
    gens: window.__VOID__.game.world.generators.length,
    hp: window.__VOID__.game.world.generators.map((g) => g.hp),
  }));
  check('목표: 발전기 파괴 세팅', o.obj === 'sabotage' && o.gens === 2, JSON.stringify(o));

  // destroy both generators with damage
  const genRes = await page.evaluate(() => {
    const g = window.__VOID__.game;
    g.world.generators.forEach((gen) => { gen.hp = 1; g.destroyGenerator(gen); });
    return { done: g.mission.objectiveDone, text: g.objectiveText() };
  });
  check('발전기 파괴 → 목표 완료', genRes.done, JSON.stringify(genRes));

  // ---- objective: scan ----
  await deploy(page, 'scan');
  const scanRes = await page.evaluate(() => {
    const g = window.__VOID__.game;
    const p = g.player;
    const s0 = g.world.scanPoints[0];
    p.x = s0.x + 25; p.y = s0.y;
    return { points: g.world.scanPoints.length };
  });
  await page.waitForTimeout(250);
  // hold E via keyboard
  await page.keyboard.down('KeyE');
  await page.waitForTimeout(2000);
  await page.keyboard.up('KeyE');
  const scanAfter = await page.evaluate(() => ({ scanned: window.__VOID__.game.world.scanPoints.filter((s) => s.scanned).length, done: window.__VOID__.game.mission.objectiveDone }));
  check('정찰 스캔 · 진행', scanAfter.scanned >= 1, JSON.stringify(scanAfter));

  // ---- objective: recover + intel ----
  await deploy(page, 'recover');
  const rec = await page.evaluate(() => {
    const g = window.__VOID__.game;
    const c = g.world.crates.find((x) => x.lootOverride === 'intel');
    return { found: !!c, crateLoot: c?.lootOverride };
  });
  check('목표: 정보 칩 상자 배치', rec.found, JSON.stringify(rec));

  // ---- exit B gate ----
  const gate = await page.evaluate(() => {
    const g = window.__VOID__.game;
    const ex = g.world.exits.find((e) => e.id === 'B');
    g.player.x = ex.x; g.player.y = ex.y;
    return { intel: g.cargoCount('intel') };
  });
  await page.waitForTimeout(300);
  const gatePrompt = await page.evaluate(() => ({ title: document.getElementById('ipTitle').textContent, hidden: document.getElementById('interactPrompt').classList.contains('hidden') }));
  check('탈출 B · 정보 칩 없으면 잠김', /정보 칩/.test(gatePrompt.title), JSON.stringify(gatePrompt));
  // try to extract anyway
  await page.keyboard.down('KeyE');
  await page.waitForTimeout(1200);
  await page.keyboard.up('KeyE');
  const gateState = await page.evaluate(() => window.__VOID__.game.state);
  check('탈출 B · 잠김 상태에서 탈출 불가', gateState === 'playing', gateState);

  // add intel + valuables, extract B
  await page.evaluate(() => {
    const g = window.__VOID__.game;
    g.addLoot('intel', 1, { silent: true });
    g.addLoot('blackbox', 2, { silent: true });
    g.player.hull = g.player.hullMax;
    g.player.invuln = 99;
    g.enemies.forEach((e) => { if (Math.hypot(e.x - g.player.x, e.y - g.player.y) < 600) e.dead = true; });
    g.enemies = g.enemies.filter((e) => !e.dead);
  });
  await page.waitForTimeout(250);
  const dbg = await page.evaluate(() => {
    const g = window.__VOID__.game;
    return { cargo: g.player.cargo, count: g.cargoCount('intel'), inter: g.interactable?.label, locked: g.interactable?.locked, slots: g.player.slots };
  });
  console.log('DBG2', JSON.stringify(dbg));
  await page.keyboard.down('KeyE');
  await page.waitForTimeout(2600);
  await page.keyboard.up('KeyE');
  await page.waitForTimeout(1500);
  const bResult = await page.evaluate(() => ({ r: window.__VOID__.game.result, screen: document.querySelector('.result-hero .big')?.textContent, state: window.__VOID__.game.state, progress: window.__VOID__.game.search?.progress, msg: document.getElementById('ipTitle')?.textContent }));
  console.log('BDEBUG', JSON.stringify(bResult));
  check('탈출 B 성공 · 보너스 정산', bResult.screen === 'EXTRACTION' && bResult.r?.exitId === 'B' && bResult.r?.bonusValue > 0, JSON.stringify({ exit: bResult.r?.exitId, bonus: bResult.r?.bonusValue, objDone: bResult.r?.objectiveDone, credits: bResult.r?.credits }));

  // ---- elite behaviour & drop ----
  await deploy(page, 'recover');
  const eliteRes = await page.evaluate(async () => {
    const g = window.__VOID__.game;
    const e = g.enemies.find((x) => x.type === 'elite');
    if (!e) return { found: false };
    e.x = g.player.x + 200; e.y = g.player.y; e.state = 'chase';
    const before = e.hp;
    e.hp = 1;
    g.damageEnemy(e, 5, null, e.x, e.y);
    await new Promise((r) => setTimeout(r, 300));
    return {
      found: true, before,
      kills: g.player.kills,
      cargo: g.player.cargo.map((c) => c.id),
      pickups: g.pickups.map((p) => p.id),
      dead: e.dead,
    };
  });
  check('정예 격파 · 모듈 캐시 보상', eliteRes.found && eliteRes.dead && eliteRes.cargo.includes('modulecache'), JSON.stringify(eliteRes));

  // ---- boss full kill ----
  await deploy(page, 'scan');
  await page.evaluate(() => {
    const g = window.__VOID__.game;
    g.player.x = g.world.bossRoom.x; g.player.y = g.world.bossRoom.y + 260;
    g.player.invuln = 999;
  });
  await page.waitForTimeout(1400);
  const bossInfo = await page.evaluate(() => ({ exists: !!window.__VOID__.game.boss, awake: window.__VOID__.game.boss?.awake }));
  check('보스 룸 진입 · 보스 활성', bossInfo.exists && bossInfo.awake, JSON.stringify(bossInfo));
  const bossKill = await page.evaluate(async () => {
    const g = window.__VOID__.game;
    g.damageBoss(2000);
    await new Promise((r) => setTimeout(r, 400));
    return { dead: g.boss.dead, defeated: g.mission.bossDefeated, cargo: g.player.cargo.map((c) => c.id), pickups: g.pickups.map((p) => p.id), bullets: g.bullets.length };
  });
  check('보스 격파 · 고가 전리품', bossKill.dead && bossKill.defeated && bossKill.cargo.length >= 2, JSON.stringify(bossKill));

  // ---- weapon behaviour: railgun pierce ----
  await deploy(page, 'scan');
  const rail = await page.evaluate(() => {
    const g = window.__VOID__.game;
    g.save.data.equipped.weapon = 'railgun';
    g.player.weapon = g.save.weaponStats();
    g.player.ammo = 4;
    const p = g.player;
    // place two enemies in a line in open space
    const a = g.spawnEnemy('chaser', p.x + 120, p.y);
    const b = g.spawnEnemy('chaser', p.x + 220, p.y);
    a.state = 'patrol'; b.state = 'patrol'; a.patrol = [{ x: a.x, y: a.y }]; b.patrol = [{ x: b.x, y: b.y }];
    a.hp = 500; b.hp = 500; a.maxHp = 500; b.maxHp = 500;
    p.angle = 0; p.fireCd = 0; p.reloadT = 0;
    g.fire();
    return { a: a.id, b: b.id, hpA: a.hp, hpB: b.hp };
  });
  await page.waitForTimeout(400);
  const railAfter = await page.evaluate((ids) => {
    const g = window.__VOID__.game;
    const a = g.enemies.find((e) => e.id === ids.a);
    const b = g.enemies.find((e) => e.id === ids.b);
    return { hpA: a ? a.hp : 'dead', hpB: b ? b.hp : 'dead' };
  }, rail);
  check('레일건 · 적 2기 관통 피해', (railAfter.hpA === 'dead' || railAfter.hpA < 500) && (railAfter.hpB === 'dead' || railAfter.hpB < 500), JSON.stringify({ before: rail, after: railAfter }));

  // ---- shogun shield reduction front vs back ----
  const shieldTest = await page.evaluate(() => {
    const g = window.__VOID__.game;
    const s = g.spawnEnemy('shield', g.player.x + 150, g.player.y);
    s.angle = Math.PI; // facing player (player is to the left)
    s.hp = s.maxHp = 500;
    const before = s.hp;
    g.damageEnemy(s, 100, { x: g.player.x, y: g.player.y, vx: 1, vy: 0 }, s.x - 10, s.y);
    const frontLoss = before - s.hp;
    s.angle = 0; // facing away
    const b2 = s.hp;
    g.damageEnemy(s, 100, { x: g.player.x, y: g.player.y, vx: 1, vy: 0 }, s.x + 10, s.y);
    const backLoss = b2 - s.hp;
    return { frontLoss: Math.round(frontLoss), backLoss: Math.round(backLoss) };
  });
  check('방패 함선 · 정면 감쇠/후면 약점', shieldTest.frontLoss < shieldTest.backLoss, JSON.stringify(shieldTest));

  // ---- settings persistence ----
  await page.evaluate(() => {
    const ui = window.__VOID__.ui;
    ui.showHangar();
  });
  await page.waitForTimeout(300);
  await page.click('#btnSettings');
  await page.waitForTimeout(200);
  await page.click('#autoAimSwitch');
  await page.click('#shakeSwitch');
  await page.evaluate(() => {
    const r = document.getElementById('sfxRange');
    r.value = 33; r.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await page.click('#settingsClose');
  await page.waitForTimeout(200);
  await page.reload({ waitUntil: 'load' });
  await page.waitForTimeout(800);
  const settings = await page.evaluate(() => window.__VOID__.save.data.settings);
  check('설정 저장 유지 (음량/자동조준/흔들림)', Math.abs(settings.sfx - 0.33) < 0.02 && settings.autoAim === false && settings.shake === false, JSON.stringify(settings));

  // ---- module cache opening ----
  await page.evaluate(() => {
    const s = window.__VOID__.save;
    s.data.warehouse = [{ id: 'modulecache', qty: 1 }];
    s.write();
    window.__VOID__.ui.refreshHangar();
  });
  await page.waitForTimeout(350);
  const beforeModules = await page.evaluate(() => window.__VOID__.save.data.modules.length);
  await page.click('[data-open-cache]');
  await page.waitForTimeout(350);
  const afterModules = await page.evaluate(() => ({ n: window.__VOID__.save.data.modules.length, wh: window.__VOID__.save.data.warehouse.length }));
  check('모듈 캐시 개봉 · 모듈 해금', afterModules.n > beforeModules, JSON.stringify({ beforeModules, afterModules }));

  // ---- perf: 60s bot run ----
  await deploy(page, 'recover');
  const fps = await page.evaluate(async () => {
    const g = window.__VOID__.game;
    g.player.hullMax = 9999; g.player.hull = 9999;
    let frames = 0;
    const t0 = performance.now();
    const tick = () => { frames++; if (performance.now() - t0 < 4000) requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
    await new Promise((r) => setTimeout(r, 4100));
    return Math.round(frames / ((performance.now() - t0) / 1000));
  });
  check('FPS (데스크톱, 4초 샘플)', fps >= 45, `${fps} fps`);

  const bot = await page.evaluate(async () => {
    const g = window.__VOID__.game;
    const start = performance.now();
    let hits = 0;
    const orig = g.damagePlayer.bind(g);
    g.damagePlayer = (n, s) => { hits++; return orig(n, s); };
    while (performance.now() - start < 20000 && g.state === 'playing') {
      const p = g.player;
      let target = null, bd = 1e9;
      for (const e of g.enemies) {
        const d = (e.x - p.x) ** 2 + (e.y - p.y) ** 2;
        if (d < bd) { bd = d; target = e; }
      }
      if (target) {
        p.angle = Math.atan2(target.y - p.y, target.x - p.x);
        if (bd > 180 * 180) { const dx = Math.cos(p.angle), dy = Math.sin(p.angle); p.vx = dx * 250; p.vy = dy * 250; }
        else { p.vx *= 0.2; p.vy *= 0.2; }
        g.fire();
        if (g.player.ammo === 0) g.startReload();
      }
      await new Promise((r) => setTimeout(r, 50));
    }
    return {
      state: g.state, time: Math.round(g.time), kills: g.player.kills,
      enemies: g.enemies.length, hull: Math.round(g.player.hull),
      particles: g.particles.length, bullets: g.bullets.length, hits,
      cargo: g.player.cargo.length,
    };
  });
  check('20초 교전 봇 · 런타임 안정', bot.time >= 15, JSON.stringify(bot));
  check('교전 중 피격/격파 발생', bot.kills > 0, JSON.stringify({ kills: bot.kills, hits: bot.hits }));

  check('데스크톱 콘솔 에러 0', errors.length === 0, errors.slice(0, 5).join(' | '));
  await ctx.close();
}

// ---------------- mobile multitouch ----------------
{
  const { ctx, page, errors } = await makePage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'ko-KR' });
  await deploy(page, 'scan');
  const before = await page.evaluate(() => ({ x: window.__VOID__.game.player.x, y: window.__VOID__.game.player.y, ammo: window.__VOID__.game.player.ammo }));
  await page.evaluate(() => {
    const stick = document.getElementById('stickZone');
    const aim = document.getElementById('aimZone');
    const sr = stick.getBoundingClientRect(), ar = aim.getBoundingClientRect();
    const scx = sr.left + 90, scy = sr.bottom - 170;
    const acx = ar.left + ar.width * 0.5, acy = ar.top + ar.height * 0.42;
    const ev = (el, type, id, x, y) => el.dispatchEvent(new PointerEvent(type, { pointerId: id, pointerType: 'touch', clientX: x, clientY: y, bubbles: true, cancelable: true }));
    ev(stick, 'pointerdown', 21, scx, scy);
    ev(stick, 'pointermove', 21, scx + 30, scy - 60);
    ev(aim, 'pointerdown', 22, acx, acy);
    ev(aim, 'pointermove', 22, acx + 50, acy - 30);
    setTimeout(() => { ev(stick, 'pointerup', 21, scx, scy); ev(aim, 'pointerup', 22, acx, acy); }, 1300);
  });
  await page.waitForTimeout(700);
  const during = await page.evaluate(() => ({
    x: window.__VOID__.game.player.x, y: window.__VOID__.game.player.y,
    ammo: window.__VOID__.game.player.ammo,
    stickActive: window.__VOID__.input.stick.active,
    aimActive: window.__VOID__.input.aimTouch.active,
    firing: window.__VOID__.input.firing,
  }));
  await page.waitForTimeout(1000);
  const afterUp = await page.evaluate(() => ({
    stickActive: window.__VOID__.input.stick.active,
    aimActive: window.__VOID__.input.aimTouch.active,
    firing: window.__VOID__.input.firing,
    moved: Math.hypot(window.__VOID__.game.player.x - 0, 0),
  }));
  check('멀티터치 · 스틱+조준 동시 입력', during.stickActive && during.aimActive && during.firing && during.ammo < before.ammo, JSON.stringify({ during, before }));
  check('멀티터치 · 손가락 이탈 후 입력 고정 없음', !afterUp.stickActive && !afterUp.aimActive && !afterUp.firing, JSON.stringify(afterUp));

  // auto aim toggle effect
  const autoAim = await page.evaluate(() => {
    const g = window.__VOID__.game;
    g.save.data.settings.autoAim = true;
    const e = g.spawnEnemy('chaser', g.player.x + 200, g.player.y);
    e.state = 'chase';
    g.player.angle = Math.PI; // looking away
    const target = g.autoAimTarget();
    return { hasTarget: !!target, angleTo: target ? Math.atan2(target.y - g.player.y, target.x - g.player.x) : null };
  });
  check('모바일 자동 조준 보조 · 대상 탐색', autoAim.hasTarget, JSON.stringify(autoAim));

  check('모바일 콘솔 에러 0', errors.length === 0, errors.slice(0, 5).join(' | '));
  await ctx.close();
}

await browser.close();
const passed = results.filter((r) => r[1]).length;
console.log(`\n==== ${passed}/${results.length} deep checks passed ====`);
fs.writeFileSync(`${OUT}/deep.json`, JSON.stringify(results, null, 2));
if (passed !== results.length) process.exit(1);
