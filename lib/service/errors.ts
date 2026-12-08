/** 사용자에게 그대로 보여줄 수 있는 업무 오류(한국어 메시지). 그 외 예외는 내부 오류로 취급한다. */
export class DomainError extends Error {
  constructor(message: string, public readonly code = 'DOMAIN') {
    super(message);
    this.name = 'DomainError';
  }
}

export type ActionResult<T = undefined> = { ok: true; message: string; data?: T } | { ok: false; message: string };

/** 서버 액션 래퍼: DomainError는 메시지로, 나머지는 로그 후 일반 메시지로 바꾼다. */
export function toResult<T>(fn: () => { message: string; data?: T }): ActionResult<T> {
  try {
    const r = fn();
    return { ok: true, message: r.message, data: r.data };
  } catch (e) {
    if (e instanceof DomainError) return { ok: false, message: e.message };
    console.error('[kankan] unexpected error', e);
    return { ok: false, message: '처리 중 문제가 생겼어요. 잠시 후 다시 시도해 주세요.' };
  }
}
