import {
  WEAPONS, MODULES, LOOT, LOOT_BY_ZONE, ZONES, ENEMIES, SHIP, OBJECTIVES, EXITS, MATERIALS,
} from './config.js';
import { buildWorld, ZONE_IDS } from './map.js';
import {
  clamp, dist, dist2, angleDiff, rand, randi, pick, moveCircle, lineOfSight, isSolidAt,
  findPath, segCircle, formatTime, TAU,
} from './geom.js';

const PLAYER_R = SHIP.radius;

let seq = 1;
const nextId = () => `e${seq++}`;

export class Game {
  constructor({ save, audio, input, hooks }) {
    this.save = save;
    this.audio = audio;
    this.input = input;
    this.hooks = hooks || {};
    this.world = null;
    this.player = null;
    this.enemies = [];
    this.bullets = [];
    this.particles = [];
    this.telegraphs = [];
    this.texts = [];
    this.pickups = [];
    this.state = 'idle'; // idle | playing | paused | ending
    this.time = 0;
    this.mission = null;
    this.result = null;
    this.camera = { x: 0, y: 0, zoom: 1, shake: 0 };
    this.noise = { x: 0, y: 0, r: 0, t: 0 };
    this.search = null;
    this.pendingChoice = null;
    this.endingT = 0;
    this.boss = null;
    this.hitStop = 0;
    this.exploredT = 0;
    this.tutorial = { step: 0, done: false };
    this.flags = { introShown: false };
  }

  // ================= mission lifecycle =================
  start(objectiveId = null) {
    seq = 1;
    const world = buildWorld();
    this.world = world;
    this.enemies = [];
    this.bullets = [];
    this.particles = [];
    this.telegraphs = [];
    this.texts = [];
    this.pickups = [];
    this.boss = null;
    this.time = 0;
    this.state = 'playing';
    this.result = null;
    this.search = null;
    this.pendingChoice = null;
    this.endingT = 0;
    this.noise = { x: 0, y: 0, r: 0, t: -9 };
    this.tutorial = { step: 0, done: this.save.data.tutorialDone || this.save.data.firstRunDone };

    const weapon = this.save.weaponStats();
    const hullMax = this.save.hullMax();
    this.player = {
      x: world.startX, y: world.startY, vx: 0, vy: 0, r: PLAYER_R,
      angle: -Math.PI / 2, hull: hullMax, hullMax,
      weapon, weaponId: this.save.data.equipped.weapon,
      ammo: weapon.mag, reloadT: 0, fireCd: 0,
      dashCharges: this.save.dashCharges(), maxDash: this.save.dashCharges(), dashRecharge: 0,
      dashT: 0, dashDx: 0, dashDy: 0, invuln: 0,
      empCd: 0, empMax: SHIP.empCooldown,
      slots: this.save.cargoSlots(),
      cargo: [],
      medkits: 0,
      kills: 0,
      hitFlash: 0, alive: true, movingDir: { x: 0, y: -1 },
      damageDealt: 0,
    };

    // objective
    const objIds = Object.keys(OBJECTIVES);
    const objective = OBJECTIVES[objectiveId] || OBJECTIVES[pick(objIds)];
    this.mission = { objective, objectiveDone: false, objectiveAnnounced: false, startTime: 0, intelCrateId: null, cargoFullWarned: false };

    if (objective.id === 'recover') {
      const spot = pick(world.intelSpots);
      let best = null, bd = 1e9;
      for (const c of world.crates) {
        if (c.zone !== 'security') continue;
        const d = dist2(c.x, c.y, spot.x, spot.y);
        if (d < bd) { bd = d; best = c; }
      }
      if (best) { best.lootOverride = 'intel'; best.special = true; this.mission.intelCrateId = best.id; }
    }

    // spawn enemies
    for (const sp of world.spawns) this.spawnEnemy(sp.type, sp.x, sp.y, sp.patrol);

    // boss room guardian dormant
    this.mission.bossDefeated = false;
    this.mission.exitBUsed = false;

    this.camera.x = this.player.x;
    this.camera.y = this.player.y;
    this.camera.zoom = 1;
    this.camera.shake = 0;
    this.pendingChoice = null;
    this.interactable = null;
    this.cargoFullWarned = false;
    this.audio.startBgm(0);
    this.audio.play('uiBig');
  }

  spawnEnemy(type, x, y, patrol = null) {
    const def = ENEMIES[type];
    if (!def) return null;
    const e = {
      id: nextId(), type, def, x, y, vx: 0, vy: 0, r: def.radius,
      hp: def.hp, maxHp: def.hp, angle: rand(0, TAU),
      state: 'patrol', alertT: 0, lastSeen: null, path: null, pathIdx: 0, pathT: 0,
      patrol: patrol && patrol.length ? patrol : [{ x, y }], patrolIdx: 0, waitT: 0,
      fireCd: rand(0.4, 1.4), telegraph: 0, telegraphMax: 0, aimAngle: 0,
      stun: 0, slow: 0, slowT: 0, flash: 0, dead: false, revealed: 0,
      buffHeal: 0, tethers: [], stuckT: 0, homeX: x, homeY: y,
      attackState: 0, lungeT: 0, chargeT: 0, patternT: rand(2, 5), burst: 0, burstT: 0,
      shieldGlow: 0, hitOnce: false,
    };
    this.enemies.push(e);
    return e;
  }

  endMission(escaped, reason) {
    if (this.state === 'ending') return;
    this.state = 'ending';
    this.endingT = escaped ? 1.1 : 1.6;
    this.resultEscaped = escaped;
    this.resultReason = reason;
    if (escaped) this.audio.play('escape');
    else this.audio.play('death');
  }

  finalize() {
    const p = this.player;
    const escaped = this.resultEscaped;
    const cargo = p.cargo.map((c) => ({ ...c }));
    const value = cargo.reduce((s, c) => s + (LOOT[c.id]?.value || 0) * c.qty, 0);
    const obj = this.mission.objective;
    const objDone = this.mission.objectiveDone;
    const matGain = { alloy: 0, circuit: 0, cell: 0 };
    for (const c of cargo) {
      const def = LOOT[c.id];
      if (def && def.kind === 'material') matGain[def.mat] += def.amount[0] * c.qty;
    }

    let credits = 0;
    let bonusValue = 0;
    if (escaped) {
      if (objDone) credits += obj.reward;
      const exitBonus = this.mission.exitId === 'B' ? 0.25 : 0;
      bonusValue = Math.round(value * exitBonus);
      credits += bonusValue + 150 + p.kills * 6;
      const wh = cargo.map((c) => ({ id: c.id, qty: c.qty })).filter((c) => LOOT[c.id] && LOOT[c.id].kind !== 'objective');
      this.save.addWarehouse(wh);
      this.save.addMaterials(matGain);
      this.save.addCredits(credits);
      this.save.recordRun({ escaped: true, kills: p.kills, haulValue: value, seconds: this.time });
      this.save.write();
    } else {
      this.save.recordRun({ escaped: false, kills: p.kills, haulValue: 0, seconds: this.time });
    }

    this.result = {
      escaped, reason: this.resultReason, time: this.time, kills: p.kills,
      cargo, value, credits, bonusValue, materials: matGain, objective: obj,
      objectiveDone: objDone, exitId: this.mission.exitId || 'A',
      hull: Math.max(0, Math.round(p.hull)), hullMax: p.hullMax,
      slots: p.slots, bossDefeated: !!this.mission.bossDefeated,
    };
    this.state = 'idle';
    this.audio.stopBgm();
    if (this.hooks.onEnd) this.hooks.onEnd(this.result);
  }

  pause() {
    if (this.state !== 'playing') return;
    this.state = 'paused';
    this.input.clearAll();
    if (this.hooks.onPause) this.hooks.onPause(true);
    this.audio.stopBgm();
  }

  resume() {
    if (this.state !== 'paused') return;
    this.state = 'playing';
    if (this.hooks.onPause) this.hooks.onPause(false);
    this.audio.startBgm(this.boss ? 1 : 0);
  }

