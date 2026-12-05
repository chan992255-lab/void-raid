# VOID RAID — 우주 잔해 지대

▶ 플레이: **https://void-raid-game.vercel.app**

폐기된 정거장 K-07 에서 물자를 회수하고, 적 함선과 보안 드론을 피해 **살아서 탈출**하는
2D 탑다운 우주 전술 탈출 슈팅.

- 격납고에서 무기·개조 모듈을 고르고 출격
- 연결된 5개 구역(외곽 잔해 / 화물 / 정비 / 보안 / 중앙 전력실)을 탐색
- 상자·잔해를 수색해 전리품을 화물칸에 적재 (슬롯 제한)
- 탈출 지점 A(조건 없음) / B(작전 정보 칩 필요, 전리품 +25%) 중 선택
- 탈출 성공 시 전리품이 창고에 보관되고, 판매·재료로 모듈/함선 개량 해금
- 실패 시 일반 화물만 잃고 장착 장비는 유지 — 즉시 재도전

## 조작

| 동작 | PC | 모바일 |
| --- | --- | --- |
| 이동 | WASD / 방향키 | 왼쪽 가상 스틱 |
| 조준·사격 | 마우스 조준 / 좌클릭 | 오른쪽 화면 드래그 |
| 대시 | Space | 대시 버튼 |
| EMP | Q | EMP 버튼 |
| 상호작용(수색/탈출) | E (길게) | E 버튼 (길게) |
| 재장전 | R | 재장전 버튼 |
| 의료 키트 | F | 의료 버튼 |
| 일시정지 | Esc | 상단 II |

- 기본 무기 3종: 기관포 / 산탄포 / 레일건(적 관통·벽 비관통)
- 개조 모듈 4종: 냉각 배기 / 강화 장갑 / 확장 화물칸 / 정밀 조준기
- 적 4종 + 정예 「수호자」 + 선택 보스 「전력로 코어」
- 작전 목표 3종: 정보 회수 / 발전기 파괴 / 정찰 스캔

## 개발

```bash
npm install
npm run dev      # http://localhost:5173
npm run build    # dist/
npm run preview
```

## QA 스크립트

```bash
node scripts/mapcheck.mjs   # 맵 연결성·오브젝트 도달 가능성
node scripts/qa.mjs         # PC 1280×720 + 모바일 390×844 실제 조작 QA
node scripts/deep.mjs       # 목표·탈출 B·정예·보스·설정·멀티터치·FPS
node scripts/shots.mjs      # 화면 캡처
```

Playwright 실행 시 `LD_LIBRARY_PATH=/workspace/.deps/root/usr/lib/x86_64-linux-gnu` 가 필요할 수 있습니다.

## 구조

```
src/
  config.js   게임 수치·데이터 (무기/모듈/전리품/적/목표)
  map.js      수작업 설계 맵 (방·복도·엄폐물·상자·스폰·탈출구)
  game.js     시뮬레이션 (플레이어/적 AI/전투/전리품/목표/보스)
  render.js   캔버스 렌더러 (맵 베이크·조명·미니맵)
  input.js    키보드·마우스·멀티터치
  audio.js    Web Audio 합성 효과음/BGM
  save.js     localStorage 저장 (창고/재료/개량/설정)
  ui.js       격납고·브리핑·일시정지·정산·HUD
```
