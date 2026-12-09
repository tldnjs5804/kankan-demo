// 브라우저 E2E: README 시나리오를 실제 화면으로 재현하고 두 화면 크기로 스크린샷을 남긴다.
// 사용: 서버를 띄운 뒤 `BASE=http://localhost:3000 npm run e2e` (DB가 시드로 초기화된다)
import { chromium } from 'playwright';
import fs from 'node:fs';
import assert from 'node:assert/strict';

const BASE = process.env.BASE ?? 'http://localhost:3000';
const OUT = process.env.SHOTS ?? 'e2e/shots';
fs.mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch();
const fresh = async (viewport = { width: 390, height: 844 }) => (await browser.newContext({ viewport })).newPage();
const results = [];
async function step(name, fn) {
  try {
    await fn();
    results.push(['PASS', name]);
  } catch (e) {
    results.push(['FAIL', name, e.message.split('\n').slice(0, 3).join(' ')]);
  }
}
const reset = async (page) => {
  await page.goto(`${BASE}/demo`);
  await page.getByRole('button', { name: '시드 상태로 초기화' }).click();
  await page.waitForURL(`${BASE}/demo`);
  await page.getByText('12:00:00').first().waitFor();
};
const verify = async (page, phone, name) => {
  if (name) await page.getByLabel('이름').fill(name);
  await page.getByLabel('휴대폰 번호').fill(phone);
  await page.getByLabel('인증번호').fill('123456');
};
const inboxLink = async (page, who) => {
  await page.goto(`${BASE}/demo`);
  const card = page.locator('#inbox li', { hasText: who }).first();
  await card.waitFor();
  return card.getByRole('link', { name: '링크 열기 →' }).getAttribute('href');
};

