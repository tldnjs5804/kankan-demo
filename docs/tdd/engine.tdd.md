# TDD 증거 보고서: 공실 처리 엔진 (`lib/engine`)

출처: 사용자 요구사항(“엔진 단위 테스트 최소 항목”)에서 직접 도출. 별도 plan 파일 없음.

## 진행 기록
| 단계 | 커밋 | 명령 | 결과 |
|---|---|---|---|
| RED | `test: 공실 처리 엔진 단위 테스트 추가 (RED)` | `npx vitest run` | 45 failed / 45 — 전부 스텁의 `not implemented` |
| GREEN | `feat: 공실 처리 엔진 구현 (GREEN)` | `npx vitest run --coverage` | 47 passed / 47, 엔진 커버리지 Stmts 95.45% · Branch 89.23% · Lines 99.35% |

## 요구 항목 ↔ 테스트
| # | 보장하는 것 | 테스트 (`tests/engine.test.ts`) | 종류 |
|---|---|---|---|
| 1 | 1순위 → 2순위 → 당김(할인) → 타임딜 순서 | `공실 처리 순서` describe | unit |
| 2 | 응답 시간 초과 시 다음 사람, 응답 시간 자동 축소 | `응답 제한 시간` describe | unit |
| 3 | 1·2순위가 동시에 비면 1순위 배정 | `1순위와 2순위가 동시에 비면 1순위로 배정` | unit |
| 4 | 2순위 이동 시 나머지 대기 소멸, 원래 슬롯 `RANK_MOVED` | `planAccept › 2순위로 이동하면…` | unit |
| 5 | `PULLED_FORWARD`·`RANK_MOVED`·이미 당김한 공실은 당김 미실행 | `연쇄 당김 금지` describe | unit |
| 6 | 당김 조건 경계값(이용시간 =, 리드타임 60분, N시간) | `당김 후보 조건 경계값` describe | unit |
| 7 | 동시 수락 경합 시 한 명만 성공 | `tests/race.test.ts` (서비스 계층, 2커넥션 파일 DB) | integration |
| 8 | 노쇼 누적 한도 도달 시 예약 거부 | `예약 제한 › 노쇼 누적이 한도(3)…` | unit |
| 9 | 만료 QR 토큰, 시간 범위 밖 체크인 거부 | `QR 토큰`, `체크인` describe | unit |

## 알려진 공백
- 커버리지 미달 라인은 방어 분기(잘못된 storeId 형식, 구간 계산의 비중첩 경로 일부)이며 동작 영향 없음.
