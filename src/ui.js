import { WEAPONS, MODULES, MATERIALS, LOOT, OBJECTIVES, UPGRADES, EXITS, ZONES, ENEMIES, SHIP } from './config.js';
import { formatTime, pick, clamp } from './geom.js';
import { drawShipPreview } from './render.js';

const $ = (id) => document.getElementById(id);

export class UI {
  constructor({ save, audio, input, game }) {
    this.save = save;
    this.audio = audio;
    this.input = input;
    this.game = game;
    this.screen = $('screen');
    this.hud = $('hud');
    this.touchLayer = $('touchLayer');
    this.current = null;
    this.objectivePreview = null;
    this.minimapT = 0;
    this.toastT = null;
    this.attachGameHooks();
    this.bindGlobal();
    this.shipAnim = null;
    this.shipCanvas = null;
    this.shipTime = 0;
  }

  attachGameHooks() {
    this.game.hooks.toast = (t, k) => this.toast(t, k);
    this.game.hooks.log = (t, k) => this.log(t, k);
    this.game.hooks.onEnd = (r) => this.showResult(r);
    this.game.hooks.onPause = (paused) => this.onPause(paused);
    this.game.hooks.onCargoFull = (id, qty, g) => this.openCargoFull(id, qty, g);
    this.game.hooks.tutorial = (text) => this.showTutorialCard(text);
  }

  bindGlobal() {
    window.addEventListener('resize', () => this.resize());
    $('pauseBtn').onclick = () => {
      if (this.game.state === 'playing') { this.audio.play('ui'); this.game.pause(); }
    };
    this.resize();
  }

  resize() {
    const w = window.innerWidth, h = window.innerHeight;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    this.game.renderer.resize(w, h, dpr);
    this.input.setView(w, h);
  }

  // ================= screens =================
  clearScreen() {
    this.screen.innerHTML = '';
    this.screen.style.pointerEvents = 'auto';
  }

  hideScreens() {
    this.screen.innerHTML = '';
    this.screen.style.pointerEvents = 'none';
  }

