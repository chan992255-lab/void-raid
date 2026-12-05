import { KEYMAP } from './config.js';

export class Input {
  constructor(canvas) {
    this.canvas = canvas;
    this.keys = new Set();
    this.edges = { dash: 0, emp: 0, reload: 0, interact: 0, med: 0, pause: 0 };
    this.mouse = { x: 0, y: 0, down: false, active: false };
    this.stick = { x: 0, y: 0, active: false, id: null, cx: 0, cy: 0 };
    this.aimTouch = { active: false, id: null, angle: 0, dist: 0, x: 0, y: 0 };
    this.interactHeld = false;
    this.firing = false;
    this.isTouch = false;
    this.camera = { x: 0, y: 0, zoom: 1 };
    this.view = { w: 1, h: 1 };
    this.enabled = true;
    this.autoAimWanted = false;
    this.stickEl = null;
    this.knobEl = null;
    this.aimRingEl = null;
    this._bind();
  }

  setView(w, h) { this.view.w = w; this.view.h = h; }
  setCamera(cam) { this.camera = cam; }

  _bind() {
    window.addEventListener('keydown', (e) => {
      if (e.code === 'Tab') return;
      const tag = (e.target && e.target.tagName) || '';
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if (!this.keys.has(e.code)) {
        for (const [act, codes] of Object.entries(KEYMAP)) {
          if (codes.includes(e.code)) {
            if (this.edges[act] != null) this.edges[act]++;
          }
        }
      }
      this.keys.add(e.code);
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.clearAll());

    // mouse
    this.canvas.addEventListener('mousemove', (e) => {
      this.mouse.x = e.clientX; this.mouse.y = e.clientY;
      this.mouse.active = true;
    });
    this.canvas.addEventListener('mousedown', (e) => {
      if (e.button === 0) { this.mouse.down = true; this.mouse.x = e.clientX; this.mouse.y = e.clientY; }
    });
    window.addEventListener('mouseup', (e) => { if (e.button === 0) this.mouse.down = false; });
    this.canvas.addEventListener('contextmenu', (e) => e.preventDefault());

    // touch zones
    const stickZone = document.getElementById('stickZone');
    const aimZone = document.getElementById('aimZone');
    this.stickEl = document.querySelector('.stick-base');
    this.knobEl = document.getElementById('stickKnob');
    this.aimRingEl = document.getElementById('aimRing');

    if (stickZone) {
      stickZone.addEventListener('pointerdown', (e) => {
        if (e.pointerType === 'mouse') return;
        e.preventDefault();
        this.isTouch = true;
        this.stick.active = true;
        this.stick.id = e.pointerId;
        this.stick.cx = e.clientX; this.stick.cy = e.clientY;
        this.stick.x = 0; this.stick.y = 0;
        try { stickZone.setPointerCapture(e.pointerId); } catch (_) {}
        this._placeStick(e.clientX, e.clientY);
      });
      stickZone.addEventListener('pointermove', (e) => {
        if (!this.stick.active || e.pointerId !== this.stick.id) return;
        e.preventDefault();
        const dx = e.clientX - this.stick.cx;
        const dy = e.clientY - this.stick.cy;
        const max = 62;
        const len = Math.hypot(dx, dy) || 1;
        const k = Math.min(1, len / max);
        this.stick.x = (dx / len) * k;
        this.stick.y = (dy / len) * k;
        this._moveKnob((dx / len) * k * max, (dy / len) * k * max);
      });
      const endStick = (e) => {
        if (!this.stick.active || (e && e.pointerId !== this.stick.id)) return;
        this.stick.active = false; this.stick.id = null;
        this.stick.x = 0; this.stick.y = 0;
        this._moveKnob(0, 0);
      };
      stickZone.addEventListener('pointerup', endStick);
      stickZone.addEventListener('pointercancel', endStick);
      stickZone.addEventListener('lostpointercapture', endStick);
    }

    if (aimZone) {
      aimZone.addEventListener('pointerdown', (e) => {
        if (e.pointerType === 'mouse') return;
        e.preventDefault();
        this.isTouch = true;
        this.aimTouch.active = true;
        this.aimTouch.id = e.pointerId;
        this.aimTouch.sx = e.clientX; this.aimTouch.sy = e.clientY;
        this.aimTouch.x = e.clientX; this.aimTouch.y = e.clientY;
        this.aimTouch.dist = 0;
        this.firing = true;
        try { aimZone.setPointerCapture(e.pointerId); } catch (_) {}
        this._showAimRing(e.clientX, e.clientY);
      });
      aimZone.addEventListener('pointermove', (e) => {
        if (!this.aimTouch.active || e.pointerId !== this.aimTouch.id) return;
        e.preventDefault();
        this.aimTouch.x = e.clientX; this.aimTouch.y = e.clientY;
        const dx = e.clientX - this.aimTouch.sx;
        const dy = e.clientY - this.aimTouch.sy;
        const d = Math.hypot(dx, dy);
        this.aimTouch.dist = d;
        if (d > 6) this.aimTouch.angle = Math.atan2(dy, dx);
        this._showAimRing(e.clientX, e.clientY);
      });
      const endAim = (e) => {
        if (!this.aimTouch.active || (e && e.pointerId !== this.aimTouch.id)) return;
        this.aimTouch.active = false; this.aimTouch.id = null;
        this.firing = false;
        if (this.aimRingEl) this.aimRingEl.style.opacity = '0';
      };
      aimZone.addEventListener('pointerup', endAim);
      aimZone.addEventListener('pointercancel', endAim);
      aimZone.addEventListener('lostpointercapture', endAim);
    }

    // HUD buttons
    this._bindButton('btnDash', 'dash');
    this._bindButton('btnEmp', 'emp');
    this._bindButton('btnReload', 'reload');
    this._bindButton('btnMed', 'med');
    const btnInteract = document.getElementById('btnInteract');
    if (btnInteract) {
      const down = (e) => { e.preventDefault(); this.interactHeld = true; btnInteract.classList.add('down'); };
      const up = (e) => { e.preventDefault(); this.interactHeld = false; btnInteract.classList.remove('down'); };
      btnInteract.addEventListener('pointerdown', down);
      btnInteract.addEventListener('pointerup', up);
      btnInteract.addEventListener('pointercancel', up);
      btnInteract.addEventListener('pointerleave', up);
    }
  }

  _bindButton(id, action) {
    const el = document.getElementById(id);
    if (!el) return;
    el.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this.isTouch = true;
      this.edges[action]++;
      el.classList.add('down');
    });
    const up = (e) => { e.preventDefault(); el.classList.remove('down'); };
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    el.addEventListener('pointerleave', up);
  }

  _placeStick(x, y) {
    if (!this.stickEl) return;
    const zone = document.getElementById('stickZone');
    if (!zone) return;
    const r = zone.getBoundingClientRect();
    this.stickEl.style.left = `${x - r.left}px`;
    this.stickEl.style.bottom = `${r.bottom - y - 66}px`;
    this._moveKnob(0, 0);
  }

  _moveKnob(dx, dy) {
    if (!this.knobEl) return;
    this.knobEl.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`;
  }

  _showAimRing(x, y) {
    if (!this.aimRingEl) return;
    this.aimRingEl.style.opacity = '0.55';
    this.aimRingEl.style.left = `${x}px`;
    this.aimRingEl.style.top = `${y}px`;
  }

  clearAll() {
    this.keys.clear();
    this.mouse.down = false;
    this.firing = false;
    this.interactHeld = false;
    this.stick.active = false;
    this.stick.x = this.stick.y = 0;
    this.aimTouch.active = false;
    this._moveKnob(0, 0);
    if (this.aimRingEl) this.aimRingEl.style.opacity = '0';
  }

  consume(action) {
    if (this.edges[action] > 0) { this.edges[action] = 0; return true; }
    return false;
  }

  keyDown(action) {
    const codes = KEYMAP[action] || [];
    return codes.some((c) => this.keys.has(c));
  }

  getMove() {
    let x = 0, y = 0;
    if (this.keyDown('left')) x -= 1;
    if (this.keyDown('right')) x += 1;
    if (this.keyDown('up')) y -= 1;
    if (this.keyDown('down')) y += 1;
    if (this.stick.active) { x += this.stick.x; y += this.stick.y; }
    const len = Math.hypot(x, y);
    if (len > 1) { x /= len; y /= len; }
    return { x, y, len: Math.min(1, len) };
  }

  screenToWorld(sx, sy) {
    const cam = this.camera;
    return {
      x: cam.x + (sx - this.view.w / 2) / cam.zoom,
      y: cam.y + (sy - this.view.h / 2) / cam.zoom,
    };
  }

  // angle toward the mouse (PC); null if no pointer aim available
  mouseAimAngle(px, py) {
    if (!this.mouse.active) return null;
    const p = this.screenToWorld(this.mouse.x, this.mouse.y);
    return Math.atan2(p.y - py, p.x - px);
  }

  aimInputActive() {
    return this.isTouch ? this.aimTouch.active && this.aimTouch.dist > 10 : false;
  }
}