await step('시나리오 1: 마감 칸 1순위 대기 → 김민수 취소 → 문자 링크로 변경 확정', async () => {
  const admin = await fresh({ width: 1440, height: 900 });
  await reset(admin);

  const guest = await fresh();
  await guest.goto(`${BASE}/s/practice`);
  await guest.screenshot({ path: `${OUT}/customer-grid-390.png`, fullPage: true });
  await guest.getByRole('button', { name: 'A룸 14:00 마감 · 대기 가능' }).click();
  const sheet = guest.getByRole('dialog');
  await sheet.waitFor();
  // 마감 칸만 고르면 1순위 대기만: 2순위 선택이 없다
  assert.equal(await sheet.locator('select[name="rank2"]').count(), 0, '대기 단독인데 2순위 선택이 보임');
  await verify(sheet, '010-9999-0000', '테스트');
  await sheet.getByRole('checkbox').check();
  await guest.screenshot({ path: `${OUT}/waitlist-390.png` });
  await sheet.getByRole('button', { name: '1순위 대기 등록' }).click();
  await sheet.getByText(/대기 등록/).first().waitFor();

  const minsu = await fresh();
  await minsu.goto(`${BASE}/s/practice/me`);
  await verify(minsu, '01011112222');
  await minsu.getByRole('button', { name: '확인' }).click();
  const item = minsu.locator('li', { hasText: '14:00' }).filter({ hasText: 'A룸' }).first();
  await item.getByRole('button', { name: '예약 취소' }).click();
  await item.getByText('취소됨').waitFor();

  const href = await inboxLink(admin, '테스트');
  assert.match(href, /^\/offer\//);
  await admin.screenshot({ path: `${OUT}/demo-inbox-1440.png`, fullPage: true });

  await guest.goto(`${BASE}${href}`);
  await guest.screenshot({ path: `${OUT}/offer-390.png`, fullPage: true });
  await guest.getByRole('button', { name: '변경 확정' }).click();
  await guest.getByRole('link', { name: '내 예약 보기' }).first().waitFor();
  await guest.goto(`${BASE}${href}`);
  await guest.getByText('확정된 제안이에요').waitFor();
});

await step('빈 칸 예약(=1순위) + 2순위 대기 한 칸 → 2순위 자리가 나면 옮겨 가고 1순위였던 예약은 풀린다', async () => {
  const admin = await fresh({ width: 1440, height: 900 });
  await reset(admin);
  const guest = await fresh();
  await guest.goto(`${BASE}/s/practice`);
  await guest.getByRole('button', { name: 'A룸 13:00 예약 가능' }).click();
  const sheet = guest.getByRole('dialog');
  await verify(sheet, '010-7777-1234', '동시고객');
  await sheet.getByRole('switch').click();
  assert.equal(await sheet.locator('select[name="rank1"]').count(), 0, '예약 시트에 1순위 선택이 남아 있음');
  await sheet.getByText(/1순위.*A룸 13:00.*지금 예약/).waitFor();
  await sheet.locator('select[name="rank2"]').selectOption({ label: 'C룸 14:00' });
  await sheet.getByRole('checkbox').check();
  await guest.screenshot({ path: `${OUT}/book-with-wait-390.png` });
  await sheet.getByRole('button', { name: '예약하고 대기 걸기' }).click();
  await sheet.getByText(/2순위 대기도 걸어 두었어요/).waitFor();

  // 홍길동이 C룸 14시를 취소 → 2순위 제안 → 확정
  const g = await fresh();
  await g.goto(`${BASE}/s/practice/me`);
  await verify(g, '01044445555');
  await g.getByRole('button', { name: '확인' }).click();
  const cRes = g.locator('li', { hasText: 'C룸' }).filter({ hasText: '14:00' }).first();
  await cRes.getByRole('button', { name: '예약 취소' }).click();
  await cRes.getByText('취소됨').waitFor();
  const href = await inboxLink(admin, '동시고객');
  await guest.goto(`${BASE}${href}`);
  await guest.getByRole('button', { name: '변경 확정' }).click();
  await guest.getByRole('link', { name: '내 예약 보기' }).first().click();
  await guest.waitForURL(/\/me/);
  await verify(guest, '01077771234');
  await guest.getByRole('button', { name: '확인' }).click();
  await guest.getByText(/C룸 · .*14:00/).first().waitFor();
  await guest.locator('li', { hasText: 'A룸' }).filter({ hasText: '13:00' }).getByText('변경됨').waitFor();
  await guest.screenshot({ path: `${OUT}/me-after-move-390.png`, fullPage: true });
});

await step('시나리오 3·4: 14:00까지 진행 → 박서연 재확인 무응답 취소, 강하늘 노쇼, 노쇼 판정 취소', async () => {
  const admin = await fresh({ width: 1440, height: 900 });
  await reset(admin);
  await admin.locator('main').getByRole('button', { name: '+1시간' }).click();
  await admin.getByText('13:00:00').first().waitFor();
  await admin.locator('main').getByRole('button', { name: '+1시간' }).click();
  await admin.getByText('14:00:00').first().waitFor();

  await admin.goto(`${BASE}/owner?store=practice`);
  const row = admin.locator('table tr', { hasText: '강하늘' }).filter({ hasText: '13:00' });
  await row.getByText('노쇼', { exact: true }).waitFor();
  await admin.getByText('재확인 무응답').first().waitFor();
  await admin.screenshot({ path: `${OUT}/owner-practice-1440.png`, fullPage: true });

  await row.getByRole('button', { name: '노쇼 판정 취소' }).click();
  await row.getByText('노쇼 취소됨').waitFor();
});

await step('타임딜 목록: 못 채운 공실 노출', async () => {
  const p = await fresh();
  await p.goto(`${BASE}/s/practice/deals`);
  await p.screenshot({ path: `${OUT}/deals-390.png`, fullPage: true });
  assert.ok((await p.getByRole('button').count()) > 0, '타임딜 예약 버튼이 없음');
});

await step('칸칸 한눈에 보기: 하루 흐름(연쇄 회수 → 재확인 자동 취소 → 당김 → 타임딜 → 노쇼 재판매) + 정산·최적화·업종 모듈', async () => {
  const p = await fresh({ width: 1440, height: 1000 });
  await p.goto(`${BASE}/owner`);
  await p.getByRole('link', { name: '한눈에 보기' }).click();
  await p.waitForURL(/\/owner\/flow/);
  await p.getByText('A 손님 예약').first().waitFor();
  const cell = (re) => p.getByRole('img', { name: re }).waitFor();
  const phone = p.getByRole('complementary', { name: '손님 휴대폰 화면' });
  // 1장: D가 C룸 15시를 예약(1순위)하면서 A룸 15시를 2순위로 거는 시트
  await p.getByRole('button', { name: /^4단계/ }).click();
  await phone.getByText('도윤서').first().waitFor();
  await phone.getByText('예약하고 대기 걸기').waitFor();
  await phone.getByText('예약(1순위) 확정 + 2순위 대기').waitFor();
  await cell(/C룸 15:00, D 손님 예약/);
  // 2장: A 취소 → D(2순위) 이동 → D의 1순위 칸 → E 확정
  await p.getByRole('button', { name: /^7단계/ }).click();
  await phone.getByText(/A룸 .*15:00~16:00 자리가 났어요/).waitFor();
  await cell(/A룸 15:00, 공실, 2순위.*D 손님에게 자리 안내 문자/);
  await p.getByRole('button', { name: '다음 단계' }).click();
  await cell(/A룸 15:00, D 손님 옮겨옴/);
  await cell(/C룸 15:00, 공실, 1순위.*E 손님에게 자리 안내 문자/);
  await p.getByRole('button', { name: '다음 단계' }).click();
  await cell(/C룸 15:00, E 손님 대기 확정/);
  // 3·4장: B 재확인 무응답 → 자동 취소 → F 당김 → 비게 된 20시 타임딜 → H
  await p.getByRole('button', { name: /^11단계/ }).click();
  await cell(/B룸 15:00, 공실, 당김.*B 손님 무응답 취소.*F 손님에게 당김 제안 문자/);
  await p.getByRole('button', { name: '다음 단계' }).click();
  await phone.getByText('앞당기기 확정').waitFor();
  await cell(/B룸 15:00, F 손님 당김/);
  await cell(/B룸 20:00, 공실, 타임딜/);
  await p.getByRole('button', { name: '다음 단계' }).click();
  await cell(/B룸 20:00, H 손님 타임딜/);
  // 5장: G 노쇼 → 남은 시간 타임딜 → I
  await p.getByRole('button', { name: /^16단계/ }).click();
  await cell(/C룸 17:00, 공실, 타임딜.*G 손님 노쇼/);
  await p.getByRole('button', { name: '다음 단계' }).click();
  await cell(/C룸 17:00, I 손님 타임딜/);
  assert.equal(await p.getByRole('img', { name: /공실/ }).count(), 0, '마지막 단계에 공실이 남음');
  await p.screenshot({ path: `${OUT}/owner-flow-1440.png`, fullPage: true });
  // 6장: 정산 · 요금제
  await p.getByRole('button', { name: /^6장/ }).click();
  await p.getByText('합계(새 손님 매출 − 당김 할인)').waitFor();
  await p.getByRole('region', { name: '오늘 하루 정산' }).getByText('39,250원').first().waitFor();
  await p.getByRole('region', { name: '요금제와 손익분기' }).getByText('1.2건').waitFor();
  await p.screenshot({ path: `${OUT}/owner-flow-settle-1440.png`, fullPage: true });
  // 7장: 데이터 최적화 → 재확인 시점 추천을 데모 매장에 적용 → 반영 확인 → 기본값으로 되돌리기
  await p.getByRole('button', { name: /^7장/ }).click();
  const rc = p.getByRole('region', { name: '재확인 문자 시점별 응답률' });
  await rc.getByRole('button', { name: '데모 매장에 적용' }).click();
  await p.getByText('재확인 문자 시점: 데모 매장(연습실)에 반영했어요.').waitFor();
  await rc.getByText(/지금 설정\(전날 \d+시 · 당일 \d+시간 전\)이 응답률이 가장 높은 시점/).waitFor();
  await p.screenshot({ path: `${OUT}/owner-flow-insights-1440.png`, fullPage: true });
  await p.getByRole('button', { name: '데모 매장 기본값으로' }).click();
  await rc.getByRole('button', { name: '데모 매장에 적용' }).waitFor();
  // 8장: 업종 모듈
  await p.getByRole('button', { name: /^8장/ }).click();
  await p.getByRole('heading', { name: '스크린골프' }).waitFor();
  // 모바일: 가로 넘침 없음
  const m = await fresh();
  for (const ch of ['book', 'insights']) {
    await m.goto(`${BASE}/owner/flow?ch=${ch}`);
    await m.getByRole('heading', { name: '칸칸 한눈에 보기' }).waitFor();
    assert.equal(await m.evaluate(() => document.documentElement.scrollWidth), 390, `${ch} 모바일 가로 넘침`);
  }
  await m.screenshot({ path: `${OUT}/owner-flow-insights-390.png`, fullPage: true });
});

await step('업종별 사장님 화면(미용실·식당) + 설정 저장', async () => {
  const p = await fresh({ width: 1440, height: 900 });
  for (const s of ['salon', 'bistro']) {
    await p.goto(`${BASE}/owner?store=${s}`);
    await p.getByText(/타임라인/).waitFor();
    await p.screenshot({ path: `${OUT}/owner-${s}-1440.png`, fullPage: true });
  }
  await p.goto(`${BASE}/owner/settings?store=bistro`);
  await p.getByLabel('당김 할인율 (%)').fill('7');
  await p.getByRole('button', { name: '저장' }).click();
  await p.waitForTimeout(800);
  await p.reload();
  assert.equal(await p.getByLabel('당김 할인율 (%)').inputValue(), '7');
  const m = await fresh();
  await m.goto(`${BASE}/owner?store=salon`);
  await m.screenshot({ path: `${OUT}/owner-salon-390.png`, fullPage: true });
});

await step('시나리오 5: 매장 QR → 체크인 화면 → 시간 밖 거부 → 12:50 성공 → 예전 QR 만료', async () => {
  const admin = await fresh();
  await reset(admin);
  await admin.goto(`${BASE}/store/1/qr`);
  await admin.screenshot({ path: `${OUT}/qr-390.png`, fullPage: true });
  await admin.getByRole('link', { name: /스캔한 것처럼/ }).click();
  await admin.waitForURL(/\/checkin/);
  await verify(admin, '01066667777');
  await admin.getByRole('button', { name: '체크인' }).click();
  await admin.getByText('아직 체크인 시간이 아니에요', { exact: false }).waitFor();
  const oldUrl = admin.url();

  // 12:50 → 새 QR로 체크인 성공, 예전 QR은 만료
  await admin.goto(`${BASE}/demo`);
  for (let i = 0; i < 5; i++) {
    await admin.locator('main').getByRole('button', { name: '+10분' }).click();
    await admin.getByText(`12:${i + 1}0:00`).first().waitFor();
  }
  await admin.goto(`${BASE}/store/1/qr`);
  await admin.getByRole('link', { name: /스캔한 것처럼/ }).click();
  await admin.waitForURL(/\/checkin/);
  await verify(admin, '01066667777');
  await admin.getByRole('button', { name: '체크인' }).click();
  await admin.getByText(/체크인되었어요/).first().waitFor();
  await admin.goto(oldUrl);
  await admin.getByText('QR 코드가 만료되었어요', { exact: false }).waitFor();
});

await browser.close();
for (const r of results) console.log(r.join(' | '));
process.exit(results.some((r) => r[0] === 'FAIL') ? 1 : 0);