  showHangar() {
    this.current = 'hangar';
    document.body.classList.remove('touch-mode');
    this.audio.stopBgm();
    const d = this.save.data;
    const eq = d.equipped;
    const w = WEAPONS[eq.weapon];
    const mod = MODULES[eq.module];
    const hullMax = this.save.hullMax();
    const slots = this.save.cargoSlots();
    const dashes = this.save.dashCharges();
    const ws = this.save.weaponStats();

    this.clearScreen();
    const el = document.createElement('div');
    el.className = 'screen hangar fade-in';
    el.innerHTML = `
      <div class="hangar-inner">
        <div class="hangar-head">
          <div class="brand">
            <svg class="brand-mark" viewBox="0 0 64 64"><path d="M32 6 58 50 32 40 6 50Z" fill="none" stroke="#57e6ff" stroke-width="2.5"/><path d="M32 20v14" stroke="#ffb347" stroke-width="3"/><circle cx="32" cy="38" r="3.4" fill="#ffb347"/></svg>
            <div>
              <h1>VOID <em>RAID</em></h1>
              <p>우주 잔해 지대 · 회수 작전</p>
            </div>
          </div>
          <div class="res-row">
            <div class="res cred"><b>${d.credits.toLocaleString()}</b><span>CREDITS</span></div>
            <div class="res"><b>${d.materials.alloy || 0}</b><span>합금</span></div>
            <div class="res"><b>${d.materials.circuit || 0}</b><span>회로</span></div>
            <div class="res"><b>${d.materials.cell || 0}</b><span>에너지</span></div>
          </div>
        </div>

        <div class="hangar-grid">
          <div class="panel">
            <div class="panel-head"><h2>함선 / VANGUARD-01</h2><span class="hint">기본 회수선</span></div>
            <div class="panel-body">
              <div class="ship-view">
                <canvas id="shipCanvas" width="560" height="300"></canvas>
                <div class="ship-tag">RECOVERY FRIGATE</div>
                <div class="ship-meta">HULL <b>${hullMax}</b><br>SLOTS <b>${slots}</b> · DASH <b>${dashes}</b></div>
              </div>
              <div class="stat-grid">
                <div class="stat"><span>내구도</span><b>${hullMax}</b></div>
                <div class="stat"><span>화물 슬롯</span><b>${slots}</b></div>
                <div class="stat"><span>대시 충전</span><b>${dashes}회</b></div>
                <div class="stat"><span>이동 속도</span><b>${SHIP.maxSpeed}</b></div>
                <div class="stat"><span>장착 무기</span><b>${w.name}</b></div>
                <div class="stat"><span>개조 모듈</span><b>${mod.name}</b></div>
              </div>
            </div>
          </div>

          <div class="panel">
            <div class="panel-head"><h2>무기 선택</h2><span class="hint">탄약 무제한 · 탄창/재장전</span></div>
            <div class="panel-body">
              <div class="weapon-list">
                ${Object.values(WEAPONS).map((wp) => {
                  const stats = eq.weapon === wp.id ? ws : wp;
                  const dps = (wp.damage * wp.pellets / wp.interval).toFixed(0);
                  return `
                  <button class="weapon-opt ${eq.weapon === wp.id ? 'on' : ''}" data-weapon="${wp.id}">
                    <div class="wicon">${wp.icon}</div>
                    <div>
                      <div class="wname">${wp.name}</div>
                      <div class="wdesc">${wp.desc}</div>
                      <div class="bar-mini"><i style="width:${clamp(dps / 12, 8, 100)}%"></i></div>
                    </div>
                    <div class="wstat">피해 <b>${wp.damage * wp.pellets}</b><br>탄창 <b>${wp.mag}</b><br>DPS <b>${dps}</b></div>
                  </button>`;
                }).join('')}
              </div>
            </div>
          </div>

          <div class="panel">
            <div class="panel-head"><h2>개조 모듈</h2><span class="hint">재료로 제작 · 1개 장착</span></div>
            <div class="panel-body">
              <div class="module-grid">
                ${Object.values(MODULES).map((m) => {
                  const owned = this.save.hasModule(m.id);
                  const on = eq.module === m.id;
                  const cost = m.cost ? Object.entries(m.cost).map(([k, v]) => `${MATERIALS[k].name} ${v}`).join(' · ') : '';
                  return `
                  <button class="module-opt ${on ? 'on' : ''} ${owned ? '' : 'locked'}" data-module="${m.id}">
                    ${on ? '<span class="tag eq">장착</span>' : owned ? '<span class="tag">보유</span>' : '<span class="tag">잠김</span>'}
                    <div class="mname">${m.name}</div>
                    <div class="mdesc">${m.desc}</div>
                    ${owned ? '' : `<div class="mcost">${cost}</div>`}
                  </button>`;
                }).join('')}
              </div>
              <div class="tip" style="margin-top:9px">모듈 캐시를 탈출시키면 무작위 모듈이 해금됩니다. 재료는 탈출 시 창고에 보관됩니다.</div>
            </div>
          </div>

          <div class="panel">
            <div class="panel-head"><h2>함선 개량</h2><span class="hint">영구 강화</span></div>
            <div class="panel-body">
              <div class="upgrade-list">
                ${Object.values(UPGRADES).map((u) => {
                  const lvl = d.upgrades[u.id] || 0;
                  const cost = this.save.upgradeCost(u.id);
                  const costText = cost ? Object.entries(cost).map(([k, v]) => `${MATERIALS[k].name} ${v}`).join(' · ') : '최대';
                  return `
                  <div class="upgrade-row">
                    <div class="lvl">${u.levels.map((_, i) => `<i class="${i < lvl ? 'on' : ''}"></i>`).join('')}</div>
                    <div class="info"><div class="t">${u.name}</div><div class="d">${u.desc} · ${costText}</div></div>
                    <button class="btn-mini buy" data-upgrade="${u.id}" ${cost ? '' : 'disabled'}>${cost ? `개량 ${lvl + 1}단계` : '완료'}</button>
                  </div>`;
                }).join('')}
              </div>
            </div>
          </div>

          <div class="panel" style="grid-column:1/-1">
            <div class="panel-head"><h2>창고</h2><span class="hint">탈출한 전리품 · 판매</span></div>
            <div class="panel-body">
              <div class="warehouse" id="warehouseList">${this.warehouseHtml()}</div>
            </div>
          </div>
        </div>

        <div class="tip" style="margin-top:14px;color:#5e7288">
          통계 · 출격 ${d.stats.runs}회 · 탈출 ${d.stats.escapes}회 · 격파 ${d.stats.kills} · 최고 전리품 ${d.stats.bestHaul.toLocaleString()} cr
        </div>
      </div>

      <div class="mission-bar">
        <div class="mission-inner">
          <div class="mission-info">
            <div class="k">작전 지역</div>
            <div class="v">폐기 정거장 K-07 · 5개 구역 · 탈출 지점 2곳</div>
          </div>
          <button class="btn-ghost" id="btnSettings">설정</button>
          <button class="btn-primary" id="btnDeploy">출격 준비</button>
        </div>
      </div>
    `;
    this.screen.appendChild(el);

    this.screen.querySelectorAll('[data-weapon]').forEach((b) => {
      b.onclick = () => { this.save.equipWeapon(b.dataset.weapon); this.audio.play('ui'); this.refreshHangar(); };
    });
    this.screen.querySelectorAll('[data-module]').forEach((b) => {
      b.onclick = () => {
        const id = b.dataset.module;
        if (this.save.hasModule(id)) { this.save.equipModule(id); this.audio.play('ui'); }
        else {
          const mod = MODULES[id];
          if (this.save.canAfford(mod.cost)) {
            this.save.unlockModule(id);
            this.save.equipModule(id);
            this.audio.play('buy');
            this.toast(`${mod.name} 제작 완료`, 'hi');
          } else {
            this.audio.play('deny');
            this.toast('재료가 부족합니다', 'bad');
          }
        }
        this.refreshHangar();
      };
    });
    this.screen.querySelectorAll('[data-upgrade]').forEach((b) => {
      b.onclick = () => {
        const id = b.dataset.upgrade;
        if (this.save.buyUpgrade(id)) { this.audio.play('buy'); this.toast(`${UPGRADES[id].name} 개량 완료`, 'hi'); }
        else { this.audio.play('deny'); this.toast('재료가 부족합니다', 'bad'); }
        this.refreshHangar();
      };
    });
    const sellAll = $('sellAllBtn');
    if (sellAll) sellAll.onclick = () => {
      const sum = this.save.sellAll();
      if (sum > 0) { this.audio.play('buy'); this.toast(`전리품 판매 · +${sum.toLocaleString()} cr`, 'hi'); }
      this.refreshHangar();
    };
    this.screen.querySelectorAll('[data-sell]').forEach((b) => {
      b.onclick = () => {
        const id = b.dataset.sell;
        const n = Number(b.dataset.qty || 1);
        const got = this.save.sellWarehouseItem(id, n);
        if (got > 0) { this.audio.play('buy'); this.toast(`+${got.toLocaleString()} cr`, 'hi'); }
        this.refreshHangar();
      };
    });
    this.screen.querySelectorAll('[data-open-cache]').forEach((b) => {
      b.onclick = () => {
        const locked = Object.values(MODULES).filter((m) => m.id !== 'none' && !this.save.hasModule(m.id));
        if (!locked.length) { this.toast('모든 모듈을 보유 중입니다 — 캐시를 판매하세요'); return; }
        const mod = locked[Math.floor(Math.random() * locked.length)];
        if (!this.save.hasModule(mod.id)) this.save.data.modules.push(mod.id);
        const it = this.save.data.warehouse.find((x) => x.id === 'modulecache');
        if (it) { it.qty -= 1; if (it.qty <= 0) this.save.data.warehouse = this.save.data.warehouse.filter((x) => x !== it); }
        this.save.write();
        this.audio.play('buy');
        this.toast(`개조 모듈 해금 · ${mod.name}`, 'hi');
        this.refreshHangar();
      };
    });
    $('btnDeploy').onclick = () => { this.audio.resume(); this.audio.play('uiBig'); this.showBriefing(); };
    $('btnSettings').onclick = () => this.showSettings();

    this.startShipPreview();
  }