  abandon() {
    if (this.state === 'idle') return;
    this.resultEscaped = false;
    this.resultReason = '작전 포기';
    this.state = 'ending';
    this.endingT = 0.35;
  }

  // ================= helpers =================
  toast(text, kind = '') { if (this.hooks.toast) this.hooks.toast(text, kind); }
  log(text, kind = '') { if (this.hooks.log) this.hooks.log(text, kind); }

  cargoUsed() { return this.player.cargo.reduce((s, c) => s + (LOOT[c.id]?.slots || 1) * c.qty, 0); }
  cargoFree() { return this.player.slots - this.cargoUsed(); }
  cargoCount(id) { return this.player.cargo.reduce((s, c) => s + (c.id === id ? c.qty : 0), 0); }

  addLoot(id, qty = 1, opts = {}) {
    const def = LOOT[id];
    if (!def) return false;
    const p = this.player;
    if (this.cargoFree() < def.slots * qty) {
      if (!opts.silent && this.hooks.onCargoFull) {
        this.hooks.onCargoFull(id, qty, this);
        this.pauseForChoice();
      }
      return false;
    }
    const found = p.cargo.find((c) => c.id === id);
    if (found) found.qty += qty;
    else p.cargo.push({ id, qty });
    if (id === 'medkit') p.medkits = this.cargoCount('medkit');
    if (!opts.silent) {
      this.audio.play('pickup');
      this.toast(`+ ${def.name}${qty > 1 ? ` x${qty}` : ''}`, def.rarity >= 2 ? 'hi' : '');
    }
    return true;
  }

  dropLoot(id, qty = 1) {
    const p = this.player;
    const f = p.cargo.find((c) => c.id === id);
    if (!f) return false;
    f.qty -= qty;
    if (f.qty <= 0) p.cargo = p.cargo.filter((c) => c !== f);
    if (id === 'medkit') p.medkits = this.cargoCount(id);
    return true;
  }

  pauseForChoice() {
    this.state = 'paused';
    this.pendingChoice = true;
    this.input.clearAll();
  }

  resolveChoice() {
    this.pendingChoice = null;
    if (this.state === 'paused') this.state = 'playing';
  }

  // ================= update =================
  update(dt) {
    if (this.state === 'paused') return;
    if (this.state === 'ending') {
      this.endingT -= dt;
      this.updateParticles(dt);
      this.updateCamera(dt);
      if (this.endingT <= 0) this.finalize();
      return;
    }
    if (this.state !== 'playing') return;

    this.time += dt;
    const p = this.player;
    this.hitStop = Math.max(0, this.hitStop - dt);
    const sdt = this.hitStop > 0 ? dt * 0.35 : dt;

    this.updatePlayer(sdt);
    this.updateEnemies(sdt);
    this.updateBullets(sdt);
    this.updateInteract(sdt);
    this.updateParticles(dt);
    this.updatePickups(sdt);
    this.updateBoss(sdt);
    this.updateCamera(dt);
    this.updateExplored();

    if (this.input.consume('pause')) this.pause();

    // tutorial progression
    if (!this.tutorial.done) this.updateTutorial();
  }

  updateTutorial() {
    const t = this.tutorial;
    if (t.step === 0 && this.player.kills > 0) { t.step = 1; this.showTut('상자를 찾아 다가가 E 를 누르면 수색합니다. 이동하거나 피격되면 취소됩니다.'); }
    else if (t.step === 1 && this.player.cargo.length > 0) { t.step = 2; this.showTut('화물을 확보했습니다! 언제든 탈출할 수 있지만, 더 깊이 들어가면 더 값진 물자가 있습니다.'); }
    else if (t.step === 2 && this.mission.exitId) { t.step = 3; this.showTut('탈출 지점에서 E 를 길게 눌러 탈출하세요. 미니맵의 A/B 지점을 확인하세요.'); }
  }

  showTut(text) {
    if (this.hooks.tutorial) this.hooks.tutorial(text);
  }

  // ---------------- player ----------------
  updatePlayer(dt) {
    const p = this.player;
    const input = this.input;
    if (!p.alive) return;

    p.invuln = Math.max(0, p.invuln - dt);
    p.fireCd -= dt;
    p.hitFlash = Math.max(0, p.hitFlash - dt);
    p.empCd = Math.max(0, p.empCd - dt);

    // reload
    if (p.reloadT > 0) {
      p.reloadT -= dt;
      if (p.reloadT <= 0) {
        p.ammo = p.weapon.mag;
        p.reloadT = 0;
        this.audio.play('reload_done');
      }
    }
    if (input.consume('reload') && p.reloadT <= 0 && p.ammo < p.weapon.mag) this.startReload();

    // aim
    const mouseAng = input.isTouch ? null : input.mouseAimAngle(p.x, p.y);
    if (mouseAng != null) p.angle = mouseAng;
    if (input.isTouch && input.aimTouch.active && input.aimTouch.dist > 10) p.angle = input.aimTouch.angle;

    const assist = this.autoAimTarget();
    if (assist) {
      const a = Math.atan2(assist.y - p.y, assist.x - p.x);
      const diff = Math.abs(angleDiff(p.angle, a));
      const allow = input.aimInputActive() ? 0.32 : 1.2;
      if (diff < allow) p.angle = a;
    }

    // dash
    if (p.dashCharges < p.maxDash) {
      p.dashRecharge -= dt;
      if (p.dashRecharge <= 0) {
        p.dashCharges++;
        p.dashRecharge = p.dashCharges < p.maxDash ? SHIP.dashRecharge : 0;
        this.audio.play('ui', { vol: 0.5 });
      }
    }
    if (input.consume('dash') && p.dashCharges > 0 && p.dashT <= 0) {
      const mv = input.getMove();
      let dx = mv.x, dy = mv.y;
      if (Math.hypot(dx, dy) < 0.1) { dx = Math.cos(p.angle); dy = Math.sin(p.angle); }
      const len = Math.hypot(dx, dy) || 1;
      p.dashDx = dx / len; p.dashDy = dy / len;
      p.dashT = SHIP.dashTime + 0.02;
      p.invuln = Math.max(p.invuln, SHIP.dashInvuln);
      p.dashCharges--;
      if (p.dashRecharge <= 0) p.dashRecharge = SHIP.dashRecharge;
      p.vx = p.dashDx * SHIP.dashSpeed;
      p.vy = p.dashDy * SHIP.dashSpeed;
      this.audio.play('dash');
      this.spawnDashParticles(p.x, p.y, p.dashDx, p.dashDy);
      this.camera.shake = Math.max(this.camera.shake, 3);
    }

    if (input.consume('emp')) this.useEmp();
    if (input.consume('med')) this.useMedkit();

    // movement
    const mv = input.getMove();
    if (p.dashT > 0) {
      p.dashT -= dt;
      const before = { x: p.x, y: p.y };
      const res = moveCircle(this.world, p.x, p.y, p.r, p.dashDx * SHIP.dashSpeed * dt, p.dashDy * SHIP.dashSpeed * dt);
      p.x = res.x; p.y = res.y;
      if (dist(before.x, before.y, p.x, p.y) < SHIP.dashSpeed * dt * 0.35) {
        p.dashT = 0;
        p.vx = 0; p.vy = 0;
        this.camera.shake = Math.max(this.camera.shake, 5);
      }
      if (p.dashT <= 0) {
        p.vx = p.dashDx * 120; p.vy = p.dashDy * 120;
      }
    } else {
      const targetVx = mv.x * SHIP.maxSpeed;
      const targetVy = mv.y * SHIP.maxSpeed;
      const a = SHIP.accel * dt;
      p.vx += clamp(targetVx - p.vx, -a, a);
      p.vy += clamp(targetVy - p.vy, -a, a);
      if (mv.len < 0.05) {
        const drag = Math.max(0, 1 - SHIP.drag * dt);
        p.vx *= drag; p.vy *= drag;
      }
      if (Math.hypot(p.vx, p.vy) > 0.5) {
        const res = moveCircle(this.world, p.x, p.y, p.r, p.vx * dt, p.vy * dt);
        // kill velocity that presses into walls so the ship does not stick
        if (Math.abs((res.x - p.x) - p.vx * dt) > 0.01) p.vx *= 0.1;
        if (Math.abs((res.y - p.y) - p.vy * dt) > 0.01) p.vy *= 0.1;
        p.x = res.x; p.y = res.y;
        if (Math.hypot(mv.x, mv.y) > 0.2) {
          const l = Math.hypot(mv.x, mv.y);
          p.movingDir = { x: mv.x / l, y: mv.y / l };
        }
      }
    }

    // engine particles
    if (Math.random() < (mv.len > 0.1 || p.dashT > 0 ? 0.9 : 0.18)) {
      const back = p.angle + Math.PI;
      this.particles.push({
        x: p.x + Math.cos(back) * 14, y: p.y + Math.sin(back) * 14,
        vx: Math.cos(back) * rand(30, 90) + p.vx * 0.1, vy: Math.sin(back) * rand(30, 90) + p.vy * 0.1,
        life: 0.28, max: 0.28, size: rand(2, 4.5), color: p.dashT > 0 ? '#bff8ff' : '#4fd8ff', glow: 1,
      });
    }

    // fire
    const wantFire = (this.input.mouse.down && !this.input.isTouch) || (this.input.isTouch && this.input.firing);
    if (wantFire && p.fireCd <= 0 && p.reloadT <= 0 && !this.pendingChoice) this.fire();

    // interaction progression cancel by moving
    if (this.search && (mv.len > 0.25 || this.search.type === 'crate' && this.search.interrupted)) {
      if (mv.len > 0.25) this.cancelSearch('이동으로 수색 취소');
    }

    // pick up nearby loot pickups automatically
    if (p.hull < p.hullMax && p.medkits > 0 && p.hull < p.hullMax * 0.28) {
      // auto-use at critical
      this.useMedkit(true);
    }
  }

