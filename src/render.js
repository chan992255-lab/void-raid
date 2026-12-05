import { TILE, ZONES, LOOT, EXITS, ENEMIES } from './config.js';
import { ROOMS as ROOM_RECTS } from './map.js';
import { clamp, TAU, dist, angleDiff, rayDist, lineOfSight } from './geom.js';

const ZONE_RGB = {
  outer: [32, 52, 72],
  cargo: [42, 56, 68],
  repair: [32, 62, 58],
  security: [62, 38, 50],
  power: [52, 40, 74],
  corridor: [30, 44, 58],
};

function hash(x, y) {
  const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return n - Math.floor(n);
}

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false });
    this.mapCanvas = null;
    this.worldRef = null;
    this.vision = document.createElement('canvas');
    this.visionCtx = this.vision.getContext('2d');
    this.w = 1; this.h = 1; this.dpr = 1;
    this.stars = [];
    for (let i = 0; i < 160; i++) this.stars.push({ x: Math.random(), y: Math.random(), s: Math.random() * 1.6 + 0.3, a: Math.random() * 0.6 + 0.1 });
    this.time = 0;
  }

  resize(w, h, dpr) {
    this.w = w; this.h = h; this.dpr = dpr;
    this.canvas.width = Math.floor(w * dpr);
    this.canvas.height = Math.floor(h * dpr);
    this.vision.width = Math.floor(w * 0.6);
    this.vision.height = Math.floor(h * 0.6);
  }

  bake(world) {
    if (this.worldRef === world && this.mapCanvas) return;
    this.worldRef = world;
    const c = document.createElement('canvas');
    c.width = world.width;
    c.height = world.height;
    const g = c.getContext('2d');
    g.fillStyle = '#05080f';
    g.fillRect(0, 0, c.width, c.height);

    const t = world.tile;
    const isSolid = (x, y) => x < 0 || y < 0 || x >= world.cols || y >= world.rows || world.solid[y * world.cols + x] === 1;
    for (let y = 0; y < world.rows; y++) {
      for (let x = 0; x < world.cols; x++) {
        const idx = y * world.cols + x;
        const zid = world.zone[idx];
        const solid = world.solid[idx] === 1;
        const zn = Object.keys(ZONES).find((k) => world.zoneId[k] === zid) || 'outer';
        const rgb = ZONE_RGB[zn] || ZONE_RGB.outer;
        const px = x * t, py = y * t;
        const h = hash(x, y);
        if (solid && world.cover && world.cover[idx]) {
          // fallen debris / cover island
          g.fillStyle = `rgb(${Math.round(46 + h * 10)},${Math.round(58 + h * 10)},${Math.round(72 + h * 10)})`;
          g.fillRect(px, py, t, t);
          g.strokeStyle = 'rgba(160,200,235,0.22)';
          g.lineWidth = 1;
          g.strokeRect(px + 2.5, py + 2.5, t - 5, t - 5);
          g.fillStyle = 'rgba(10,16,24,0.35)';
          g.beginPath();
          g.moveTo(px + 8, py + t - 10);
          g.lineTo(px + t * 0.42, py + 8);
          g.lineTo(px + t - 10, py + t * 0.55);
          g.closePath();
          g.fill();
          g.strokeStyle = 'rgba(255,179,71,0.22)';
          g.beginPath();
          g.moveTo(px + 6, py + t - 8);
          g.lineTo(px + 22, py + t - 8);
          g.stroke();
          continue;
        }
        if (solid) {
          const wallShade = 0.5 + h * 0.12;
          g.fillStyle = `rgb(${Math.round(14 * wallShade + 4)},${Math.round(24 * wallShade + 5)},${Math.round(36 * wallShade + 6)})`;
          g.fillRect(px, py, t, t);
          // inner panel detail
          g.fillStyle = 'rgba(255,255,255,0.02)';
          g.fillRect(px + 6, py + 6, t - 12, t - 12);
          const openAbove = !isSolid(x, y - 1);
          const openBelow = !isSolid(x, y + 1);
          const openLeft = !isSolid(x - 1, y);
          const openRight = !isSolid(x + 1, y);
          if (openAbove) {
            g.fillStyle = 'rgba(110,190,235,0.55)';
            g.fillRect(px, py, t, 3);
            g.fillStyle = 'rgba(110,190,235,0.10)';
            g.fillRect(px, py + 3, t, 4);
          }
          if (openBelow) { g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(px, py + t - 3, t, 3); }
          if (openLeft) { g.fillStyle = 'rgba(110,190,235,0.20)'; g.fillRect(px, py, 2, t); }
          if (openRight) { g.fillStyle = 'rgba(110,190,235,0.20)'; g.fillRect(px + t - 2, py, 2, t); }
        } else {
          const shade = 0.9 + h * 0.16;
          g.fillStyle = `rgb(${Math.round(rgb[0] * shade)},${Math.round(rgb[1] * shade)},${Math.round(rgb[2] * shade)})`;
          g.fillRect(px, py, t, t);
          // panel seams
          g.strokeStyle = 'rgba(140,200,235,0.055)';
          g.lineWidth = 1;
          g.strokeRect(px + 0.5, py + 0.5, t - 1, t - 1);
          if (h > 0.82) {
            g.fillStyle = 'rgba(6,12,20,0.22)';
            g.fillRect(px + 10, py + 10, t - 20, t - 20);
          }
          // inner shadow where the floor meets a wall
          if (isSolid(x, y - 1)) { const gr = g.createLinearGradient(0, py, 0, py + 16); gr.addColorStop(0, 'rgba(0,0,0,0.45)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect(px, py, t, 16); }
          if (isSolid(x, y + 1)) { const gr = g.createLinearGradient(0, py + t, 0, py + t - 16); gr.addColorStop(0, 'rgba(0,0,0,0.45)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect(px, py + t - 16, t, 16); }
          if (isSolid(x - 1, y)) { const gr = g.createLinearGradient(px, 0, px + 14, 0); gr.addColorStop(0, 'rgba(0,0,0,0.4)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect(px, py, 14, t); }
          if (isSolid(x + 1, y)) { const gr = g.createLinearGradient(px + t, 0, px + t - 14, 0); gr.addColorStop(0, 'rgba(0,0,0,0.4)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect(px + t - 14, py, 14, t); }
        }
      }
    }

    // zone color wash
    for (const r of ROOM_RECTS) {
      const rgb = ZONE_RGB[r.zone] || ZONE_RGB.outer;
      g.fillStyle = `rgba(${rgb[0]},${rgb[1]},${rgb[2]},0.18)`;
      g.fillRect(r.x * t, r.y * t, r.w * t, r.h * t);
      g.strokeStyle = `rgba(${rgb[0] + 60},${rgb[1] + 70},${rgb[2] + 70},0.18)`;
      g.lineWidth = 2;
      g.strokeRect(r.x * t + 4, r.y * t + 4, r.w * t - 8, r.h * t - 8);
    }

    // decals
    for (const d of world.decals) {
      if (d.type === 'door') {
        g.strokeStyle = 'rgba(87,230,255,0.12)';
        g.lineWidth = 2;
        g.strokeRect(d.x + 6, d.y + 6, d.w - 12, d.h - 12);
        g.fillStyle = 'rgba(87,230,255,0.42)';
        for (let i = 0; i < d.w; i += 28) {
          g.fillRect(d.x + i + 4, d.y + 3, 12, 2);
          g.fillRect(d.x + i + 4, d.y + d.h - 5, 12, 2);
        }
      } else if (d.type === 'scuff') {
        g.fillStyle = `rgba(160,200,230,${d.a})`;
        g.beginPath();
        g.ellipse(d.x, d.y, d.size, d.size * 0.35, hash(d.x, d.y) * 3, 0, TAU);
        g.fill();
      } else if (d.type === 'star') {
        g.fillStyle = `rgba(220,240,255,${d.a * 1.6})`;
        g.beginPath();
        g.arc(d.x, d.y, d.size * 0.12, 0, TAU);
        g.fill();
      }
    }

    // zone labels
    g.font = "600 22px 'Exo 2', monospace";
    g.textAlign = 'center';
    for (const k of Object.keys(ZONES)) {
      const zid = world.zoneId[k];
      let sx = 0, sy = 0, n = 0;
      for (let y = 0; y < world.rows; y++) for (let x = 0; x < world.cols; x++) {
        if (world.zone[y * world.cols + x] === zid) { sx += x; sy += y; n++; }
      }
      if (!n) continue;
      const cx = (sx / n + 0.5) * t, cy = (sy / n + 0.5) * t;
      g.fillStyle = k === 'corridor' ? 'rgba(160,200,230,0.05)' : 'rgba(180,220,250,0.075)';
      g.fillText(ZONES[k].name, cx, cy);
    }
    this.mapCanvas = c;
  }

  cameraFor(game) {
    const short = Math.min(this.w, this.h);
    let zoom = clamp(this.w / 720, 0.58, 1.3);
    zoom = Math.max(zoom, this.h / 1280);
    zoom = Math.min(zoom, 1.45);
    return { x: game.camera.x, y: game.camera.y, zoom };
  }

  worldToScreen(x, y, cam) {
    return {
      x: (x - cam.x) * cam.zoom + this.w / 2,
      y: (y - cam.y) * cam.zoom + this.h / 2,
    };
  }

  draw(game, dt) {
    this.time += dt;
    const ctx = this.ctx;
    const w = this.w, h = this.h;
    ctx.save();
    ctx.scale(this.dpr, this.dpr);
    ctx.fillStyle = '#04060c';
    ctx.fillRect(0, 0, w, h);
    if (!game || !game.world) { ctx.restore(); return; }
    this.bake(game.world);
    const cam = this.cameraFor(game);
    game.viewZoom = cam.zoom;
    const shakeAmt = game.save && game.save.data.settings.shake ? game.camera.shake : 0;
    const shakeX = (Math.random() - 0.5) * shakeAmt;
    const shakeY = (Math.random() - 0.5) * shakeAmt;
    const camX = cam.x + shakeX, camY = cam.y + shakeY;

    const sx = (camX - w / 2 / cam.zoom) * 1;
    ctx.save();
    ctx.translate(w / 2, h / 2);
    ctx.scale(cam.zoom, cam.zoom);
    ctx.translate(-camX, -camY);

    // prebaked map crop
    const viewW = w / cam.zoom, viewH = h / cam.zoom;
    const srcX = clamp(camX - viewW / 2, 0, game.world.width);
    const srcY = clamp(camY - viewH / 2, 0, game.world.height);
    const srcW = Math.min(viewW + 64, game.world.width - srcX);
    const srcH = Math.min(viewH + 64, game.world.height - srcY);
    if (srcW > 0 && srcH > 0 && this.mapCanvas) {
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(this.mapCanvas, srcX, srcY, srcW, srcH, srcX, srcY, srcW, srcH);
    }

    this.drawWorldObjects(ctx, game, cam);
    this.drawEnemies(ctx, game, cam);
    this.drawBoss(ctx, game);
    this.drawBullets(ctx, game);
    this.drawPlayer(ctx, game);
    this.drawParticles(ctx, game);
    this.drawTelegraphs(ctx, game);
    this.drawTexts(ctx, game);

    ctx.restore();

    this.drawLighting(ctx, game, cam);
    this.drawScreenFx(ctx, game);
    this.drawCrosshair(ctx, game, cam);
    ctx.restore();
  }

  drawWorldObjects(ctx, game, cam) {
    const w = game.world;
    const p = game.player;
    const view = { x: p.x, y: p.y, r: Math.max(this.w, this.h) / cam.zoom * 0.8 };
    const near = (x, y) => dist(x, y, view.x, view.y) < view.r + 200;

    // exits
    for (const ex of w.exits) {
      if (!near(ex.x, ex.y)) continue;
      const locked = ex.id === 'B' && game.cargoCount('intel') <= 0;
      const col = locked ? '#8c7bb8' : ex.id === 'B' ? '#b48bff' : '#57f2a8';
      const pulse = 0.6 + Math.sin(this.time * 2.4) * 0.25;
      ctx.save();
      ctx.translate(ex.x, ex.y);
      ctx.strokeStyle = col;
      ctx.globalAlpha = 0.55;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, 44 + Math.sin(this.time * 2) * 3, 0, TAU);
      ctx.stroke();
      ctx.globalAlpha = 0.16 * pulse + 0.08;
      ctx.fillStyle = col;
      ctx.beginPath(); ctx.arc(0, 0, 40, 0, TAU); ctx.fill();
      ctx.globalAlpha = 0.9;
      ctx.rotate(this.time * 0.7);
      ctx.strokeStyle = col;
      ctx.lineWidth = 1.5;
      for (let i = 0; i < 4; i++) {
        ctx.beginPath();
        ctx.arc(0, 0, 30, (TAU / 4) * i, (TAU / 4) * i + 0.5);
        ctx.stroke();
      }
      ctx.rotate(-this.time * 0.7);
      ctx.fillStyle = col;
      ctx.font = "700 26px \'Exo 2\', monospace";
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(ex.id, 0, 1);
      ctx.font = "500 11px \'Exo 2\', monospace";
      ctx.fillStyle = 'rgba(220,240,255,0.7)';
      ctx.fillText(locked ? '잠김' : '탈출', 0, 58);
      ctx.restore();
    }

    // crates
    for (const c of w.crates) {
      if (!near(c.x, c.y)) continue;
      if (c.searched) {
        ctx.save();
        ctx.translate(c.x, c.y);
        ctx.fillStyle = 'rgba(60,80,100,0.5)';
        ctx.strokeStyle = 'rgba(120,160,190,0.3)';
        ctx.lineWidth = 1.5;
        ctx.fillRect(-13, -10, 26, 20);
        ctx.strokeRect(-13, -10, 26, 20);
        ctx.restore();
        continue;
      }
      const isDebris = c.kind === 'debris';
      const glow = 0.35 + Math.sin(this.time * 2 + c.x) * 0.12;
      ctx.save();
      ctx.translate(c.x, c.y);
      ctx.shadowColor = c.special ? '#ff6fb5' : '#ffb347';
      ctx.shadowBlur = 14;
      if (isDebris) {
        ctx.fillStyle = '#2c4054';
        ctx.strokeStyle = `rgba(180,210,235,${glow + 0.2})`;
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(-16, 8); ctx.lineTo(-8, -10); ctx.lineTo(2, -4); ctx.lineTo(10, -12); ctx.lineTo(17, 6); ctx.closePath();
        ctx.fill(); ctx.stroke();
        ctx.fillStyle = 'rgba(160,200,230,0.25)';
        ctx.fillRect(-6, 2, 10, 4);
      } else {
        ctx.fillStyle = c.special ? 'rgba(60,30,50,0.95)' : 'rgba(52,42,24,0.95)';
        ctx.strokeStyle = c.special ? '#ff6fb5' : '#ffb347';
        ctx.lineWidth = 1.6;
        ctx.fillRect(-15, -12, 30, 24);
        ctx.strokeRect(-15, -12, 30, 24);
        ctx.beginPath();
        ctx.moveTo(-15, -12); ctx.lineTo(0, -2); ctx.lineTo(15, -12);
        ctx.stroke();
        ctx.fillStyle = c.special ? 'rgba(255,111,181,0.7)' : 'rgba(255,179,71,0.55)';
        ctx.fillRect(-4, -1, 8, 6);
      }
      ctx.restore();
    }

    // stations
    for (const st of w.stations) {
      if (!near(st.x, st.y)) continue;
      ctx.save();
      ctx.translate(st.x, st.y);
      ctx.strokeStyle = st.used ? 'rgba(90,120,120,0.4)' : '#57f2a8';
      ctx.lineWidth = 2;
      ctx.globalAlpha = st.used ? 0.4 : 0.85;
      ctx.beginPath(); ctx.arc(0, 0, 34, 0, TAU); ctx.stroke();
      ctx.globalAlpha = st.used ? 0.12 : 0.18;
      ctx.fillStyle = '#57f2a8'; ctx.beginPath(); ctx.arc(0, 0, 36, 0, TAU); ctx.fill();
      ctx.globalAlpha = 0.9;
      ctx.fillStyle = st.used ? '#5c6f6f' : '#57f2a8';
      ctx.fillRect(-4, -14, 8, 28);
      ctx.fillRect(-14, -4, 28, 8);
      ctx.font = "500 10px \'Exo 2\', monospace";
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(200,255,230,0.7)';
      ctx.fillText(st.used ? '사용 완료' : st.name, 0, 50);
      ctx.restore();
    }

    // generators
    for (const g of w.generators) {
      if (!near(g.x, g.y)) continue;
      ctx.save();
      ctx.translate(g.x, g.y);
      if (g.destroyed) {
        ctx.fillStyle = '#20262b';
        ctx.beginPath(); ctx.arc(0, 0, 18, 0, TAU); ctx.fill();
        ctx.strokeStyle = 'rgba(255,120,60,0.4)';
        ctx.beginPath(); ctx.arc(0, 0, 22, 0, TAU); ctx.stroke();
      } else {
        ctx.shadowColor = '#ffb347'; ctx.shadowBlur = 16;
        ctx.fillStyle = '#3a2f1c';
        ctx.strokeStyle = '#ffb347';
        ctx.lineWidth = 2;
        ctx.fillRect(-16, -20, 32, 40);
        ctx.strokeRect(-16, -20, 32, 40);
        ctx.fillStyle = '#ffb347';
        const hh = (g.hp / g.maxHp) * 32;
        ctx.fillRect(-12, 16 - hh, 24, hh);
        ctx.fillStyle = 'rgba(255,210,140,0.9)';
        ctx.fillRect(-24, -6, 6, 12);
        ctx.fillRect(18, -6, 6, 12);
      }
      ctx.restore();
    }

    // scan points
    for (const s of w.scanPoints) {
      if (!near(s.x, s.y)) continue;
      ctx.save();
      ctx.translate(s.x, s.y);
      ctx.strokeStyle = s.scanned ? 'rgba(90,120,140,0.4)' : '#8fe9ff';
      ctx.globalAlpha = s.scanned ? 0.4 : 0.8;
      ctx.beginPath(); ctx.arc(0, 0, 26, 0, TAU); ctx.stroke();
      ctx.beginPath(); ctx.arc(0, 0, 26 + ((this.time * 20) % 26), 0, TAU); ctx.globalAlpha *= 0.4; ctx.stroke();
      ctx.globalAlpha = 1;
      ctx.fillStyle = s.scanned ? '#5c6f7f' : '#8fe9ff';
      ctx.fillRect(-2, -18, 4, 22);
      ctx.beginPath(); ctx.arc(0, -20, 5, 0, TAU); ctx.fill();
      ctx.restore();
    }

    // pickups
    for (const pk of game.pickups) {
      if (!near(pk.x, pk.y)) continue;
      const def = LOOT[pk.id];
      ctx.save();
      ctx.translate(pk.x, pk.y + Math.sin(this.time * 3 + pk.x) * 3);
      ctx.rotate(this.time * 0.8);
      ctx.shadowColor = def.color; ctx.shadowBlur = 12;
      ctx.fillStyle = def.color;
      ctx.globalAlpha = 0.85;
      ctx.beginPath();
      for (let i = 0; i < 4; i++) {
        const a = (TAU / 4) * i;
        const r = i % 2 === 0 ? 9 : 6;
        ctx[i ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r);
      }
      ctx.closePath(); ctx.fill();
      ctx.restore();
    }

    // boss room marker
    const br = w.bossRoom;
    if (near(br.x, br.y) && !game.boss) {
      ctx.save();
      ctx.globalAlpha = 0.12;
      ctx.strokeStyle = '#b48bff';
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(br.x, br.y, br.r, 0, TAU); ctx.stroke();
      ctx.globalAlpha = 0.05;
      ctx.fillStyle = '#b48bff';
      ctx.beginPath(); ctx.arc(br.x, br.y, br.r, 0, TAU); ctx.fill();
      ctx.restore();
    }
  }

  drawEnemies(ctx, game, cam) {
    const p = game.player;
    for (const e of game.enemies) {
      if (e.dead) continue;
      const visible = e.revealed > 0 || lineOfSight(game.world, p.x, p.y, e.x, e.y);
      if (!visible) continue;
      if (Math.abs(e.x - p.x) > this.w / cam.zoom && Math.abs(e.y - p.y) > this.h / cam.zoom) continue;
      const alpha = e.revealed > 0 && !lineOfSight(game.world, p.x, p.y, e.x, e.y) ? 0.45 : 1;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(e.x, e.y);
      ctx.rotate(e.angle);
      const stunned = e.stun > 0;
      if (stunned) {
        ctx.shadowColor = '#9ff6ff'; ctx.shadowBlur = 18;
      }
      const col = stunned ? '#9ff6ff' : e.def.color;
      ctx.strokeStyle = col;
      ctx.fillStyle = e.flash > 0 ? '#ffffff' : 'rgba(12,18,28,0.9)';
      ctx.lineWidth = 2;

      if (e.type === 'chaser') {
        ctx.beginPath();
        ctx.moveTo(16, 0); ctx.lineTo(-8, 11); ctx.lineTo(-3, 0); ctx.lineTo(-8, -11); ctx.closePath();
        ctx.fill(); ctx.stroke();
        ctx.fillStyle = col; ctx.beginPath(); ctx.arc(3, 0, 3.4, 0, TAU); ctx.fill();
        if (e.telegraph > 0) {
          ctx.strokeStyle = '#ff5a6b'; ctx.globalAlpha = 0.7;
          ctx.beginPath(); ctx.arc(0, 0, 22 + (1 - e.telegraph / e.telegraphMax) * 16, 0, TAU); ctx.stroke();
        }
      } else if (e.type === 'sniper') {
        ctx.beginPath();
        ctx.moveTo(18, 0); ctx.lineTo(2, 9); ctx.lineTo(-12, 6); ctx.lineTo(-12, -6); ctx.lineTo(2, -9); ctx.closePath();
        ctx.fill(); ctx.stroke();
        ctx.fillStyle = col;
        ctx.fillRect(10, -2, 12, 4);
        ctx.beginPath(); ctx.arc(-2, 0, 4, 0, TAU); ctx.fill();
      } else if (e.type === 'shield') {
        ctx.beginPath();
        for (let i = 0; i < 6; i++) {
          const a = (TAU / 6) * i;
          ctx[i ? 'lineTo' : 'moveTo'](Math.cos(a) * 22, Math.sin(a) * 20);
        }
        ctx.closePath(); ctx.fill(); ctx.stroke();
        ctx.fillStyle = col; ctx.beginPath(); ctx.arc(0, 0, 6, 0, TAU); ctx.fill();
        // shield arc
        ctx.beginPath();
        ctx.arc(0, 0, 27, -e.def.shieldArc / 2, e.def.shieldArc / 2);
        ctx.strokeStyle = e.shieldGlow > 0 ? '#ffffff' : 'rgba(255,196,107,0.85)';
        ctx.lineWidth = 4;
        ctx.stroke();
      } else if (e.type === 'support') {
        ctx.beginPath(); ctx.arc(0, 0, 14, 0, TAU); ctx.fill(); ctx.stroke();
        ctx.beginPath(); ctx.arc(0, 0, 20 + Math.sin(this.time * 4) * 2, 0, TAU); ctx.globalAlpha = 0.5; ctx.stroke(); ctx.globalAlpha = 1;
        ctx.fillStyle = col;
        ctx.fillRect(-2, -8, 4, 16); ctx.fillRect(-8, -2, 16, 4);
        if (e.tethers && e.tethers.length) {
          ctx.globalAlpha = 0.5 + Math.sin(this.time * 6) * 0.2;
          ctx.strokeStyle = '#7dffc4';
          ctx.lineWidth = 1.6;
          for (const id of e.tethers) {
            const o = game.enemies.find((x) => x.id === id);
            if (!o) continue;
            ctx.beginPath();
            ctx.moveTo(0, 0);
            ctx.lineTo(o.x - e.x, o.y - e.y);
            ctx.stroke();
          }
        }
      } else if (e.type === 'elite') {
        ctx.rotate(this.time * 0.4);
        ctx.beginPath();
        for (let i = 0; i < 10; i++) {
          const a = (TAU / 10) * i;
          const r = i % 2 === 0 ? 30 : 17;
          ctx[i ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r);
        }
        ctx.closePath(); ctx.fill(); ctx.stroke();
        ctx.rotate(-this.time * 0.4);
        ctx.fillStyle = col; ctx.beginPath(); ctx.arc(0, 0, 9, 0, TAU); ctx.fill();
        ctx.strokeStyle = 'rgba(255,95,158,0.55)';
        ctx.beginPath(); ctx.arc(0, 0, 38, 0, TAU); ctx.stroke();
      }
      ctx.restore();

      // hp bar
      if (e.hp < e.maxHp && e.type !== 'elite') {
        const w2 = 34;
        ctx.save();
        ctx.globalAlpha = 0.9;
        ctx.fillStyle = 'rgba(0,0,0,0.55)';
        ctx.fillRect(e.x - w2 / 2, e.y - e.r - 12, w2, 4);
        ctx.fillStyle = e.hp / e.maxHp > 0.4 ? '#ff6b7a' : '#ffb347';
        ctx.fillRect(e.x - w2 / 2, e.y - e.r - 12, w2 * (e.hp / e.maxHp), 4);
        ctx.restore();
      } else if (e.type === 'elite') {
        const w2 = 78;
        ctx.save();
        ctx.fillStyle = 'rgba(0,0,0,0.6)';
        ctx.fillRect(e.x - w2 / 2, e.y - e.r - 20, w2, 5);
        ctx.fillStyle = '#ff5f9e';
        ctx.fillRect(e.x - w2 / 2, e.y - e.r - 20, w2 * clamp(e.hp / e.maxHp, 0, 1), 5);
        ctx.font = "600 10px \'Exo 2\', monospace";
        ctx.fillStyle = '#ff9ec4';
        ctx.textAlign = 'center';
        ctx.fillText('수호자', e.x, e.y - e.r - 27);
        ctx.restore();
      }
    }
  }

  drawBoss(ctx, game) {
    const b = game.boss;
    if (!b || b.dead) return;
    const t = this.time;
    ctx.save();
    ctx.translate(b.x, b.y);
    // outer rings
    ctx.strokeStyle = 'rgba(180,139,255,0.35)';
    ctx.lineWidth = 2;
    for (let i = 0; i < 3; i++) {
      ctx.beginPath();
      ctx.arc(0, 0, b.r + 24 + i * 16, t * (0.3 + i * 0.12), t * (0.3 + i * 0.12) + 2.2);
      ctx.stroke();
    }
    const glow = b.telegraph > 0 ? 0.6 + Math.sin(t * 24) * 0.35 : 0.4;
    ctx.shadowColor = '#b48bff'; ctx.shadowBlur = 30;
    ctx.fillStyle = b.flash > 0 ? '#ffffff' : 'rgba(28,20,44,0.95)';
    ctx.strokeStyle = `rgba(200,166,255,${glow + 0.3})`;
    ctx.lineWidth = 3;
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = (TAU / 8) * i + Math.PI / 8;
      ctx[i ? 'lineTo' : 'moveTo'](Math.cos(a) * b.r, Math.sin(a) * b.r);
    }
    ctx.closePath(); ctx.fill(); ctx.stroke();
    // core
    ctx.beginPath(); ctx.arc(0, 0, b.r * 0.42, 0, TAU);
    ctx.fillStyle = b.phase2 ? '#ff5f9e' : '#c9a6ff';
    ctx.fill();
    ctx.beginPath(); ctx.arc(0, 0, b.r * 0.2, 0, TAU);
    ctx.fillStyle = '#ffffff'; ctx.fill();
    ctx.restore();

    // hp bar
    const w2 = 220;
    const camZ = game.viewZoom || 1;
    const topLimit = game.camera.y - (this.h / 2) / camZ + 72 / camZ;
    let barY = b.y - b.r - 38;
    if (barY < topLimit) barY = topLimit;
    ctx.save();
    ctx.fillStyle = 'rgba(0,0,0,0.62)';
    ctx.fillRect(b.x - w2 / 2, barY, w2, 8);
    ctx.fillStyle = b.phase2 ? '#ff5f9e' : '#b48bff';
    ctx.fillRect(b.x - w2 / 2, barY, w2 * clamp(b.hp / b.maxHp, 0, 1), 8);
    ctx.font = "600 11px \'Exo 2\', monospace";
    ctx.fillStyle = '#d9c4ff';
    ctx.textAlign = 'center';
    const label = b.awake ? '전력로 코어' : '전력로 코어 (대기)';
    ctx.fillText(label, b.x, barY > b.y - b.r - 30 ? barY + 22 : barY - 7);
    ctx.restore();
  }

  drawBullets(ctx, game) {
    for (const b of game.bullets) {
      const len = Math.min(30, Math.hypot(b.vx, b.vy) * 0.02 + 8);
      const ang = Math.atan2(b.vy, b.vx);
      ctx.save();
      ctx.strokeStyle = b.color;
      ctx.shadowColor = b.color;
      ctx.shadowBlur = b.owner === 'player' ? 10 : 8;
      ctx.lineWidth = b.w;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(b.x - Math.cos(ang) * len, b.y - Math.sin(ang) * len);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
      ctx.restore();
    }
  }

  drawPlayer(ctx, game) {
    const p = game.player;
    if (!p || !p.alive) return;
    ctx.save();
    ctx.translate(p.x, p.y);
    // invuln ring
    if (p.invuln > 0) {
      ctx.strokeStyle = `rgba(143,243,255,${0.35 + Math.sin(this.time * 30) * 0.2})`;
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(0, 0, p.r + 9, 0, TAU); ctx.stroke();
    }
    ctx.rotate(p.angle);
    // engine flame
    const thrust = Math.min(1, Math.hypot(p.vx, p.vy) / 220);
    ctx.fillStyle = `rgba(80,220,255,${0.35 + thrust * 0.5})`;
    ctx.beginPath();
    ctx.moveTo(-12, -6); ctx.lineTo(-20 - thrust * 14 - Math.random() * 6, 0); ctx.lineTo(-12, 6);
    ctx.closePath(); ctx.fill();
    // hull
    ctx.shadowColor = '#57e6ff'; ctx.shadowBlur = 18;
    const grad = ctx.createLinearGradient(-14, 0, 20, 0);
    grad.addColorStop(0, '#2a5f74');
    grad.addColorStop(0.5, '#8ff3ff');
    grad.addColorStop(1, '#d9fdff');
    ctx.fillStyle = p.hitFlash > 0 ? '#ffd0d6' : grad;
    ctx.strokeStyle = '#e6feff';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(20, 0);
    ctx.lineTo(4, 9);
    ctx.lineTo(-10, 12);
    ctx.lineTo(-6, 4);
    ctx.lineTo(-14, 0);
    ctx.lineTo(-6, -4);
    ctx.lineTo(-10, -12);
    ctx.lineTo(4, -9);
    ctx.closePath();
    ctx.fill(); ctx.stroke();
    // cockpit
    ctx.fillStyle = '#ffb347';
    ctx.beginPath(); ctx.arc(4, 0, 3.6, 0, TAU); ctx.fill();
    // wing accents
    ctx.strokeStyle = 'rgba(87,230,255,0.7)';
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(-2, 8); ctx.lineTo(6, 0); ctx.lineTo(-2, -8); ctx.stroke();
    ctx.restore();

    // dash cooldown arc
    if (p.dashCharges < p.maxDash) {
      ctx.save();
      ctx.strokeStyle = 'rgba(87,230,255,0.5)';
      ctx.lineWidth = 2;
      const frac = 1 - p.dashRecharge / 2.4;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r + 15, -Math.PI / 2, -Math.PI / 2 + TAU * clamp(frac, 0, 1));
      ctx.stroke();
      ctx.restore();
    }
  }

  drawParticles(ctx, game) {
    for (const pt of game.particles) {
      const a = clamp(pt.life / pt.max, 0, 1);
      ctx.globalAlpha = a;
      if (pt.glow) {
        ctx.shadowColor = pt.color;
        ctx.shadowBlur = 8;
      }
      ctx.fillStyle = pt.color;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, pt.size * (0.4 + a * 0.7), 0, TAU);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    ctx.shadowBlur = 0;
  }

  drawTelegraphs(ctx, game) {
    for (const t of game.telegraphs) {
      const k = t.t / t.life;
      ctx.save();
      if (t.type === 'laser') {
        const distLimit = rayDist(game.world, t.x, t.y, t.angle, t.len + 20);
        const len = Math.min(t.len, distLimit);
        t.clippedLen = len;
        ctx.strokeStyle = t.color;
        ctx.globalAlpha = 0.25 + k * 0.5;
        ctx.lineWidth = t.thick || 2;
        ctx.setLineDash([10, 8]);
        ctx.beginPath();
        ctx.moveTo(t.x, t.y);
        ctx.lineTo(t.x + Math.cos(t.angle) * len, t.y + Math.sin(t.angle) * len);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.globalAlpha = 0.9;
        ctx.beginPath();
        ctx.arc(t.x, t.y, 5, 0, TAU);
        ctx.fillStyle = t.color; ctx.fill();
      } else if (t.type === 'cone') {
        ctx.globalAlpha = 0.25 + k * 0.4;
        ctx.fillStyle = t.color;
        ctx.beginPath();
        ctx.moveTo(t.x, t.y);
        ctx.arc(t.x, t.y, t.len, t.angle - 0.3, t.angle + 0.3);
        ctx.closePath(); ctx.fill();
      } else if (t.type === 'emp') {
        ctx.globalAlpha = (1 - k) * 0.8;
        ctx.strokeStyle = '#9ff6ff';
        ctx.lineWidth = 4 * (1 - k) + 1;
        ctx.beginPath(); ctx.arc(t.x, t.y, t.r * (0.2 + k * 0.9), 0, TAU); ctx.stroke();
        ctx.globalAlpha = (1 - k) * 0.16;
        ctx.fillStyle = '#9ff6ff';
        ctx.beginPath(); ctx.arc(t.x, t.y, t.r * (0.2 + k * 0.9), 0, TAU); ctx.fill();
      } else if (t.type === 'explode') {
        ctx.globalAlpha = (1 - k) * 0.6;
        ctx.strokeStyle = '#ffd98a';
        ctx.lineWidth = 3 * (1 - k) + 1;
        ctx.beginPath(); ctx.arc(t.x, t.y, t.r * (0.3 + k), 0, TAU); ctx.stroke();
      }
      ctx.restore();
    }
    // boss beam
    const b = game.boss;
    if (b && !b.dead && b.beamT > 0) {
      ctx.save();
      const bx = b.x + Math.cos(b.beamAngle) * 700;
      const by = b.y + Math.sin(b.beamAngle) * 700;
      const grad = ctx.createLinearGradient(b.x, b.y, bx, by);
      grad.addColorStop(0, 'rgba(255,200,255,0.9)');
      grad.addColorStop(1, 'rgba(180,139,255,0)');
      ctx.strokeStyle = grad;
      ctx.lineWidth = 16;
      ctx.shadowColor = '#c9a6ff'; ctx.shadowBlur = 22;
      ctx.beginPath(); ctx.moveTo(b.x, b.y); ctx.lineTo(bx, by); ctx.stroke();
      ctx.lineWidth = 5;
      ctx.strokeStyle = 'rgba(255,255,255,0.85)';
      ctx.stroke();
      ctx.restore();
    } else if (b && !b.dead && b.telegraph > 0) {
      ctx.save();
      ctx.globalAlpha = 0.3 + Math.sin(this.time * 25) * 0.2;
      ctx.strokeStyle = '#ff8bc4';
      ctx.lineWidth = 3;
      ctx.setLineDash([16, 10]);
      ctx.beginPath();
      ctx.moveTo(b.x, b.y);
      ctx.lineTo(b.x + Math.cos(b.beamAngle) * 700, b.y + Math.sin(b.beamAngle) * 700);
      ctx.stroke();
      ctx.restore();
    }
  }

  drawTexts(ctx, game) {
    ctx.save();
    ctx.textAlign = 'center';
    ctx.font = "700 13px \'Exo 2\', monospace";
    for (const t of game.texts) {
      ctx.globalAlpha = clamp(t.life / t.max, 0, 1);
      ctx.fillStyle = t.color || '#ffd98a';
      ctx.fillText(t.text, t.x, t.y);
    }
    ctx.restore();
  }

  drawLighting(ctx, game, cam) {
    const p = game.player;
    if (!p) return;
    const w = this.w, h = this.h;
    const vw = this.vision.width, vh = this.vision.height;
    const g = this.visionCtx;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, vw, vh);
    g.fillStyle = 'rgba(2,4,9,0.54)';
    g.fillRect(0, 0, vw, vh);
    g.globalCompositeOperation = 'destination-out';
    const scale = vw / w;
    const px = (p.x - cam.x + 0) * cam.zoom * scale + vw / 2 - cam.x * 0;
    // recompute with shake-free camera (approximation is fine)
    const cs = this.canvas.width / this.dpr;
    const sx = (p.x - game.camera.x) * cam.zoom * scale + vw / 2;
    const sy = (p.y - game.camera.y) * cam.zoom * scale + vh / 2;
    const R = 900;
    const rays = 128;
    g.beginPath();
    g.moveTo(sx, sy);
    for (let i = 0; i <= rays; i++) {
      const a = (TAU / rays) * i;
      const d = rayDist(game.world, p.x, p.y, a, R);
      g.lineTo(sx + Math.cos(a) * d * cam.zoom * scale, sy + Math.sin(a) * d * cam.zoom * scale);
    }
    g.closePath();
    g.fillStyle = 'rgba(0,0,0,1)';
    g.fill();
    // soft near glow
    const grad = g.createRadialGradient(sx, sy, 20 * cam.zoom * scale, sx, sy, 340 * cam.zoom * scale);
    grad.addColorStop(0, 'rgba(0,0,0,0.85)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grad;
    g.beginPath(); g.arc(sx, sy, 340 * cam.zoom * scale, 0, TAU); g.fill();
    g.globalCompositeOperation = 'source-over';

    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(this.vision, 0, 0, vw, vh, 0, 0, w, h);
    ctx.restore();

    // zone ambience tint near power / security
    const zone = game.currentZone();
    if (zone && zone.id === 'security') {
      ctx.save();
      ctx.globalCompositeOperation = 'overlay';
      ctx.fillStyle = 'rgba(120,20,50,0.10)';
      ctx.fillRect(0, 0, w, h);
      ctx.restore();
    }
  }

  drawScreenFx(ctx, game) {
    const w = this.w, h = this.h;
    // vignette
    const grad = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.32, w / 2, h / 2, Math.max(w, h) * 0.72);
    grad.addColorStop(0, 'rgba(0,0,0,0)');
    grad.addColorStop(1, 'rgba(0,0,0,0.5)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
    if (game.player && game.player.hitFlash > 0) {
      ctx.fillStyle = `rgba(255,60,80,${game.player.hitFlash * 0.55})`;
      ctx.fillRect(0, 0, w, h);
    }
    // low hull pulse
    const p = game.player;
    if (p && p.alive && p.hull / p.hullMax < 0.3) {
      const a = 0.08 + Math.sin(this.time * 5) * 0.04;
      ctx.fillStyle = `rgba(255,40,70,${a})`;
      ctx.fillRect(0, 0, w, h);
    }
  }

  drawCrosshair(ctx, game, cam) {
    if (game.input.isTouch) return;
    const m = game.input.mouse;
    if (!m.active) return;
    const cx = m.x;
    const cy = m.y;
    ctx.save();
    ctx.strokeStyle = 'rgba(143,243,255,0.65)';
    ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.arc(cx, cy, 9, 0, TAU); ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(cx - 15, cy); ctx.lineTo(cx - 5, cy);
    ctx.moveTo(cx + 5, cy); ctx.lineTo(cx + 15, cy);
    ctx.moveTo(cx, cy - 15); ctx.lineTo(cx, cy - 5);
    ctx.moveTo(cx, cy + 5); ctx.lineTo(cx, cy + 15);
    ctx.stroke();
    ctx.fillStyle = 'rgba(143,243,255,0.8)';
    ctx.fillRect(cx - 1, cy - 1, 2, 2);
    ctx.restore();
  }

  drawMinimap(canvas, game) {
    const ctx = canvas.getContext('2d');
    const w = canvas.width, h = canvas.height;
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = '#050a12';
    ctx.fillRect(0, 0, w, h);
    const world = game.world;
    if (!world) return;
    const s = Math.min(w / world.cols, h / world.rows);
    const ox = (w - world.cols * s) / 2;
    const oy = (h - world.rows * s) / 2;
    for (let y = 0; y < world.rows; y++) {
      for (let x = 0; x < world.cols; x++) {
        const i = y * world.cols + x;
        if (!world.explored[i]) continue;
        const solid = world.solid[i];
        if (solid) { ctx.fillStyle = '#243748'; }
        else {
          const zid = world.zone[i];
          const zn = Object.keys(ZONES).find((k) => world.zoneId[k] === zid) || 'outer';
          const rgb = ZONE_RGB[zn];
          ctx.fillStyle = `rgb(${rgb[0] + 30},${rgb[1] + 34},${rgb[2] + 38})`;
        }
        ctx.fillRect(ox + x * s, oy + y * s, Math.ceil(s), Math.ceil(s));
      }
    }
    // discovered crates
    for (const c of world.crates) {
      if (c.searched) continue;
      const cx = Math.floor(c.x / world.tile), cy = Math.floor(c.y / world.tile);
      if (!world.explored[cy * world.cols + cx]) continue;
      if (dist(c.x, c.y, game.player.x, game.player.y) > 480) continue;
      ctx.fillStyle = c.special ? '#ff6fb5' : '#ffb347';
      ctx.fillRect(ox + (c.x / world.tile) * s - 1.5, oy + (c.y / world.tile) * s - 1.5, 3, 3);
    }
    // objective markers
    if (game.mission.objective.id === 'sabotage') {
      for (const g of world.generators) {
        const cx = Math.floor(g.x / world.tile), cy = Math.floor(g.y / world.tile);
        if (!world.explored[cy * world.cols + cx]) continue;
        ctx.fillStyle = g.destroyed ? '#4c5a60' : '#ff7a45';
        ctx.fillRect(ox + (g.x / world.tile) * s - 2, oy + (g.y / world.tile) * s - 2, 4, 4);
      }
    } else if (game.mission.objective.id === 'scan') {
      for (const sp of world.scanPoints) {
        const cx = Math.floor(sp.x / world.tile), cy = Math.floor(sp.y / world.tile);
        if (!world.explored[cy * world.cols + cx]) continue;
        ctx.fillStyle = sp.scanned ? '#4c5a60' : '#8fe9ff';
        ctx.beginPath(); ctx.arc(ox + (sp.x / world.tile) * s, oy + (sp.y / world.tile) * s, 2.4, 0, TAU); ctx.fill();
      }
    }
    // exits
    for (const ex of world.exits) {
      if (!ex.discovered) continue;
      const col = ex.id === 'B' ? '#b48bff' : '#57f2a8';
      ctx.fillStyle = col;
      ctx.shadowColor = col; ctx.shadowBlur = 8;
      const xx = ox + (ex.x / world.tile) * s, yy = oy + (ex.y / world.tile) * s;
      ctx.beginPath(); ctx.arc(xx, yy, 4.4, 0, TAU); ctx.fill();
      ctx.shadowBlur = 0;
      ctx.fillStyle = '#04120c';
      ctx.font = "700 7px \'Exo 2\', monospace";
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(ex.id, xx, yy + 0.5);
    }
    // boss
    if (game.boss && !game.boss.dead) {
      const bx = ox + (game.boss.x / world.tile) * s, by = oy + (game.boss.y / world.tile) * s;
      ctx.strokeStyle = '#b48bff';
      ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.arc(bx, by, 5, 0, TAU); ctx.stroke();
    }
    // player
    const px = ox + (game.player.x / world.tile) * s;
    const py = oy + (game.player.y / world.tile) * s;
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(game.player.angle + Math.PI / 2);
    ctx.fillStyle = '#8ff3ff';
    ctx.shadowColor = '#57e6ff'; ctx.shadowBlur = 8;
    ctx.beginPath(); ctx.moveTo(0, -7); ctx.lineTo(5, 5); ctx.lineTo(0, 2.6); ctx.lineTo(-5, 5); ctx.closePath(); ctx.fill();
    ctx.restore();
    // frame
    ctx.strokeStyle = 'rgba(103,152,196,0.25)';
    ctx.strokeRect(0.5, 0.5, w - 1, h - 1);
  }
}

export function drawShipPreview(canvas, weaponId, time) {
  const ctx = canvas.getContext('2d');
  const w = canvas.width, h = canvas.height;
  ctx.clearRect(0, 0, w, h);
  const cx = w / 2, cy = h / 2;
  // holo rings
  ctx.save();
  ctx.translate(cx, cy);
  for (let i = 0; i < 3; i++) {
    ctx.strokeStyle = `rgba(87,230,255,${0.16 - i * 0.04})`;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.ellipse(0, 24, 90 + i * 26, 20 + i * 7, 0, 0, TAU);
    ctx.stroke();
  }
  ctx.restore();
  // ship
  ctx.save();
  ctx.translate(cx, cy + Math.sin(time * 1.2) * 4);
  ctx.rotate(-Math.PI / 2 + Math.sin(time * 0.4) * 0.08);
  const s = Math.min(w, h) / 150;
  ctx.scale(s, s);
  ctx.shadowColor = '#57e6ff'; ctx.shadowBlur = 26;
  const grad = ctx.createLinearGradient(-30, 0, 46, 0);
  grad.addColorStop(0, '#1d4a5c');
  grad.addColorStop(0.55, '#7fe9ff');
  grad.addColorStop(1, '#e8ffff');
  ctx.fillStyle = grad;
  ctx.strokeStyle = '#d9fdff';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(52, 0); ctx.lineTo(10, 24); ctx.lineTo(-24, 30); ctx.lineTo(-14, 10);
  ctx.lineTo(-32, 0); ctx.lineTo(-14, -10); ctx.lineTo(-24, -30); ctx.lineTo(10, -24);
  ctx.closePath();
  ctx.fill(); ctx.stroke();
  // weapon pods
  ctx.fillStyle = '#0d1b26';
  ctx.strokeStyle = weaponId === 'railgun' ? '#c9b3ff' : weaponId === 'shotgun' ? '#ffcf7a' : '#8fe9ff';
  const barrelLen = weaponId === 'railgun' ? 34 : weaponId === 'shotgun' ? 18 : 24;
  ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(18, 14); ctx.lineTo(18 + barrelLen, 14); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(18, -14); ctx.lineTo(18 + barrelLen, -14); ctx.stroke();
  ctx.fillStyle = '#ffb347';
  ctx.beginPath(); ctx.arc(12, 0, 6, 0, TAU); ctx.fill();
  ctx.restore();
}