  startShipPreview() {
    this.stopShipPreview();
    this.shipCanvas = $('shipCanvas');
    if (!this.shipCanvas) return;
    const loop = () => {
      if (!document.body.contains(this.shipCanvas)) { this.shipAnim = null; return; }
      this.shipTime += 0.016;
      drawShipPreview(this.shipCanvas, this.save.data.equipped.weapon, this.shipTime);
      this.shipAnim = requestAnimationFrame(loop);
    };
    this.shipAnim = requestAnimationFrame(loop);
  }

  stopShipPreview() {
    if (this.shipAnim) cancelAnimationFrame(this.shipAnim);
    this.shipAnim = null;
  }

  warehouseHtml() {
    const wh = this.save.data.warehouse;
    if (!wh.length) return `<div class="empty">창고가 비어 있습니다. 작전에서 전리품을 확보해 탈출하세요.</div>`;
    const rows = wh.map((it) => {
      const def = LOOT[it.id];
      const total = def.value * it.qty;
      const action = def.kind === 'module'
        ? `<button class="btn-mini buy" data-open-cache="${it.id}">개봉</button>`
        : `<button class="btn-mini" data-sell="${it.id}" data-qty="${it.qty}" ${def.value ? '' : 'disabled'}>판매</button>`;
      return `<div class="wh-row">
        <span class="nm" style="color:${def.color}">${def.name}</span>
        <span class="qty">x${it.qty}</span>
        <span class="val">${total.toLocaleString()} cr</span>
        ${action}
      </div>`;
    }).join('');
    const total = wh.reduce((s, it) => s + (LOOT[it.id]?.value || 0) * it.qty, 0);
    return rows + `<div class="wh-row" style="border:0;margin-top:4px">
      <span class="nm" style="color:#8399b3">총 예상 가치</span>
      <span class="val">${total.toLocaleString()} cr</span>
      <button class="btn-mini buy" id="sellAllBtn" ${total ? '' : 'disabled'}>전체 판매</button>
    </div>`;
  }

