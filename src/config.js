// VOID RAID — game data & tuning. All numbers live here so they are easy to adjust.

export const TILE = 64;

export const WEAPONS = {
  autocannon: {
    id: 'autocannon',
    name: '기관포',
    icon: 'AC',
    desc: '안정적인 연사, 중거리 교전에 적합',
    damage: 9,
    interval: 0.105,
    mag: 32,
    reload: 1.45,
    speed: 1120,
    spread: 0.036,
    pellets: 1,
    range: 940,
    pierce: 0,
    knock: 12,
    color: '#8fe9ff',
    sfx: 'shot_ac',
  },
  shotgun: {
    id: 'shotgun',
    name: '산탄포',
    icon: 'SG',
    desc: '짧은 사거리·넓은 탄 퍼짐, 근접에서 강력',
    damage: 8,
    interval: 0.68,
    mag: 6,
    reload: 2.15,
    speed: 880,
    spread: 0.3,
    pellets: 7,
    range: 430,
    pierce: 0,
    knock: 26,
    color: '#ffcf7a',
    sfx: 'shot_sg',
  },
  railgun: {
    id: 'railgun',
    name: '레일건',
    icon: 'RG',
    desc: '느린 연사·높은 단발 피해, 적 관통 (벽은 관통 불가)',
    damage: 78,
    interval: 0.98,
    mag: 4,
    reload: 2.6,
    speed: 2350,
    spread: 0.004,
    pellets: 1,
    range: 1750,
    pierce: 3,
    knock: 34,
    color: '#c9b3ff',
    sfx: 'shot_rg',
  },
};

export const MODULES = {
  none: { id: 'none', name: '모듈 없음', desc: '표준 장비 그대로 출격', cost: null },
  coolant: { id: 'coolant', name: '냉각 배기', desc: '발사 간격 -12%', cost: { alloy: 35, circuit: 8 } },
  plating: { id: 'plating', name: '강화 장갑', desc: '최대 내구도 +30', cost: { alloy: 45, cell: 6 } },
  cargo: { id: 'cargo', name: '확장 화물칸', desc: '화물 슬롯 +3', cost: { alloy: 30, circuit: 12 } },
  optics: { id: 'optics', name: '정밀 조준기', desc: '사거리 +20% · 집탄 +18%', cost: { circuit: 18, cell: 14 } },
};

export const MATERIALS = {
  alloy: { name: '합금 스크랩', color: '#9fb7cc' },
  circuit: { name: '회로 코어', color: '#57e6ff' },
  cell: { name: '에너지 셀', color: '#ffb347' },
};

// Loot table — 8 entries.
export const LOOT = {
  scrap: { id: 'scrap', name: '합금 스크랩', slots: 1, value: 45, kind: 'material', mat: 'alloy', amount: [3, 5], rarity: 0, color: '#9fb7cc', desc: '기본 재료' },
  circuitcore: { id: 'circuitcore', name: '회로 코어', slots: 1, value: 120, kind: 'material', mat: 'circuit', amount: [1, 2], rarity: 1, color: '#57e6ff', desc: '모듈 제작 재료' },
  cell: { id: 'cell', name: '에너지 셀', slots: 1, value: 110, kind: 'material', mat: 'cell', amount: [1, 3], rarity: 1, color: '#ffb347', desc: '모듈 제작 재료' },
  medkit: { id: 'medkit', name: '나노 의료 키트', slots: 1, value: 160, kind: 'consumable', heal: 45, rarity: 1, color: '#57f2a8', desc: 'F 로 사용 · 내구도 45 회복' },
  rarealloy: { id: 'rarealloy', name: '희귀 합금판', slots: 2, value: 1250, kind: 'valuable', rarity: 2, color: '#ffe08a', desc: '고가 판매 물자' },
  blackbox: { id: 'blackbox', name: '전투 기록 장치', slots: 1, value: 880, kind: 'valuable', rarity: 2, color: '#ff9a6b', desc: '고가 판매 물자' },
  modulecache: { id: 'modulecache', name: '개조 모듈 캐시', slots: 2, value: 620, kind: 'module', rarity: 2, color: '#b48bff', desc: '사용 시 임의 개조 모듈 해금' },
  intel: { id: 'intel', name: '작전 정보 칩', slots: 1, value: 0, kind: 'objective', rarity: 1, color: '#ff6fb5', desc: '작전 목표 물품 · 탈출 시 보너스' },
};

export const LOOT_BY_ZONE = {
  outer: ['scrap', 'scrap', 'scrap', 'circuitcore', 'medkit'],
  cargo: ['scrap', 'scrap', 'circuitcore', 'cell', 'medkit', 'blackbox'],
  repair: ['scrap', 'cell', 'medkit', 'medkit'],
  security: ['circuitcore', 'cell', 'rarealloy', 'blackbox', 'modulecache', 'intel'],
  power: ['rarealloy', 'modulecache', 'cell'],
};