  autoAimTarget() {
    const st = this.save.data.settings;
    const input = this.input;
    if (!st.autoAim) return null;
    if (!input.isTouch) return null;
    if (input.aimInputActive() && st.autoAimStrict !== true) return null;
    const p = this.player;
    let best = null, bd = 1e9;
    for (const e of this.enemies) {
      if (e.dead) continue;
      const d = dist2(p.x, p.y, e.x, e.y);
      if (d > (p.weapon.range * 1.05) ** 2) continue;
      if (d > bd) continue;
      if (!lineOfSight(this.world, p.x, p.y, e.x, e.y)) continue;
      bd = d; best = e;
    }
    if (this.boss && !this.boss.dead) {
      const d = dist2(p.x, p.y, this.boss.x, this.boss.y);
      if (d < (p.weapon.range * 1.05) ** 2 && d < bd && lineOfSight(this.world, p.x, p.y, this.boss.x, this.boss.y)) best = this.boss;
    }
    return best;
  }

  startReload() {
    const p = this.player;
    if (p.reloadT > 0) return;
    p.reloadT = p.weapon.reload;
    this.audio.play('reload');
  }

  fire() {
    const p = this.player;
    if (p.ammo <= 0) {
      this.startReload();
      return;
    }
    const w = p.weapon;
    p.ammo--;
    p.fireCd = w.interval;
    const muzzle = 18;
    for (let i = 0; i < w.pellets; i++) {
      const spread = (Math.random() - 0.5) * w.spread * 2;
      const ang = p.angle + spread + (w.pellets > 1 ? (i - (w.pellets - 1) / 2) * w.spread * 0.55 : 0);
      const speed = w.speed * rand(0.97, 1.03);
      this.bullets.push({
        x: p.x + Math.cos(p.angle) * muzzle, y: p.y + Math.sin(p.angle) * muzzle,
        vx: Math.cos(ang) * speed, vy: Math.sin(ang) * speed,
        damage: w.damage, range: w.range, traveled: 0, owner: 'player',
        pierce: w.pierce, hit: new Set(), color: w.color, w: w.id === 'railgun' ? 4 : 2.2,
        life: w.range / speed,
      });
    }
    this.audio.play(w.sfx, { vol: w.id === 'railgun' ? 1.1 : 0.8 });
    p.vx -= Math.cos(p.angle) * w.knock;
    p.vy -= Math.sin(p.angle) * w.knock;
    this.camera.shake = Math.max(this.camera.shake, w.id === 'railgun' ? 6 : w.id === 'shotgun' ? 4 : 1.6);
    this.noise = { x: p.x, y: p.y, r: w.id === 'railgun' ? 720 : 480, t: this.time };
    this.spawnMuzzle(p.x + Math.cos(p.angle) * 20, p.y + Math.sin(p.angle) * 20, p.angle, w.color);
    // shells
    if (w.id !== 'railgun') {
      this.particles.push({
        x: p.x - Math.cos(p.angle) * 10, y: p.y - Math.sin(p.angle) * 10,
        vx: -Math.cos(p.angle) * rand(60, 120) + rand(-40, 40),
        vy: -Math.sin(p.angle) * rand(60, 120) + rand(-40, 40),
        life: 0.35, max: 0.35, size: 2, color: '#ffd98a',
      });
    }
    if (p.ammo === 0) this.startReload();
  }

  useEmp() {
    const p = this.player;
    if (p.empCd > 0) { this.audio.play('deny', { vol: 0.5 }); return; }
    p.empCd = p.empMax;
    this.audio.play('emp');
    this.camera.shake = 9;
    this.telegraphs.push({ type: 'emp', x: p.x, y: p.y, r: SHIP.empRadius, t: 0, life: 0.55 });
    let affected = 0;
    for (const e of this.enemies) {
      if (e.dead) continue;
      if (dist(p.x, p.y, e.x, e.y) <= SHIP.empRadius + e.r) {
        e.stun = Math.max(e.stun, SHIP.empStun);
        e.revealed = 3;
        e.telegraph = 0;
        affected++;
      }
    }
    if (this.boss && !this.boss.dead) {
      const d = dist(p.x, p.y, this.boss.x, this.boss.y);
      if (d <= SHIP.empRadius + this.boss.r) {
        this.boss.slowT = 1.8;
        this.boss.telegraph = 0;
        this.boss.beamT = 0;
      }
    }
    // clear enemy bullets within radius
    let cleared = 0;
    this.bullets = this.bullets.filter((b) => {
      if (b.owner !== 'enemy') return true;
      if (dist(b.x, b.y, p.x, p.y) <= SHIP.empRadius) { cleared++; this.spawnSpark(b.x, b.y, '#9ff6ff', 3); return false; }
      return true;
    });
    for (let i = 0; i < 40; i++) {
      const a = rand(0, TAU), sp = rand(120, 420);
      this.particles.push({
        x: p.x, y: p.y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
        life: rand(0.3, 0.7), max: 0.7, size: rand(2, 4), color: '#9ff6ff', glow: 1,
      });
    }
    this.toast(`EMP — ${affected}기 교란${cleared ? ` · 탄 ${cleared}발 소거` : ''}`);
    this.log(`EMP 발동 · 적 ${affected}기 교란`, 'hi');
  }

  useMedkit(auto = false) {
    const p = this.player;
    if (p.medkits <= 0) {
      if (!auto) { this.toast('나노 의료 키트 없음', 'bad'); this.audio.play('deny', { vol: 0.6 }); }
      return;
    }
    if (p.hull >= p.hullMax) {
      if (!auto) this.toast('내구도가 이미 최대입니다');
      return;
    }
    p.hull = Math.min(p.hullMax, p.hull + LOOT.medkit.heal);
    this.dropLoot('medkit', 1);
    this.audio.play('heal');
    this.toast(`나노 의료 키트 사용 · +${LOOT.medkit.heal}`, 'hi');
    for (let i = 0; i < 14; i++) {
      const a = rand(0, TAU);
      this.particles.push({ x: p.x, y: p.y, vx: Math.cos(a) * rand(20, 90), vy: Math.sin(a) * rand(20, 90), life: 0.6, max: 0.6, size: 2.5, color: '#57f2a8', glow: 1 });
    }
  }