  refreshHangar() {
    if (this.current !== 'hangar') return;
    const scroll = this.screen.querySelector('.screen')?.scrollTop || 0;
    this.showHangar();
    const sc = this.screen.querySelector('.screen');
    if (sc) sc.scrollTop = scroll;
  }

  showBriefing() {
    this.current = 'briefing';
    const d = this.save.data;
    const w = this.save.weaponStats();
    const mod = MODULES[d.equipped.module];
    const obj = OBJECTIVES[pick(Object.keys(OBJECTIVES))];
    this.objectivePreview = obj;
    const items = [
      ['작전 목표', obj.name],
      ['목표 내용', obj.desc],
      ['보상', `${obj.reward.toLocaleString()} cr`],
    ];

    this.clearScreen();
    const el = document.createElement('div');
    el.className = 'screen dim center fade-in';
    el.innerHTML = `
      <div class="sheet">
        <div class="sheet-head">
          <div class="kicker">MISSION BRIEFING · K-07</div>
          <h2>작전 브리핑</h2>
          <p>폐기 정거장의 잔해 지대. 물자를 회수하고 살아서 탈출하면 전리품이 창고에 보관됩니다.</p>
        </div>
        <div class="sheet-body">
          <div class="obj-block">
            <div class="t">◆ ${obj.name}</div>
            <div class="d">${obj.desc}</div>
          </div>
          <div>
            <div class="loadout-line"><span>함선</span><b>VANGUARD-01 · 내구도 ${this.save.hullMax()}</b></div>
            <div class="loadout-line"><span>무기</span><b>${w.name} · 탄창 ${w.mag} · 재장전 ${w.reload}s</b></div>
            <div class="loadout-line"><span>모듈</span><b>${mod.name}</b></div>
            <div class="loadout-line"><span>화물 슬롯</span><b>${this.save.cargoSlots()}</b></div>
            <div class="loadout-line"><span>대시 / EMP</span><b>${this.save.dashCharges()}충전 / ${SHIP.empCooldown}s</b></div>
          </div>
          <div class="zone-legend">
            ${['outer','cargo','repair','security','power'].map((z) => {
              const zz = ZONES[z];
              return `<span class="zl ${zz.id}"><i></i>${zz.name}<b>${zz.threat}</b></span>`;
            }).join('')}
          </div>
          <div class="tip">
            · 탈출 지점 A(외곽)는 조건 없음, B(보안)는 <b>작전 정보 칩</b>이 필요하지만 전리품 +25%<br>
            · 화물칸이 가득 차면 물자를 버리거나 포기해야 합니다<br>
            · 사망하면 이번 작전의 화물을 잃습니다 (장착 장비는 유지)<br>
            · 중앙 전력실은 선택 보스 구역입니다 — 고가치 전리품
          </div>
          <div class="tip mobile-only">📱 모바일은 가로 화면에서 두 손 조작이 훨씬 편합니다. (세로도 플레이 가능)</div>
        </div>
        <div class="sheet-foot">
          <button class="btn-ghost" id="briefBack">격납고</button>
          <button class="btn-primary" id="briefGo">출격</button>
        </div>
      </div>`;
    this.screen.appendChild(el);
    $('briefBack').onclick = () => { this.audio.play('ui'); this.showHangar(); };
    $('briefGo').onclick = () => this.beginMission(obj.id);
  }

