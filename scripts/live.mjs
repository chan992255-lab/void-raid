/** Live URL smoke test — real network deployment */
import { chromium } from '/workspace/e2e/node_modules/playwright/index.mjs';
import fs from 'node:fs';

const BASE = process.argv[2];
if (!BASE) { console.error('usage: node live.mjs <url>'); process.exit(1); }
const OUT = '/workspace/downloads/void-raid-qa';
const results = [];
const ok = (n, e = '') => { results.push([n, true, e]); console.log('PASS', n, e); };
const bad = (n, e = '') => { results.push([n, false, e]); console.log('FAIL', n, e); };
const check = (n, c, e = '') => (c ? ok : bad)(n, e);

const browser = await chromium.launch({
  executablePath: '/workspace/.cache/ms-playwright/chromium-1140/chrome-linux/chrome',
  args: ['--autoplay-policy=no-user-gesture-required'],
});

for (const [label, opts] of [
  ['데스크톱', { viewport: { width: 1280, height: 720 } }],
  ['모바일', { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }],
]) {
  const ctx = await browser.newContext({ ...opts, locale: 'ko-KR', timezoneId: 'Asia/Seoul' });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  const resp = await page.goto(BASE + '/', { waitUntil: 'load' });
  check(`${label} 라이브 HTTP 200`, resp.status() === 200, String(resp.status()));
  await page.waitForTimeout(1200);
  check(`${label} 타이틀`, (await page.title()).includes('VOID RAID'), await page.title());
  const hangar = await page.evaluate(() => ({
    weapons: [...document.querySelectorAll('[data-weapon]')].length,
    deploy: !!document.getElementById('btnDeploy'),
    font: getComputedStyle(document.querySelector('.brand h1')).fontFamily,
  }));
  check(`${label} 격납고 렌더`, hangar.weapons === 3 && hangar.deploy, JSON.stringify(hangar));
  await page.screenshot({ path: `${OUT}/60-live-${label === '모바일' ? 'mobile' : 'desktop'}.png` });

  await page.click('#btnDeploy');
  await page.waitForTimeout(500);
  await page.click('#briefGo');
  await page.waitForTimeout(1200);
  const st = await page.evaluate(() => ({
    state: window.__VOID__.game.state, enemies: window.__VOID__.game.enemies.length,
    hull: window.__VOID__.game.player.hull, world: !!window.__VOID__.game.world,
  }));
  check(`${label} 출격 동작`, st.state === 'playing' && st.enemies > 10, JSON.stringify(st));
  await page.screenshot({ path: `${OUT}/61-live-${label === '모바일' ? 'mobile' : 'desktop'}-game.png` });

  // quick action: move + fire
  if (label === '데스크톱') {
    await page.keyboard.down('KeyD');
    await page.waitForTimeout(400);
    await page.keyboard.up('KeyD');
    await page.mouse.move(900, 360);
    await page.mouse.down();
    await page.waitForTimeout(300);
    await page.mouse.up();
    const act = await page.evaluate(() => ({ ammo: window.__VOID__.game.player.ammo, x: window.__VOID__.game.player.x }));
    check('데스크톱 라이브 조작(이동·사격)', act.ammo < 32, JSON.stringify(act));
  } else {
    const ammoBefore = await page.evaluate(() => window.__VOID__.game.player.ammo);
    await page.evaluate(() => {
      const z = document.getElementById('aimZone');
      const r = z.getBoundingClientRect();
      const x = r.left + r.width * 0.6, y = r.top + r.height * 0.4;
      const ev = (t) => z.dispatchEvent(new PointerEvent(t, { pointerId: 31, pointerType: 'touch', clientX: x, clientY: y, bubbles: true, cancelable: true }));
      ev('pointerdown'); setTimeout(() => ev('pointerup'), 700);
    });
    await page.waitForTimeout(900);
    const ammo = await page.evaluate(() => window.__VOID__.game.player.ammo);
    check('모바일 라이브 조작(발사)', ammo < ammoBefore, `${ammoBefore}→${ammo}`);
  }
  check(`${label} 라이브 콘솔 에러 0`, errors.length === 0, errors.slice(0, 4).join(' | '));
  await ctx.close();
}

await browser.close();
const passed = results.filter((r) => r[1]).length;
console.log(`\n==== live ${passed}/${results.length} ====`);
fs.writeFileSync(`${OUT}/live.json`, JSON.stringify(results, null, 2));
process.exit(passed === results.length ? 0 : 1);