  damagePlayer(n, src) {
    const p = this.player;
    if (!p.alive || this.state !== 'playing') return;
    if (p.invuln > 0) return;
    if (this.pendingChoice) return;
    p.hull -= n;
    p.hitFlash = 0.35;
    p.invuln = 0.55;
    this.camera.shake = Math.max(this.camera.shake, 6);
    this.audio.play('hurt');
    this.hitStop = 0.035;
    if (this.search) this.cancelSearch('피격으로 수색 취소');
    this.spawnSpark(p.x, p.y, '#ff8b95', 6);
    if (p.hull <= 0) {
      p.hull = 0; p.alive = false;
      this.explode(p.x, p.y, 34, '#8ff3ff');
      this.endMission(false, '함선 파괴');
    }
  }

  spawnDashParticles(x, y, dx, dy) {
    for (let i = 0; i < 16; i++) {
      this.particles.push({
        x: x - dx * rand(0, 20), y: y - dy * rand(0, 20),
        vx: -dx * rand(40, 220) + rand(-50, 50), vy: -dy * rand(40, 220) + rand(-50, 50),
        life: rand(0.2, 0.5), max: 0.5, size: rand(2, 5), color: '#9ff6ff', glow: 1,
      });
    }
  }

  spawnMuzzle(x, y, ang, color) {
    for (let i = 0; i < 6; i++) {
      this.particles.push({
        x, y, vx: Math.cos(ang + rand(-0.4, 0.4)) * rand(120, 380), vy: Math.sin(ang + rand(-0.4, 0.4)) * rand(120, 380),
        life: rand(0.08, 0.2), max: 0.2, size: rand(1.5, 3.5), color, glow: 1,
      });
    }
  }

  spawnSpark(x, y, color, n = 4) {
    for (let i = 0; i < n; i++) {
      const a = rand(0, TAU);
      this.particles.push({ x, y, vx: Math.cos(a) * rand(40, 200), vy: Math.sin(a) * rand(40, 200), life: rand(0.15, 0.4), max: 0.4, size: rand(1.5, 3), color, glow: 1 });
    }
  }

  explode(x, y, size, color) {
    this.audio.play('kill');
    this.camera.shake = Math.max(this.camera.shake, Math.min(12, size * 0.25));
    for (let i = 0; i < Math.min(60, size); i++) {
      const a = rand(0, TAU), sp = rand(30, 60 + size * 9);
      this.particles.push({
        x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
        life: rand(0.3, 0.9), max: 0.9, size: rand(2, 6), color: Math.random() < 0.4 ? '#ffe08a' : color, glow: 1,
      });
    }
    this.telegraphs.push({ type: 'explode', x, y, r: size * 3.4, t: 0, life: 0.4 });
  }

  // ---------------- interact / search ----------------
  findInteractable() {
    const p = this.player;
    const range = SHIP.interactRange;
    if (this.search) return { ...this.search, active: true };
    // exits take priority when standing on the pad
    for (const ex of this.world.exits) {
      const d = dist(p.x, p.y, ex.x, ex.y);
      if (d < range + 22) {
        const locked = ex.id === 'B' && this.cargoCount('intel') <= 0;
        return {
          type: 'exit', target: ex, hold: this.exitHold(ex),
          label: locked ? '보안 탈출 B · 작전 정보 칩 필요' : EXITS[ex.id].name, locked,
        };
      }
    }
    let best = null, bd = range * range;
    for (const c of this.world.crates) {
      if (c.searched) continue;
      const d = dist2(p.x, p.y, c.x, c.y);
      if (d < bd) { bd = d; best = { type: 'crate', target: c, label: c.kind === 'debris' ? '잔해 수색' : '화물 상자 수색', hold: c.kind === 'debris' ? 0.9 : 1.25 }; }
    }
    for (const st of this.world.stations) {
      if (st.used) continue;
      const d = dist2(p.x, p.y, st.x, st.y);
      if (d < bd) { bd = d; best = { type: 'station', target: st, label: `${st.name} · 내구도 회복`, hold: 1.4 }; }
    }
    for (const g of this.world.generators) {
      if (g.destroyed) continue;
      const d = dist2(p.x, p.y, g.x, g.y);
      if (d < 110 * 110) { best = { type: 'generator', target: g, label: '발전기 파괴 (사격)', hold: 0 }; }
    }
    if (this.mission.objective.id === 'scan') {
      for (const s of this.world.scanPoints) {
        if (s.scanned) continue;
        const d = dist2(p.x, p.y, s.x, s.y);
        if (d < bd) { bd = d; best = { type: 'scan', target: s, label: `${s.name} 스캔`, hold: 1.6 }; }
      }
    }
    return best;
  }

  exitHold(ex) {
    let hold = EXITS[ex.id].hold;
    return hold;
  }

  updateInteract(dt) {
    const p = this.player;
    const inter = this.findInteractable();
    this.interactable = inter;
    const input = this.input;
    const holding = input.keyDown('interact') || input.interactHeld;
    const mv = input.getMove();
    if (mv.len > 0.25) {
      if (this.search) this.cancelSearch(null);
      return;
    }
    if (inter && !inter.locked && inter.hold > 0) {
      if (holding) {
        if (!this.search || this.search.target !== inter.target) {
          this.search = { ...inter, progress: 0, canceled: false };
          if (inter.type === 'exit') {
            this.audio.play('alert', { vol: 0.4 });
            this.log(`${EXITS[inter.target.id].name} 탈출 시퀀스 시작 · 이동하면 취소`, 'hi');
          }
        }
        this.search.progress += dt / this.search.hold;
        if (Math.random() < dt * 8) this.audio.play('search', { vol: 0.35 });
        if (this.search.type === 'crate' && Math.random() < dt * 3) this.spawnSpark(p.x + rand(-25, 25), p.y + rand(-25, 25), '#ffd98a', 1);
        if (this.search.progress >= 1) this.completeSearch(this.search);
      } else if (this.search) {
        this.cancelSearch(null);
      }
    } else if (this.search) {
      this.cancelSearch(null);
    }
  }

  cancelSearch(msg) {
    if (!this.search) return;
    if (msg) this.log(msg, 'bad');
    this.search = null;
  }

  completeSearch(s) {
    const p = this.player;
    if (s.type === 'crate') {
      const c = s.target;
      c.searched = true;
      const id = c.lootOverride || this.rollLoot(c.zone);
      const qty = id === 'scrap' ? randi(1, 2) : 1;
      const ok = this.addLoot(id, qty);
      if (ok) {
        this.log(`수색 완료 · ${LOOT[id].name}${qty > 1 ? ` x${qty}` : ''}`, LOOT[id].rarity >= 2 ? 'hi' : '');
        if (id === 'intel') this.toast('작전 정보 칩 확보 — 보안 탈출 B 개방', 'hi');
      } else {
        this.log('화물칸이 가득 찼습니다', 'bad');
      }
      for (let i = 0; i < 8; i++) this.spawnSpark(c.x, c.y, '#ffd98a', 1);
    } else if (s.type === 'station') {
      s.target.used = true;
      const heal = 45;
      p.hull = Math.min(p.hullMax, p.hull + heal);
      this.audio.play('heal');
      this.toast(`${s.target.name} · 내구도 +${heal}`, 'hi');
      this.log(`${s.target.name} 사용 완료`, 'hi');
    } else if (s.type === 'scan') {
      s.target.scanned = true;
      this.audio.play('scan');
      this.checkObjectives();
      this.toast(`${s.target.name} 스캔 완료`, 'hi');
    } else if (s.type === 'exit') {
      const ex = s.target;
      this.mission.exitId = ex.id;
      this.mission.exitBUsed = ex.id === 'B';
      this.toast(ex.id === 'B' ? '고속 탈출 성공 — 전리품 보너스 +25%' : '탈출 성공', 'hi');
      this.endMission(true, ex.id === 'B' ? '보안 고속 탈출' : '탈출 성공');
    }
    this.search = null;
    this.checkObjectives();
  }

  rollLoot(zone) {
    const table = LOOT_BY_ZONE[zone] || LOOT_BY_ZONE.outer;
    let id = pick(table);
    // rare upgrade chance
    if (Math.random() < 0.16) {
      const better = table.filter((x) => LOOT[x].rarity >= 1);
      if (better.length) id = pick(better);
    }
    return id;
  }