  beginMission(objectiveId) {
    this.hideScreens();
    this.hud.classList.remove('hidden');
    const hasTouch = ('ontouchstart' in window) || (navigator.maxTouchPoints || 0) > 0;
    this.touchLayer.classList.toggle('hidden', !hasTouch);
    document.body.classList.toggle('touch-mode', hasTouch);
    if (hasTouch) this.input.isTouch = true;
    this.current = 'game';
    this.audio.resume();
    this.game.start(objectiveId);
    this.objectivePreview = null;
    if (!this.save.data.tutorialDone && !this.save.data.firstRunDone) {
      this.showTutorialCard('이동: WASD / 왼쪽 스틱 · 조준·사격: 마우스 / 오른쪽 화면', 0);
    }
    this.game.mission.tutorialIntro = true;
  }

  onPause(paused) {
    if (paused) this.showPause();
    else { this.hideScreens(); this.current = 'game'; }
  }

  showPause() {
    this.current = 'paused';
    this.clearScreen();
    const el = document.createElement('div');
    el.className = 'screen dim center fade-in';
    el.innerHTML = `
      <div class="sheet" style="width:min(460px,92vw)">
        <div class="sheet-head">
          <div class="kicker">PAUSED</div>
          <h2>일시정지</h2>
          <p>${this.game.currentZone()?.name || ''} · ${formatTime(this.game.time)} 경과</p>
        </div>
        <div class="sheet-body">
          <div class="obj-block"><div class="t">${this.game.objectiveText()}</div><div class="d">화물 ${this.game.cargoUsed()}/${this.game.player.slots} · 처치 ${this.game.player.kills}</div></div>
          <div class="tip">PC: WASD 이동 · 마우스 조준 · 좌클릭 사격 · Space 대시 · Q EMP · E 상호작용 · R 재장전 · F 의료 키트 · Esc 일시정지</div>
          <div class="tip">모바일: 왼쪽 스틱 이동 · 오른쪽 화면 조준/발사 · 대시·EMP·재장전·의료 버튼</div>
        </div>
        <div class="sheet-foot">
          <button class="btn-ghost" id="pauseQuit">작전 포기</button>
          <button class="btn-ghost" id="pauseSettings">설정</button>
          <button class="btn-primary" id="pauseResume">재개</button>
        </div>
      </div>`;
    this.screen.appendChild(el);
    $('pauseResume').onclick = () => { this.audio.play('ui'); this.game.resume(); };
    $('pauseSettings').onclick = () => this.showSettings(true);
    $('pauseQuit').onclick = () => {
      this.confirm('작전을 포기할까요?', '이번 작전에서 확보한 일반 화물은 모두 잃습니다. 장착한 장비는 유지됩니다.', () => {
        this.hideScreens();
        this.game.abandon();
        this.current = 'game';
      });
    };
  }

  showSettings(fromPause = false) {
    this.current = 'settings';
    const s = this.save.data.settings;
    this.clearScreen();
    const el = document.createElement('div');
    el.className = 'screen dim center fade-in';
    el.innerHTML = `
      <div class="sheet" style="width:min(500px,92vw)">
        <div class="sheet-head">
          <div class="kicker">SYSTEM</div>
          <h2>설정</h2>
          <p>사운드와 조작 보조를 조정합니다.</p>
        </div>
        <div class="sheet-body">
          <div class="setting-row">
            <div style="flex:1"><span>효과음</span><small>사격·폭발·경고음</small>
              <input type="range" min="0" max="100" value="${Math.round(s.sfx * 100)}" class="range-input" id="sfxRange">
            </div>
            <b class="mono" id="sfxVal">${Math.round(s.sfx * 100)}</b>
          </div>
          <div class="setting-row">
            <div style="flex:1"><span>배경음</span><small>앰비언트 사운드</small>
              <input type="range" min="0" max="100" value="${Math.round(s.bgm * 100)}" class="range-input" id="bgmRange">
            </div>
            <b class="mono" id="bgmVal">${Math.round(s.bgm * 100)}</b>
          </div>
          <div class="setting-row">
            <div><span>모바일 자동 조준 보조</span><small>조준 입력이 없을 때 가까운 적을 자동 조준</small></div>
            <button class="switch ${s.autoAim ? 'on' : ''}" id="autoAimSwitch" aria-label="자동 조준"><i></i></button>
          </div>
          <div class="setting-row">
            <div><span>화면 흔들림</span><small>사격·폭발 시 카메라 흔들림</small></div>
            <button class="switch ${s.shake ? 'on' : ''}" id="shakeSwitch" aria-label="화면 흔들림"><i></i></button>
          </div>
          <div class="tip" style="color:#5e7288">저장 데이터를 초기화하면 창고·재료·개량이 모두 사라집니다.</div>
          <button class="btn-mini" id="resetSave" style="align-self:flex-start;border-color:rgba(255,90,107,0.4);color:#ff8b95">저장 데이터 초기화</button>
        </div>
        <div class="sheet-foot">
          <button class="btn-primary" id="settingsClose">닫기</button>
        </div>
      </div>`;
    this.screen.appendChild(el);
    const apply = () => {
      this.audio.setVolumes(this.save.data.settings.sfx, this.save.data.settings.bgm);
    };
    $('sfxRange').oninput = (e) => {
      this.save.data.settings.sfx = Number(e.target.value) / 100;
      $('sfxVal').textContent = e.target.value;
      this.save.write(); apply();
    };
    $('bgmRange').oninput = (e) => {
      this.save.data.settings.bgm = Number(e.target.value) / 100;
      $('bgmVal').textContent = e.target.value;
      this.save.write(); apply();
    };
    $('autoAimSwitch').onclick = (e) => {
      this.save.data.settings.autoAim = !this.save.data.settings.autoAim;
      e.currentTarget.classList.toggle('on', this.save.data.settings.autoAim);
      this.save.write();
      this.audio.play('ui');
    };
    $('shakeSwitch').onclick = (e) => {
      this.save.data.settings.shake = !this.save.data.settings.shake;
      e.currentTarget.classList.toggle('on', this.save.data.settings.shake);
      this.save.write();
      this.audio.play('ui');
    };
    $('resetSave').onclick = () => {
      this.confirm('저장 데이터를 초기화할까요?', '창고·재료·개량·통계가 모두 삭제됩니다. 되돌릴 수 없습니다.', () => {
        this.save.reset();
        this.audio.setVolumes(this.save.data.settings.sfx, this.save.data.settings.bgm);
        this.showHangar();
        this.toast('저장 데이터 초기화 완료');
      });
    };
    $('settingsClose').onclick = () => {
      this.audio.play('ui');
      if (fromPause || this.game.state === 'paused') this.showPause();
      else this.showHangar();
    };
  }