export const ZONES = {
  outer: { id: 'outer', name: '외곽 잔해 지대', threat: '낮음', risk: 0, tint: '#1a2b3d' },
  cargo: { id: 'cargo', name: '화물 구역', threat: '보통', risk: 1, tint: '#23303c' },
  repair: { id: 'repair', name: '정비 구역', threat: '낮음', risk: 0, tint: '#1b3330' },
  security: { id: 'security', name: '보안 구역', threat: '높음', risk: 2, tint: '#33222c' },
  power: { id: 'power', name: '중앙 전력실', threat: '극심', risk: 3, tint: '#2c2340' },
  corridor: { id: 'corridor', name: '연결 통로', threat: '보통', risk: 1, tint: '#1a2531' },
};

export const ENEMIES = {
  chaser: {
    id: 'chaser', name: '추격 드론', hp: 36, radius: 15, speed: 158, accel: 520,
    damage: 12, attackRange: 46, telegraph: 0.42, attackCd: 1.1, vision: 560, hearing: 470,
    color: '#ff6b7a', score: 12,
  },
  sniper: {
    id: 'sniper', name: '저격 드론', hp: 28, radius: 15, speed: 96, accel: 300,
    damage: 18, keepRange: 410, vision: 760, telegraph: 1.15, attackCd: 2.2, bulletSpeed: 780,
    color: '#ffa06b', score: 18,
  },
  shield: {
    id: 'shield', name: '방패 함선', hp: 132, radius: 23, speed: 74, accel: 220,
    damage: 9, attackRange: 330, attackCd: 1.75, bulletSpeed: 540, vision: 620,
    shieldArc: 1.9, shieldReduce: 0.86, color: '#ffc46b', score: 30,
  },
  support: {
    id: 'support', name: '지원 드론', hp: 34, radius: 17, speed: 118, accel: 320,
    heal: 13, tether: 280, vision: 600, color: '#7dffc4', score: 22,
  },
  elite: {
    id: 'elite', name: '수호자', hp: 460, radius: 30, speed: 108, accel: 320,
    damage: 20, attackRange: 84, attackCd: 1.4, vision: 760, color: '#ff5f9e', score: 120,
  },
  boss: {
    id: 'boss', name: '전력로 코어', hp: 1500, radius: 62, speed: 0, accel: 0,
    damage: 22, vision: 900, color: '#b48bff', score: 400,
  },
};

export const SHIP = {
  hull: 100,
  radius: 15,
  accel: 2100,
  maxSpeed: 262,
  drag: 10.5,
  dashSpeed: 940,
  dashTime: 0.16,
  dashCharges: 2,
  dashRecharge: 2.4,
  dashInvuln: 0.34,
  empCooldown: 12,
  empRadius: 300,
  empStun: 2.4,
  interactRange: 62,
};

export const CARGO_SLOTS = 12;

export const UPGRADES = {
  armor: {
    id: 'armor', name: '선체 장갑', desc: '최대 내구도 +20',
    levels: [
      { alloy: 40, circuit: 6 },
      { alloy: 95, circuit: 18 },
      { alloy: 170, circuit: 34, cell: 12 },
    ],
  },
  engine: {
    id: 'engine', name: '추진기 튜닝', desc: '대시 충전 +1',
    levels: [{ alloy: 70, cell: 18 }],
  },
  bay: {
    id: 'bay', name: '화물 베이 확장', desc: '화물 슬롯 +2',
    levels: [{ alloy: 55, cell: 14 }],
  },
};

export const OBJECTIVES = {
  recover: {
    id: 'recover', name: '정보 회수', tag: '회수',
    desc: '보안 구역의 잔해에서 작전 정보 칩을 확보한 뒤 탈출하라.',
    reward: 700,
  },
  sabotage: {
    id: 'sabotage', name: '발전기 파괴', tag: '파괴',
    desc: '보안 구역의 발전기 2기를 파괴한 뒤 탈출하라.',
    reward: 750,
  },
  scan: {
    id: 'scan', name: '정찰 스캔', tag: '정찰',
    desc: '표식된 정찰 지점 2곳에서 스캔을 완료한 뒤 탈출하라.',
    reward: 650,
  },
};

export const EXITS = {
  A: { id: 'A', name: '탈출 포드 A', short: 'A', zone: 'outer', hold: 3.0, bonus: 0, req: null, desc: '외곽 잔해 지대 · 조건 없음' },
  B: { id: 'B', name: '보안 고속 탈출 B', short: 'B', zone: 'security', hold: 2.0, bonus: 0.25, req: 'intel', desc: '보안 구역 · 작전 정보 칩 필요 · 전리품 +25%' },
};

export const SETTINGS_DEFAULT = { sfx: 0.75, bgm: 0.42, autoAim: true, shake: true };

export const KEYMAP = {
  up: ['KeyW', 'ArrowUp'], down: ['KeyS', 'ArrowDown'], left: ['KeyA', 'ArrowLeft'], right: ['KeyD', 'ArrowRight'],
  dash: ['Space'], emp: ['KeyQ'], interact: ['KeyE'], reload: ['KeyR'], med: ['KeyF'], pause: ['Escape', 'KeyP'],
};

export const COLORS = {
  floor: ['#0a111c', '#0b131f', '#0a121d'],
  wall: '#1b2b3e',
  wallEdge: '#2f4d69',
  debris: '#243648',
  player: '#8ff3ff',
  hostile: '#ff5a6b',
};
