import { WEAPONS, MODULES, MATERIALS, LOOT, UPGRADES, SETTINGS_DEFAULT, CARGO_SLOTS, SHIP } from './config.js';

const KEY = 'voidraid.save.v1';

function baseSave() {
  return {
    version: 1,
    credits: 0,
    materials: { alloy: 0, circuit: 0, cell: 0 },
    warehouse: [], // [{ id, qty }]
    modules: ['none'], // unlocked module ids
    equipped: { weapon: 'autocannon', module: 'none' },
    upgrades: { armor: 0, engine: 0, bay: 0 },
    settings: { ...SETTINGS_DEFAULT },
    stats: { runs: 0, escapes: 0, deaths: 0, kills: 0, bestHaul: 0, totalCredits: 0, fastestEscape: 0 },
    tutorialDone: false,
    firstRunDone: false,
  };
}

function normalize(raw) {
  const base = baseSave();
  if (!raw || typeof raw !== 'object') return base;
  const s = { ...base, ...raw };
  s.materials = { ...base.materials, ...(raw.materials || {}) };
  s.settings = { ...base.settings, ...(raw.settings || {}) };
  s.stats = { ...base.stats, ...(raw.stats || {}) };
  s.upgrades = { ...base.upgrades, ...(raw.upgrades || {}) };
  s.equipped = { ...base.equipped, ...(raw.equipped || {}) };
  if (!WEAPONS[s.equipped.weapon]) s.equipped.weapon = 'autocannon';
  if (!MODULES[s.equipped.module]) s.equipped.module = 'none';
  s.modules = Array.isArray(raw.modules) ? raw.modules.filter((m) => MODULES[m]) : ['none'];
  if (!s.modules.includes('none')) s.modules.push('none');
  if (!Array.isArray(s.warehouse)) s.warehouse = [];
  s.warehouse = s.warehouse.filter((it) => it && LOOT[it.id] && it.qty > 0);
  return s;
}

export class Save {
  constructor() {
    this.data = baseSave();
    this.load();
    this.listeners = new Set();
  }

  load() {
    try {
      const raw = localStorage.getItem(KEY);
      this.data = normalize(raw ? JSON.parse(raw) : null);
    } catch (e) {
      this.data = baseSave();
    }
    return this.data;
  }

  write() {
    try {
      localStorage.setItem(KEY, JSON.stringify(this.data));
    } catch (e) {
      console.warn('save failed', e);
    }
    this.listeners.forEach((fn) => fn(this.data));
  }

  onChange(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }

  reset() {
    this.data = baseSave();
    this.write();
  }

  // ---- derived ----
  hullMax() {
    return SHIP.hull + this.data.upgrades.armor * 20 + (this.data.equipped.module === 'plating' ? 30 : 0);
  }

  cargoSlots() {
    return CARGO_SLOTS + this.data.upgrades.bay * 2 + (this.data.equipped.module === 'cargo' ? 3 : 0);
  }

  dashCharges() {
    return SHIP.dashCharges + this.data.upgrades.engine;
  }

  weaponStats() {
    const w = WEAPONS[this.data.equipped.weapon] || WEAPONS.autocannon;
    const mod = this.data.equipped.module;
    const out = { ...w };
    if (mod === 'coolant') out.interval *= 0.88;
    if (mod === 'optics') { out.range *= 1.2; out.spread *= 0.82; out.speed *= 1.06; }
    return out;
  }

  // ---- economy ----
  addMaterials(mat) {
    for (const k of Object.keys(mat)) {
      if (this.data.materials[k] == null) this.data.materials[k] = 0;
      this.data.materials[k] += mat[k];
    }
    this.write();
  }

  addCredits(n) {
    this.data.credits += n;
    this.data.stats.totalCredits += n;
    this.write();
  }

  addWarehouse(items) {
    // items: [{ id, qty }]
    for (const it of items) {
      const found = this.data.warehouse.find((x) => x.id === it.id);
      if (found) found.qty += it.qty;
      else this.data.warehouse.push({ id: it.id, qty: it.qty });
    }
    this.write();
  }

  sellWarehouseItem(id, qty = 1) {
    const it = this.data.warehouse.find((x) => x.id === id);
    const def = LOOT[id];
    if (!it || !def) return 0;
    const n = Math.min(qty, it.qty);
    it.qty -= n;
    if (it.qty <= 0) this.data.warehouse = this.data.warehouse.filter((x) => x !== it);
    const credits = def.value * n;
    this.addCredits(credits);
    return credits;
  }

  sellAll() {
    let sum = 0;
    for (const it of [...this.data.warehouse]) {
      if (LOOT[it.id] && LOOT[it.id].value > 0) sum += this.sellWarehouseItem(it.id, it.qty);
    }
    return sum;
  }

  canAfford(cost) {
    if (!cost) return true;
    for (const k of Object.keys(cost)) {
      if ((this.data.materials[k] || 0) < cost[k]) return false;
    }
    return true;
  }

  spend(cost) {
    if (!this.canAfford(cost)) return false;
    for (const k of Object.keys(cost)) this.data.materials[k] -= cost[k];
    this.write();
    return true;
  }

  unlockModule(id) {
    if (!MODULES[id] || this.data.modules.includes(id)) return false;
    const mod = MODULES[id];
    if (mod.cost) {
      if (!this.spend(mod.cost)) return false;
    }
    this.data.modules.push(id);
    this.write();
    return true;
  }

  hasModule(id) { return this.data.modules.includes(id); }

  upgradeCost(id) {
    const u = UPGRADES[id];
    const lvl = this.data.upgrades[id] || 0;
    if (!u || lvl >= u.levels.length) return null;
    return u.levels[lvl];
  }

  buyUpgrade(id) {
    const cost = this.upgradeCost(id);
    if (!cost || !this.spend(cost)) return false;
    this.data.upgrades[id] = (this.data.upgrades[id] || 0) + 1;
    this.write();
    return true;
  }

  equipWeapon(id) {
    if (!WEAPONS[id]) return;
    this.data.equipped.weapon = id;
    this.write();
  }

  equipModule(id) {
    if (!this.hasModule(id)) return;
    this.data.equipped.module = id;
    this.write();
  }

  // ---- mission results ----
  recordRun({ escaped, kills, haulValue, seconds }) {
    const st = this.data.stats;
    st.runs += 1;
    st.kills += kills || 0;
    if (escaped) {
      st.escapes += 1;
      st.bestHaul = Math.max(st.bestHaul, haulValue || 0);
      if (!st.fastestEscape || seconds < st.fastestEscape) st.fastestEscape = Math.floor(seconds);
    } else {
      st.deaths += 1;
    }
    this.data.firstRunDone = true;
    this.write();
  }

  setSetting(key, value) {
    this.data.settings[key] = value;
    this.write();
  }
}

export { MATERIALS };