  showResult(r) {
    this.current = 'result';
    document.body.classList.remove('touch-mode');
    this.hud.classList.add('hidden');
    this.touchLayer.classList.add('hidden');
    this.stopShipPreview();
    this.audio.stopBgm();
    const totalValue = r.value + r.credits;
    const cargoRows = r.cargo.length
      ? r.cargo.map((c) => {
        const def = LOOT[c.id];
        return `<div class="loot-row ${r.escaped ? '' : 'lost'}"><span style="color:${def.color}">${def.name} x${c.qty}</span><span class="v">${(def.value * c.qty).toLocaleString()} cr</span></div>`;
      }).join('')
      : '<div class="empty">회수한 물자 없음</div>';

    this.clearScreen();
    const el = document.createElement('div');
    el.className = 'screen dim center fade-in';
    el.innerHTML = `
      <div class="sheet" style="width:min(560px,94vw)">
        <div class="result-hero">
          <div class="big ${r.escaped ? 'ok' : 'fail'}">${r.escaped ? 'EXTRACTION' : 'SIGNAL LOST'}</div>
          <p>${r.escaped ? `${r.reason} · 전리품이 창고에 보관되었습니다` : `${r.reason} · 이번 작전의 화물을 잃었습니다`}</p>
        </div>
        <div class="result-stats">
          <div class="result-stat"><b>${formatTime(r.time)}</b><span>작전 시간</span></div>
          <div class="result-stat"><b>${r.kills}</b><span>격파</span></div>
          <div class="result-stat"><b>${Math.round((r.hull / r.hullMax) * 100)}%</b><span>잔여 내구도</span></div>
        </div>
        <div class="sheet-body">
          <div class="obj-block">
            <div class="t">${r.objectiveDone ? '◆ 작전 목표 달성' : '◇ 작전 목표 미완'} · ${r.objective.name}</div>
            <div class="d">${r.escaped ? `탈출 지점 ${r.exitId} · 전리품 가치 ${r.value.toLocaleString()} cr${r.bonusValue ? ` · 고속 탈출 보너스 +${r.bonusValue.toLocaleString()}` : ''} · 보상 ${r.credits.toLocaleString()} cr` : '목표 보상은 탈출해야 지급됩니다.'}${r.bossDefeated ? ' · 보스 격파' : ''}</div>
          </div>
          <div class="loot-list">${cargoRows}</div>
          ${r.escaped ? `<div class="loadout-line" style="border:0"><span>획득 크레딧</span><b style="color:#ffb347">+${r.credits.toLocaleString()} cr</b></div>` : ''}
          ${Object.keys(r.materials).some((k) => r.materials[k] > 0) ? `<div class="loadout-line" style="border:0"><span>보관 재료</span><b>${Object.entries(r.materials).filter(([, v]) => v > 0).map(([k, v]) => `${MATERIALS[k].name} ${v}`).join(' · ')}</b></div>` : ''}
          <div class="tip">${r.escaped ? '전리품은 격납고 창고에서 판매하거나 모듈 제작에 사용할 수 있습니다.' : '장착한 무기·모듈·함선 개량은 그대로 유지됩니다. 바로 재도전할 수 있습니다.'}</div>
        </div>
        <div class="sheet-foot">
          <button class="btn-ghost" id="resHangar">격납고</button>
          <button class="btn-primary" id="resAgain">다시 출격</button>
        </div>
      </div>`;
    this.screen.appendChild(el);
    $('resHangar').onclick = () => { this.audio.play('ui'); this.showHangar(); };
    $('resAgain').onclick = () => { this.audio.play('uiBig'); this.showBriefing(); };
    this.toast(r.escaped ? `탈출 성공 · ${totalValue.toLocaleString()} cr 상당` : '함선 파괴', r.escaped ? 'hi' : 'bad');
  }