  checkObjectives() {
    const obj = this.mission.objective;
    if (obj.id === 'recover') {
      if (this.cargoCount('intel') > 0) this.mission.objectiveDone = true;
    } else if (obj.id === 'sabotage') {
      this.mission.objectiveDone = this.world.generators.every((g) => g.destroyed);
    } else if (obj.id === 'scan') {
      this.mission.objectiveDone = this.world.scanPoints.every((s) => s.scanned);
    }
    if (this.mission.objectiveDone && !this.mission.objectiveAnnounced) {
      this.mission.objectiveAnnounced = true;
      this.toast(`작전 목표 달성 — ${obj.name}`, 'hi');
      this.log(`목표 달성: ${obj.name} (+${obj.reward} 크레딧)`, 'hi');
      this.audio.play('uiBig');
    }
  }

  // ---------------- bullets ----------------
  updateBullets(dt) {
    const world = this.world;
    const out = [];
    for (const b of this.bullets) {
      const steps = Math.max(1, Math.ceil(Math.hypot(b.vx, b.vy) * dt / 18));
      let alive = true;
      for (let s = 0; s < steps && alive; s++) {
        const nx = b.x + (b.vx * dt) / steps;
        const ny = b.y + (b.vy * dt) / steps;
        if (isSolidAt(world, nx, ny)) {
          this.spawnSpark(b.x, b.y, b.color, b.owner === 'player' ? 3 : 2);
          if (b.owner === 'player' && Math.random() < 0.5) this.audio.play('hit', { vol: 0.25 });
          alive = false;
          break;
        }
        // targets
        if (b.owner === 'player') {
          for (const e of this.enemies) {
            if (e.dead || b.hit.has(e.id)) continue;
            const t = segCircle(b.x, b.y, nx, ny, e.x, e.y, e.r);
            if (t != null) {
              this.damageEnemy(e, b.damage, b, nx, ny);
              b.hit.add(e.id);
              if (b.pierce > 0) b.pierce--;
              else { alive = false; break; }
            }
          }
          if (alive && this.boss && !this.boss.dead && !b.hit.has('boss')) {
            const t = segCircle(b.x, b.y, nx, ny, this.boss.x, this.boss.y, this.boss.r);
            if (t != null) {
              this.damageBoss(b.damage);
              b.hit.add('boss');
              if (b.pierce > 0) b.pierce--; else alive = false;
            }
          }
          // generators
          if (alive) {
            for (const g of this.world.generators) {
              if (g.destroyed) continue;
              const t = segCircle(b.x, b.y, nx, ny, g.x, g.y, 24);
              if (t != null) {
                g.hp -= b.damage;
                this.spawnSpark(nx, ny, '#ffb347', 3);
                if (g.hp <= 0) this.destroyGenerator(g);
                alive = false;
                break;
              }
            }
          }
        } else {
          const p = this.player;
          const t = segCircle(b.x, b.y, nx, ny, p.x, p.y, p.r);
          if (t != null) {
            this.damagePlayer(b.damage, b);
            alive = false;
            break;
          }
        }
        b.x = nx; b.y = ny;
        b.traveled += Math.hypot(b.vx, b.vy) * dt / steps;
        if (b.traveled >= b.range) { alive = false; break; }
      }
      if (alive) out.push(b);
    }
    this.bullets = out;
  }

  damageEnemy(e, dmg, bullet, hx, hy) {
    let amount = dmg;
    if (e.type === 'shield') {
      const toShooter = Math.atan2(bullet ? bullet.y - e.y : this.player.y - e.y, bullet ? bullet.x - e.x : this.player.x - e.x);
      const fromAngle = Math.atan2((bullet ? bullet.vy : 0), (bullet ? bullet.vx : 0));
      const impactAngle = toShooter;
      const diff = Math.abs(angleDiff(e.angle, impactAngle));
      if (diff < e.def.shieldArc / 2) {
        amount *= 1 - e.def.shieldReduce;
        e.shieldGlow = 0.25;
        this.spawnSpark(hx, hy, '#ffd98a', 3);
        if (bullet) { bullet.x = hx; bullet.y = hy; }
      } else {
        amount *= 1.35; // rear/side weak point
        this.spawnSpark(hx, hy, '#ff8b95', 5);
      }
      if (e.state === 'patrol') this.alertEnemy(e);
    }
    e.hp -= amount;
    e.flash = 0.12;
    e.lastSeen = { x: this.player.x, y: this.player.y };
    if (e.state === 'patrol' || e.state === 'alert' || e.state === 'return') this.alertEnemy(e);
    this.player.damageDealt += amount;
    this.spawnSpark(hx, hy, '#ffd98a', 2);
    this.audio.play('hit', { vol: 0.4 });
    if (e.hp <= 0) this.killEnemy(e);
  }

  killEnemy(e) {
    if (e.dead) return;
    e.dead = true;
    this.player.kills++;
    this.save.data.stats.kills++;
    const score = e.def.score || 10;
    this.explode(e.x, e.y, e.type === 'elite' ? 40 : 20, e.def.color);
    this.texts.push({ x: e.x, y: e.y - 18, text: `+${score}`, life: 0.9, max: 0.9, color: '#ffd98a' });
    if (e.type === 'elite') {
      this.toast('정예 수호자 격파 — 개조 모듈 캐시 획득', 'hi');
      this.log('정예 격파 · 개조 모듈 캐시', 'hi');
      this.addLoot('modulecache', 1);
      this.pickups.push({ id: 'rarealloy', qty: 1, x: e.x + 24, y: e.y, vx: 0, vy: 0, t: 0 });
    }
    if (Math.random() < 0.3) {
      this.pickups.push({ id: pick(['scrap', 'cell']), qty: 1, x: e.x, y: e.y, vx: rand(-40, 40), vy: rand(-40, 40), t: 0 });
    }
    this.noise = { x: e.x, y: e.y, r: 420, t: this.time };
    // alert nearby enemies to the fight
    for (const other of this.enemies) {
      if (other === e || other.dead) continue;
      if (dist(other.x, other.y, e.x, e.y) < 460) this.alertEnemy(other);
    }
  }

  destroyGenerator(g) {
    g.destroyed = true;
    g.hp = 0;
    this.explode(g.x, g.y, 34, '#ffb347');
    this.toast(`${g.name} 파괴`, 'hi');
    this.log(`${g.name} 파괴 (${this.world.generators.filter((x) => x.destroyed).length}/2)`, 'hi');
    this.noise = { x: g.x, y: g.y, r: 700, t: this.time };
    this.checkObjectives();
  }

  // ---------------- enemies ----------------
  alertEnemy(e, px = this.player.x, py = this.player.y) {
    if (e.dead) return;
    if (e.state === 'patrol' || e.state === 'return') {
      e.state = 'alert';
      e.alertT = 4;
      e.lastSeen = { x: px, y: py };
      if (Math.random() < 0.4) this.audio.play('alert', { vol: 0.3 });
    }
  }

