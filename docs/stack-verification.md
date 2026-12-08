# 스택 검증 기록

측정 환경: Linux 컨테이너, Node 22.23, 2026-12-08. 스크립트는 `bench/`에 있다.

## 1. DB 드라이버 (핵심 작업 = 제안 수락 트랜잭션)

작업 정의: `UPDATE offer SET status='ACCEPTED' WHERE id=? AND status='PENDING'`(changes=1 확인) +
`INSERT INTO slot_hold`(PRIMARY KEY(room, slot))를 하나의 IMMEDIATE 트랜잭션으로 실행.
정확성: 서로 다른 두 커넥션이 같은 슬롯을 두 제안으로 확보 시도 / 이미 수락된 제안 재수락.

| 후보 | 설치 시간 | node_modules | 처리량 (tx/s, 반복 측정) | 같은 슬롯 경합 | 재수락 | 비고 |
|---|---|---|---|---|---|---|
| **better-sqlite3 13** | 0.9s | 28MB | 17,166 / 19,168 / 20,377 / 20,576 | 1명만 성공 | 거부 | 동기 API, `transaction().immediate()` 제공 |
| node:sqlite (Node 22 내장) | 0s | 0 | 5,500 / 5,845 / 6,183 / 7,431 | 1명만 성공 | 거부 | ExperimentalWarning, 트랜잭션 헬퍼 없음 |
| Prisma 7 + adapter-better-sqlite3 | 17.4s | 342MB | 597 / 630 / 647 | 1명만 성공 | 거부 | 스키마 생성 단계, 비동기 interactive tx |

결론: **better-sqlite3 채택.** 세 후보 모두 정확성은 같고, better-sqlite3가 처리량 약 3배(node:sqlite 대비)·
약 30배(Prisma 대비), 설치 용량 1/12(Prisma 대비)이며 동기 트랜잭션이라 "수락 순간 원자적 확보"를
코드로 그대로 표현할 수 있다. 데모 규모에서 처리량 차이는 체감되지 않지만, 생성 단계와 비동기
트랜잭션이 없는 쪽이 코드와 설치가 단순하다.

## 2. 프레임워크/도구

| 항목 | 결과 |
|---|---|
| Next.js 16.5 + Turbopack dev | `Ready in 234ms`, 첫 페이지 컴파일+렌더 약 2s |
| `next build` (TypeScript 7.0) | 성공, 타입 검사 0.48s, 전체 4s. Next 16은 TS를 peerDependency로 강제하지 않으며 TS 7(네이티브)로 빌드됨 |
| better-sqlite3 in Next | `serverExternalPackages: ['better-sqlite3']`로 번들 제외, 서버 컴포넌트·서버 액션에서 정상 동작 |
| Tailwind 4 | `@tailwindcss/postcss` 한 줄 설정 |
| 테스트 | Vitest 5 (엔진은 순수 함수라 DB 없이 테스트, 경합 테스트만 임시 파일 DB 2커넥션) |
| QR | `qrcode` (MIT, 서버에서 SVG 생성 → 클라이언트 번들 증가 없음) |