  confirm(title, body, onYes) {
    const wrap = document.createElement('div');
    wrap.className = 'screen dim center fade-in';
    wrap.style.zIndex = '60';
    wrap.innerHTML = `
      <div class="sheet" style="width:min(420px,92vw)">
        <div class="sheet-head"><h2 style="font-size:14px">${title}</h2><p>${body}</p></div>
        <div class="sheet-foot">
          <button class="btn-ghost" id="cfNo">취소</button>
          <button class="btn-primary" id="cfYes" style="background:linear-gradient(135deg,#ff8b95,#ff5a6b);color:#1a0308">확인</button>
        </div>
      </div>`;
    document.getElementById('app').appendChild(wrap);
    wrap.querySelector('#cfNo').onclick = () => wrap.remove();
    wrap.querySelector('#cfYes').onclick = () => { wrap.remove(); onYes(); };
  }

  // ---- cargo full ----
  openCargoFull(id, qty, game) {
    if (document.getElementById('cargoModal')) return;
    const def = LOOT[id];
    const p = game.player;
    const rows = p.cargo.map((c) => {
      const d2 = LOOT[c.id];
      return `<div class="wh-row">
        <span class="nm" style="color:${d2.color}">${d2.name} x${c.qty}</span>
        <span class="qty">${d2.slots * c.qty}칸</span>
        <button class="btn-mini" data-drop="${c.id}">버리기</button>
      </div>`;
    }).join('');
    const wrap = document.createElement('div');
    wrap.id = 'cargoModal';
    wrap.className = 'screen dim center fade-in';
    wrap.style.zIndex = '55';
    wrap.innerHTML = `
      <div class="sheet" style="width:min(460px,92vw)">
        <div class="sheet-head">
          <div class="kicker">CARGO FULL</div>
          <h2>화물칸이 가득 찼습니다</h2>
          <p>${def.name} (${def.slots}칸) 을(를) 넣으려면 기존 물자를 버려야 합니다.</p>
        </div>
        <div class="sheet-body">
          <div class="warehouse" style="max-height:200px">${rows}</div>
        </div>
        <div class="sheet-foot">
          <button class="btn-ghost" id="cargoGiveUp">새 물자 포기</button>
        </div>
      </div>`;
    document.getElementById('app').appendChild(wrap);
    wrap.querySelectorAll('[data-drop]').forEach((b) => {
      b.onclick = () => {
        game.dropLoot(b.dataset.drop, 1);
        if (game.cargoFree() >= def.slots * qty) {
          game.addLoot(id, qty, { silent: false });
          wrap.remove();
          game.resolveChoice();
        } else {
          wrap.remove();
          this.openCargoFullForceRemaining(id, qty, game);
        }
      };
    });
    wrap.querySelector('#cargoGiveUp').onclick = () => {
      wrap.remove();
      this.toast(`${def.name} 포기`, 'bad');
      game.resolveChoice();
    };
  }

  openCargoFullForceRemaining(id, qty, game) {
    // still no space after dropping one unit — keep the dialog open with refreshed list
    this.openCargoFull(id, qty, game);
  }