  updateEnemies(dt) {
    const p = this.player;
    const world = this.world;
    for (const e of this.enemies) {
      if (e.dead) continue;
      e.flash = Math.max(0, e.flash - dt);
      e.revealed = Math.max(0, e.revealed - dt);
      e.shieldGlow = Math.max(0, e.shieldGlow - dt);
      e.lostT = e.lostT || 0;
      if (e.stun > 0) {
        e.stun -= dt;
        e.vx *= 0.9; e.vy *= 0.9;
        continue;
      }
      if (e.slowT > 0) e.slowT -= dt;
      const slowFactor = e.slowT > 0 ? 0.5 : 1;

      const d = dist(e.x, e.y, p.x, p.y);
      const canSee = d < e.def.vision && lineOfSight(world, e.x, e.y, p.x, p.y);
      const noiseHere = this.time - this.noise.t < 0.5 && dist(e.x, e.y, this.noise.x, this.noise.y) < this.noise.r;

      if (canSee && p.alive) {
        if (e.state === 'patrol' || e.state === 'return') e.state = 'alert', e.alertT = 3.5;
        e.lastSeen = { x: p.x, y: p.y };
      } else if (noiseHere && (e.state === 'patrol' || e.state === 'return')) {
        this.alertEnemy(e, this.noise.x, this.noise.y);
      }

      // state transitions
      if (e.state === 'alert') {
        e.alertT -= dt;
        if (d < e.def.vision * 1.08 && (canSee || d < 240)) e.state = 'chase';
        else if (e.alertT <= 0) { e.state = 'return'; e.path = null; e.pathT = 0; }
      }
      if (e.state === 'chase') {
        if (canSee) e.lostT = 0;
        else e.lostT += dt;
        if (!p.alive || e.lostT > 4.5 || d > 1100) {
          e.state = 'alert'; e.alertT = 1.6; e.lostT = 0; e.path = null;
        }
      }

      let tx = null, ty = null, speed = e.def.speed * slowFactor;
      if (e.state === 'patrol') {
        const wp = e.patrol[e.patrolIdx % e.patrol.length];
        if (e.waitT > 0) { e.waitT -= dt; }
        else {
          tx = wp.x; ty = wp.y; speed *= 0.52;
          if (dist(e.x, e.y, wp.x, wp.y) < 26) { e.patrolIdx = (e.patrolIdx + 1) % e.patrol.length; e.waitT = rand(0.7, 2.2); }
        }
      } else if (e.state === 'alert') {
        const ls = e.lastSeen || { x: e.x, y: e.y };
        tx = ls.x; ty = ls.y; speed *= 0.8;
        if (dist(e.x, e.y, ls.x, ls.y) < 40) { tx = null; e.angle += Math.sin(this.time * 3 + e.x) * dt * 1.8; }
      } else if (e.state === 'chase') {
        e.alertT = 0;
        tx = p.x; ty = p.y; speed *= 1.0;
      } else if (e.state === 'return') {
        tx = e.homeX; ty = e.homeY; speed *= 0.7;
        if (dist(e.x, e.y, e.homeX, e.homeY) < 50) { e.state = 'patrol'; e.path = null; }
      }

      // ranged behaviour bookkeeping
      this.enemyCombat(e, dt, d, canSee, speed);
      if (e.type === 'sniper' || e.type === 'shield') {
        // maintain range: back off / hold
        const keep = e.type === 'sniper' ? e.def.keepRange : 300;
        if (canSee && e.state === 'chase') {
          if (d < keep * 0.75) { tx = e.x - (p.x - e.x); ty = e.y - (p.y - e.y); speed *= 0.9; }
          else if (d < keep * 1.1) { tx = null; ty = null; }
        }
      }
      if (e.type === 'support') {
        this.supportBehaviour(e, dt, d);
        if (e.state === 'chase' && d < 260) { tx = e.x - (p.x - e.x); ty = e.y - (p.y - e.y); }
      }

      // movement
      if (tx != null && ty != null) {
        const direct = lineOfSight(world, e.x, e.y, tx, ty);
        let mx = tx, my = ty;
        if (!direct) {
          e.pathT -= dt;
          if (!e.path || e.pathT <= 0) {
            e.path = findPath(world, e.x, e.y, tx, ty);
            e.pathIdx = 0;
            e.pathT = rand(0.65, 1.0);
          }
          if (e.path && e.path.length) {
            let wp = e.path[Math.min(e.pathIdx, e.path.length - 1)];
            if (dist(e.x, e.y, wp.x, wp.y) < 26 && e.pathIdx < e.path.length - 1) { e.pathIdx++; wp = e.path[e.pathIdx]; }
            mx = wp.x; my = wp.y;
          }
        } else {
          e.path = null;
        }
        const ang = Math.atan2(my - e.y, mx - e.x);
        let desiredVx = Math.cos(ang) * speed;
        let desiredVy = Math.sin(ang) * speed;
        // separation from other enemies
        for (const o of this.enemies) {
          if (o === e || o.dead) continue;
          const dd = dist(e.x, e.y, o.x, o.y);
          const min = e.r + o.r + 4;
          if (dd < min && dd > 0.01) {
            desiredVx += ((e.x - o.x) / dd) * (min - dd) * 9;
            desiredVy += ((e.y - o.y) / dd) * (min - dd) * 9;
          }
        }
        const a = e.def.accel * dt;
        e.vx += clamp(desiredVx - e.vx, -a, a);
        e.vy += clamp(desiredVy - e.vy, -a, a);
        const beforeX = e.x, beforeY = e.y;
        const res = moveCircle(world, e.x, e.y, e.r, e.vx * dt, e.vy * dt);
        e.x = res.x; e.y = res.y;
        const moved = dist(beforeX, beforeY, e.x, e.y);
        if (moved < speed * dt * 0.25) {
          e.stuckT += dt;
          if (e.stuckT > 0.9) { e.path = null; e.pathT = 0; e.stuckT = 0; if (e.state === 'chase' && Math.random() < 0.5) { e.state = 'alert'; e.alertT = 1.5; } }
        } else e.stuckT = 0;
        if (e.type !== 'sniper' || !canSee) e.angle = Math.atan2(desiredVy, desiredVx);
      } else {
        e.vx *= 0.85; e.vy *= 0.85;
      }

      // contact damage for chasers mid-lunge
      if (e.type === 'chaser' && e.lungeT > 0) {
        if (dist(e.x, e.y, p.x, p.y) < e.r + p.r + 6) this.damagePlayer(e.def.damage, e);
      }
      if (e.type === 'elite' && e.chargeT > 0) {
        if (dist(e.x, e.y, p.x, p.y) < e.r + p.r + 4) this.damagePlayer(e.def.damage, e);
      }

      // keep out of boss body / avoid standing on player
      if (this.boss && !this.boss.dead) {
        const bd = dist(e.x, e.y, this.boss.x, this.boss.y);
        const min = this.boss.r + e.r;
        if (bd < min && bd > 0.01) {
          e.x += ((e.x - this.boss.x) / bd) * (min - bd);
          e.y += ((e.y - this.boss.y) / bd) * (min - bd);
        }
      }
    }
    this.enemies = this.enemies.filter((e) => !e.dead);
  }

  enemyCombat(e, dt, d, canSee, speed) {
    const p = this.player;
    e.fireCd -= dt;
    if (e.telegraph > 0) {
      e.telegraph -= dt;
      if (e.telegraph <= 0) this.enemyAttack(e);
      return;
    }
    if (!canSee) return;

    if (e.type === 'chaser') {
      if (e.lungeT > 0) {
        e.lungeT -= dt;
        e.vx += Math.cos(e.angle) * 1400 * dt;
        e.vy += Math.sin(e.angle) * 1400 * dt;
        return;
      }
      if (d < e.def.attackRange && e.fireCd <= 0) {
        e.telegraph = e.def.telegraph;
        e.telegraphMax = e.def.telegraph;
        e.aimAngle = Math.atan2(p.y - e.y, p.x - e.x);
        e.angle = e.aimAngle;
        this.telegraphs.push({ type: 'cone', x: e.x, y: e.y, angle: e.aimAngle, len: 70, t: 0, life: e.def.telegraph, color: '#ff6b7a' });
        this.audio.play('alert', { vol: 0.25 });
      }
    } else if (e.type === 'sniper') {
      if (e.fireCd <= 0 && d < e.def.vision) {
        e.telegraph = e.def.telegraph;
        e.telegraphMax = e.def.telegraph;
        e.aimAngle = Math.atan2(p.y - e.y, p.x - e.x);
        e.angle = e.aimAngle;
        this.telegraphs.push({ type: 'laser', x: e.x, y: e.y, angle: e.aimAngle, len: 900, t: 0, life: e.def.telegraph, color: '#ffa06b', follow: e.id });
        this.audio.play('alert', { vol: 0.3 });
      }
    } else if (e.type === 'shield') {
      e.angle = Math.atan2(p.y - e.y, p.x - e.x);
      if (e.fireCd <= 0 && d < e.def.attackRange) {
        e.telegraph = 0.3; e.telegraphMax = 0.3; e.aimAngle = e.angle;
      }
    } else if (e.type === 'elite') {
      e.patternT -= dt;
      if (e.chargeT > 0) {
        e.chargeT -= dt;
        e.vx += Math.cos(e.angle) * 2600 * dt;
        e.vy += Math.sin(e.angle) * 2600 * dt;
        if (Math.random() < 0.5) this.spawnSpark(e.x, e.y, '#ff5f9e', 1);
        return;
      }
      if (e.patternT <= 0 && d < 520) {
        e.patternT = rand(3.2, 4.6);
        if (Math.random() < 0.55) {
          e.telegraph = 0.85; e.telegraphMax = 0.85;
          e.aimAngle = Math.atan2(p.y - e.y, p.x - e.x);
          this.telegraphs.push({ type: 'laser', x: e.x, y: e.y, angle: e.aimAngle, len: 560, t: 0, life: 0.85, color: '#ff5f9e', follow: e.id, thick: 8 });
          this.log('수호자 돌진 예고', 'bad');
        } else {
          e.burst = 3; e.burstT = 0;
        }
      }
      if (e.burst > 0) {
        e.burstT -= dt;
        if (e.burstT <= 0) {
          e.burstT = 0.16;
          e.burst--;
          this.enemyShot(e, Math.atan2(p.y - e.y, p.x - e.x) + rand(-0.06, 0.06), 560, 10, '#59f0a0');
        }
      }
      if (d < e.def.attackRange && e.fireCd <= 0) {
        e.fireCd = e.def.attackCd;
        e.telegraph = 0.35; e.telegraphMax = 0.35; e.aimAngle = Math.atan2(p.y - e.y, p.x - e.x);
      }
    }
  }

