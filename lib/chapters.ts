// 시연 재생 챕터(제안서 플로우 순서). DB를 import하지 않아 클라이언트 컴포넌트에서도 쓸 수 있다.
// 정산·최적화·업종 모듈은 화면(OwnerFlow) 쪽 패널 챕터다.

export type ChapterKey = 'book' | 'chain' | 'reconfirm' | 'idle' | 'visit';

export const STORY_CHAPTERS: { key: ChapterKey; label: string; hook: string }[] = [
  { key: 'book', label: '문자 링크 예약', hook: '앱 설치·회원가입 없이 링크 하나로 예약' },
  { key: 'chain', label: '빈자리 연쇄 회수', hook: '취소 1건, 사장님 손 안 대고 두 칸이 다시 찬다' },
  { key: 'reconfirm', label: '노쇼 예방', hook: '"오시나요?" 무응답이면 미리 비우고 다시 판다' },
  { key: 'idle', label: '유휴시간 수익화', hook: '당김 할인 → 타임딜, 빈 시간이 매출이 된다' },
  { key: 'visit', label: '방문 확인 · 노쇼', hook: 'QR로 방문 확인, 노쇼는 자동 판정 후 즉시 재판매' },
];