  // ================= HUD =================
  toast(text, kind = '') {
    const wrap = $('toastWrap');
    const el = document.createElement('div');
    el.className = `toast ${kind}`;
    el.textContent = text;
    wrap.appendChild(el);
    setTimeout(() => { el.style.transition = 'opacity .3s'; el.style.opacity = '0'; }, 1700);
    setTimeout(() => el.remove(), 2050);
    while (wrap.children.length > 4) wrap.firstChild.remove();
  }

  log(text, kind = '') {
    const el = $('eventLog');
    const d = document.createElement('div');
    if (kind) d.className = kind;
    d.textContent = text;
    el.appendChild(d);
    while (el.children.length > 5) el.firstChild.remove();
    setTimeout(() => { d.style.transition = 'opacity .4s'; d.style.opacity = '0'; }, 4200);
    setTimeout(() => d.remove(), 4700);
  }

  showTutorialCard(text, step = 0) {
    const wrap = $('hud');
    let card = document.getElementById('tutCard');
    if (!card) {
      card = document.createElement('div');
      card.id = 'tutCard';
      card.className = 'tut-card';
      wrap.appendChild(card);
    }
    card.innerHTML = `<div class="k">FIRST DEPLOY · ${step}</div><div class="t">${text}</div><div class="n">설정에서 언제든 조작 안내를 볼 수 있습니다 (Esc)</div>`;
    clearTimeout(this.tutT);
    this.tutT = setTimeout(() => { if (card) card.remove(); }, 8000);
  }

  updateHud(dt) {
    if (this.current !== 'game' || !this.game.player) return;
    const g = this.game;
    const p = g.player;
    const hud = this.hud;
    const hullPct = clamp(p.hull / p.hullMax, 0, 1);
    $('hullFill').style.width = `${hullPct * 100}%`;
    $('hullText').textContent = Math.ceil(p.hull);
    const hullBar = $('hullFill').parentElement;
    hullBar.classList.toggle('low', hullPct < 0.3);
    hullBar.classList.toggle('mid', hullPct >= 0.3 && hullPct < 0.6);
    const zone = g.currentZone();
    $('zoneChip').textContent = zone ? zone.name : '';
    const th = g.threatLevel();
    const thChip = $('threatChip');
    thChip.textContent = th.label;
    thChip.className = `chip ghost ${th.cls}`;
    $('missionTimer').textContent = formatTime(g.time);
    $('objectiveMini').textContent = g.objectiveText();
    $('cargoChip').textContent = `화물 ${g.cargoUsed()}/${p.slots}`;
    $('weaponName').textContent = p.weapon.name;
    $('ammoMag').textContent = p.ammo;
    $('moduleLine').textContent = MODULES[this.save.data.equipped.module]?.name || '모듈 없음';
    const reloadFill = $('reloadFill');
    if (p.reloadT > 0) reloadFill.style.width = `${(1 - p.reloadT / p.weapon.reload) * 100}%`;
    else reloadFill.style.width = `${(p.ammo / p.weapon.mag) * 100}%`;
    // dash
    const dc = $('dashCharges');
    dc.innerHTML = Array.from({ length: p.maxDash }).map((_, i) => `<i class="${i < p.dashCharges ? '' : 'off'}"></i>`).join('');
    const empCd = $('empCd');
    if (p.empCd > 0) empCd.textContent = `${p.empCd.toFixed(1)}s`;
    else empCd.textContent = '준비';
    $('empSkill').classList.toggle('ready', p.empCd <= 0);
    $('empSkill').classList.toggle('on', p.empCd > 0);
    // interact
    const prompt = $('interactPrompt');
    const inter = g.interactable;
    if (inter) {
      prompt.classList.remove('hidden');
      $('ipTitle').textContent = inter.locked ? inter.label : (g.search ? inter.label : `E · ${inter.label}`);
      const prog = g.search && g.search.target === inter.target ? g.search.progress : 0;
      $('ipFill').style.width = `${clamp(prog, 0, 1) * 100}%`;
    } else {
      prompt.classList.add('hidden');
    }
    const btnInteract = $('btnInteract');
    if (btnInteract) btnInteract.classList.toggle('hidden', !inter || !this.input.isTouch);
    const btnMed = $('btnMed');
    if (btnMed) btnMed.textContent = `의료 ${p.medkits}`;
    // minimap
    this.minimapT -= dt;
    if (this.minimapT <= 0) {
      this.minimapT = 0.12;
      g.renderer.drawMinimap($('minimap'), g);
    }
  }

  // ================= boot =================
  boot() {
    $('screen').innerHTML = '<div class="boot"><div class="t">VOID RAID — LINKING</div></div>';
    setTimeout(() => this.showHangar(), 260);
  }
}