  enemyAttack(e) {
    const p = this.player;
    if (e.dead || !p.alive) { e.fireCd = 0.5; return; }
    if (e.type === 'chaser') {
      e.lungeT = 0.2;
      e.fireCd = e.def.attackCd;
      e.angle = e.aimAngle;
      this.audio.play('dash', { vol: 0.25 });
    } else if (e.type === 'sniper') {
      const ang = e.aimAngle;
      this.enemyShot(e, ang, e.def.bulletSpeed, e.def.damage, '#ffb36b', 4.5);
      e.fireCd = e.def.attackCd + rand(0, 0.5);
      this.audio.play('shot_rg', { vol: 0.35 });
      this.noise = { x: e.x, y: e.y, r: 420, t: this.time };
    } else if (e.type === 'shield') {
      const base = Math.atan2(p.y - e.y, p.x - e.x);
      for (let i = -1; i <= 1; i++) this.enemyShot(e, base + i * 0.16, e.def.bulletSpeed, e.def.damage, '#ffd98a');
      e.fireCd = e.def.attackCd;
      this.audio.play('shot_sg', { vol: 0.3 });
    } else if (e.type === 'elite') {
      const ang = e.aimAngle;
      e.chargeT = 0.42;
      e.angle = ang;
      e.fireCd = 1.2;
      setTimeout(() => {
        if (this.state !== 'playing' || e.dead) return;
        for (let i = 0; i < 12; i++) {
          this.enemyShot({ x: e.x, y: e.y, r: e.r }, (TAU / 12) * i + 0.2, 380, 12, '#ff8bc4');
        }
      }, 430);
    }
  }

  enemyShot(e, ang, speed, damage, color, w = 2.6) {
    this.bullets.push({
      x: e.x + Math.cos(ang) * (e.r + 6), y: e.y + Math.sin(ang) * (e.r + 6),
      vx: Math.cos(ang) * speed, vy: Math.sin(ang) * speed,
      damage, range: 1100, traveled: 0, owner: 'enemy', pierce: 0, hit: new Set(),
      color, w, life: 3,
    });
  }

  supportBehaviour(e, dt, d) {
    // tether nearest up to 3 wounded allies
    e.tethers = [];
    let count = 0;
    for (const o of this.enemies) {
      if (o === e || o.dead || count >= 3) continue;
      const dd = dist(e.x, e.y, o.x, o.y);
      if (dd > e.def.tether) continue;
      if (o.hp >= o.maxHp) continue;
      if (!lineOfSight(this.world, e.x, e.y, o.x, o.y)) continue;
      o.hp = Math.min(o.maxHp, o.hp + e.def.heal * dt);
      o.buffHeal = 0.2;
      e.tethers.push(o.id);
      count++;
    }
    if (count && Math.random() < dt * 4) {
      this.particles.push({ x: e.x, y: e.y, vx: 0, vy: 0, life: 0.3, max: 0.3, size: 3, color: '#7dffc4', glow: 1 });
    }
  }

  updateBoss(dt) {
    const boss = this.boss;
    if (!boss || boss.dead) return;
    const p = this.player;
    this.bossPulse = (this.bossPulse || 0) + dt;
    const d = dist(p.x, p.y, boss.x, boss.y);
    if (!boss.awake) {
      if (d < this.world.bossRoom.r) {
        boss.awake = true;
        this.audio.play('boss');
        this.audio.startBgm(1);
        this.toast('전력로 코어 기동 — 선택 보스', 'bad');
        this.log('보스: 전력로 코어', 'bad');
      } else return;
    }
    if (d > this.world.bossRoom.r + 500) {
      // leash: reset beam, keep boss passive
      boss.beamT = 0; boss.telegraph = 0;
      return;
    }
    const slow = boss.slowT > 0 ? 0.5 : 1;
    boss.slowT = Math.max(0, boss.slowT - dt);

    // rotating beams
    if (boss.telegraph > 0) {
      boss.telegraph -= dt;
      if (boss.telegraph <= 0) {
        boss.beamT = 1.5;
        boss.burstT = 0;
        this.audio.play('bossbeam');
      }
    } else if (boss.beamT > 0) {
      boss.beamT -= dt;
      boss.beamHitCd = Math.max(0, (boss.beamHitCd || 0) - dt);
      const dir = boss.phase2 ? 1 : -1;
      boss.beamAngle += dt * 0.85 * slow * dir;
      // beam hits player
      const bx = boss.x + Math.cos(boss.beamAngle) * 600;
      const by = boss.y + Math.sin(boss.beamAngle) * 600;
      if (this.pointNearSegment(p.x, p.y, boss.x, boss.y, bx, by, p.r + 11) && boss.beamHitCd <= 0) {
        boss.beamHitCd = 0.5;
        this.damagePlayer(boss.def.damage, boss);
      }
      if (Math.random() < 0.6) {
        const t = Math.random() * 0.9;
        this.particles.push({ x: boss.x + (bx - boss.x) * t, y: boss.y + (by - boss.y) * t, vx: rand(-30, 30), vy: rand(-30, 30), life: 0.3, max: 0.3, size: 3, color: '#c9a6ff', glow: 1 });
      }
    } else {
      boss.fireCd -= dt * slow;
      if (boss.fireCd <= 0) {
        boss.fireCd = boss.phase2 ? 2.5 : 3.3;
        if (Math.random() < 0.45) {
          boss.telegraph = 1.25;
          boss.telegraphMax = 1.25;
          boss.beamAngle = Math.atan2(p.y - boss.y, p.x - boss.x);
          this.log('전력로 코어 조준 경고', 'bad');
        } else {
          this.bossRing(boss.phase2 ? 22 : 16);
        }
      }
    }

    // adds
    boss.addT = (boss.addT || 8) - dt;
    if (boss.addT <= 0 && boss.phase2) {
      boss.addT = 9;
      for (let i = 0; i < 2; i++) {
        const a = rand(0, TAU);
        const sx = boss.x + Math.cos(a) * 120;
        const sy = boss.y + Math.sin(a) * 120;
        this.spawnEnemy('chaser', sx, sy, [{ x: sx, y: sy }]);
        this.toast('코어가 추격 드론을 전개했습니다', 'bad');
      }
    }
  }

  bossRing(n) {
    const boss = this.boss;
    for (let i = 0; i < n; i++) {
      const a = (TAU / n) * i + this.time * 0.2;
      this.bullets.push({
        x: boss.x + Math.cos(a) * (boss.r + 16), y: boss.y + Math.sin(a) * (boss.r + 16),
        vx: Math.cos(a) * 300, vy: Math.sin(a) * 300, damage: 14, range: 1400, traveled: 0,
        owner: 'enemy', pierce: 0, hit: new Set(), color: '#c9a6ff', w: 3.4, life: 4,
      });
    }
    this.audio.play('shot_sg', { vol: 0.4 });
    this.camera.shake = Math.max(this.camera.shake, 4);
  }

  pointNearSegment(px, py, x1, y1, x2, y2, r) {
    const dx = x2 - x1, dy = y2 - y1;
    const len2 = dx * dx + dy * dy || 1;
    let t = ((px - x1) * dx + (py - y1) * dy) / len2;
    t = clamp(t, 0, 1);
    const cx = x1 + dx * t, cy = y1 + dy * t;
    return dist2(px, py, cx, cy) <= r * r;
  }

  damageBoss(dmg) {
    const boss = this.boss;
    if (!boss || boss.dead) return;
    boss.hp -= dmg;
    boss.flash = 0.1;
    this.spawnSpark(boss.x + rand(-40, 40), boss.y + rand(-40, 40), '#c9a6ff', 2);
    if (!boss.phase2 && boss.hp < boss.maxHp * 0.5) {
      boss.phase2 = true;
      boss.fireCd = Math.min(boss.fireCd, 1.4);
      this.toast('전력로 코어 과부하 — 2페이즈', 'bad');
      this.audio.play('boss');
      this.camera.shake = 12;
    }
    if (boss.hp <= 0) {
      boss.dead = true;
      boss.hp = 0;
      this.mission.bossDefeated = true;
      this.explode(boss.x, boss.y, 70, '#c9a6ff');
      this.toast('전력로 코어 파괴 — 최고급 전리품 확보', 'hi');
      this.log('보스 격파!', 'hi');
      this.addLoot('rarealloy', 2);
      this.addLoot('modulecache', 1);
      this.pickups.push({ id: 'blackbox', qty: 1, x: boss.x + 30, y: boss.y + 20, vx: 0, vy: 0, t: 0 });
      this.pickups.push({ id: 'cell', qty: 2, x: boss.x - 30, y: boss.y + 24, vx: 0, vy: 0, t: 0 });
      this.audio.stopBgm();
      this.audio.startBgm(0);
      this.camera.shake = 16;
      this.mission.bossReward = 1200;
    }
  }

  updatePickups(dt) {
    const p = this.player;
    for (const pk of this.pickups) {
      pk.t += dt;
      pk.x += pk.vx * dt; pk.y += pk.vy * dt;
      pk.vx *= 0.94; pk.vy *= 0.94;
      const d = dist(p.x, p.y, pk.x, pk.y);
      if (d < 70) {
        const def = LOOT[pk.id];
        if (this.cargoFree() >= def.slots * pk.qty) {
          if (pk.x !== undefined) { pk.x += (p.x - pk.x) * dt * 6; pk.y += (p.y - pk.y) * dt * 6; }
          if (d < 26) {
            this.addLoot(pk.id, pk.qty, { silent: false });
            pk.dead = true;
          }
        } else if (d < 26 && !this.cargoFullWarned) {
          this.cargoFullWarned = true;
          this.toast('화물칸이 가득 찼습니다 — 물자를 버려야 합니다', 'bad');
        }
      }
    }
    this.pickups = this.pickups.filter((x) => !x.dead);
  }

  updateParticles(dt) {
    for (const pt of this.particles) {
      pt.life -= dt;
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
      pt.vx*= 0.97;
      pt.vy*= 0.97;
    }
    this.particles = this.particles.filter((p) => p.life > 0);
    if (this.particles.length > 900) this.particles.splice(0, this.particles.length - 900);
    for (const t of this.telegraphs) t.t += dt;
    this.telegraphs = this.telegraphs.filter((t) => t.t < t.life);
    for (const t of this.texts) { t.life -= dt; t.y -= dt * 22; }
    this.texts = this.texts.filter((t) => t.life > 0);
  }

  updateCamera(dt) {
    const p = this.player;
    const cam = this.camera;
    const lead = this.input.isTouch ? 0 : 0.12;
    const tx = p.x + p.vx * lead;
    const ty = p.y + p.vy * lead;
    const k = 1 - Math.pow(0.0025, dt);
    cam.x += (tx - cam.x) * k;
    cam.y += (ty - cam.y) * k;
    cam.shake *= Math.pow(0.02, dt);
    // keep the camera inside the map so the void never shows
    const z = this.viewZoom || 1;
    const vw = (this.input.view.w || 1280) / z;
    const vh = (this.input.view.h || 720) / z;
    if (this.world) {
      cam.x = this.world.width > vw ? clamp(cam.x, vw / 2, this.world.width - vw / 2) : this.world.width / 2;
      cam.y = this.world.height > vh ? clamp(cam.y, vh / 2, this.world.height - vh / 2) : this.world.height / 2;
    }
  }

  updateExplored() {
    this.exploredT -= 1 / 60;
    if (this.exploredT > 0) return;
    this.exploredT = 0.12;
    const w = this.world, p = this.player;
    const cx = Math.floor(p.x / w.tile), cy = Math.floor(p.y / w.tile);
    const R = 5;
    for (let y = cy - R; y <= cy + R; y++) {
      for (let x = cx - R; x <= cx + R; x++) {
        if (x < 0 || y < 0 || x >= w.cols || y >= w.rows) continue;
        if ((x - cx) ** 2 + (y - cy) ** 2 > R * R) continue;
        if (!lineOfSight(w, p.x, p.y, (x + 0.5) * w.tile, (y + 0.5) * w.tile)) continue;
        w.explored[y * w.cols + x] = 1;
      }
    }
    // discover exits
    for (const ex of w.exits) {
      if (!ex.discovered && dist(p.x, p.y, ex.x, ex.y) < 620) {
        ex.discovered = true;
        this.toast(`탈출 지점 발견: ${EXITS[ex.id].name}`, 'hi');
        this.log(`탈출 지점 ${ex.id} 발견`, 'hi');
      }
    }
    // boss room approach
    if (!this.world.bossRoom.triggered && dist(p.x, p.y, w.bossRoom.x, w.bossRoom.y) < w.bossRoom.r + 120) {
      this.world.bossRoom.triggered = true;
      this.log('중앙 전력실 접근 — 고위험 구역', 'bad');
    }
    if (!this.boss && w.bossRoom.triggered) {
      this.boss = {
        id: 'boss', type: 'boss', def: ENEMIES.boss, x: w.bossRoom.x, y: w.bossRoom.y, r: ENEMIES.boss.radius,
        hp: ENEMIES.boss.hp, maxHp: ENEMIES.boss.hp, awake: false, fireCd: 2, telegraph: 0, beamT: 0,
        beamAngle: 0, phase2: false, dead: false, flash: 0, slowT: 0, addT: 8,
      };
      this.log('전력로 코어 감지', 'bad');
    }
  }

  currentZone() {
    const w = this.world, p = this.player;
    return w.zoneName(Math.floor(p.x / w.tile), Math.floor(p.y / w.tile));
  }

  threatLevel() {
    const p = this.player;
    let n = 0;
    for (const e of this.enemies) {
      if (e.dead) continue;
      if (dist(p.x, p.y, e.x, e.y) < 520 && lineOfSight(this.world, p.x, p.y, e.x, e.y)) n++;
    }
    if (n === 0) return { label: '위협 없음', cls: 'safe' };
    if (n <= 1) return { label: '위협 낮음', cls: '' };
    if (n <= 3) return { label: '위협 보통', cls: 'danger' };
    return { label: '위협 높음', cls: 'danger' };
  }

  objectiveText() {
    const o = this.mission.objective;
    if (this.mission.objectiveDone) return `목표 달성 · ${o.name}`;
    if (o.id === 'recover') return `목표: 작전 정보 칩 회수 (보안 구역)${this.cargoCount('intel') ? ' · 확보' : ''}`;
    if (o.id === 'sabotage') return `목표: 보안 발전기 파괴 ${this.world.generators.filter((g) => g.destroyed).length}/2`;
    return `목표: 정찰 스캔 ${this.world.scanPoints.filter((s) => s.scanned).length}/2`;
  }
}
