'use client';
// 서버 액션 폼: 제출 중 버튼 상태와 결과 메시지(성공/오류)를 표시한다.
import { useActionState, type ReactNode } from 'react';
import { useFormStatus } from 'react-dom';
import type { ActionResult } from '@/lib/service/errors';
import { btn } from './ui';

type Action = (prev: ActionResult | null, f: FormData) => Promise<ActionResult>;

export function ActionForm({
  action,
  children,
  className,
  hideOnSuccess,
  successHref,
  successLabel,
  compact,
}: {
  action: Action;
  children: ReactNode;
  className?: string;
  /** 성공하면 폼을 숨기고 결과 메시지(와 다음 행동 링크)만 보여준다 */
  hideOnSuccess?: boolean;
  successHref?: string;
  successLabel?: string;
  compact?: boolean;
}) {
  const [state, formAction] = useActionState(action, null);
  if (state?.ok && hideOnSuccess) {
    return (
      <div role="status" className="rounded-xl border border-teal-200 bg-teal-50 p-4">
        <p className="text-sm font-semibold text-teal-900">{state.message}</p>
        {successHref && (
          <a href={successHref} className={`${btn('secondary')} mt-3`}>
            {successLabel ?? '확인'}
          </a>
        )}
      </div>
    );
  }
  return (
    <form action={formAction} className={className}>
      {children}
      {state && (
        <p
          role={state.ok ? 'status' : 'alert'}
          className={`${compact ? 'mt-1 text-xs' : 'mt-3 text-sm'} ${state.ok ? 'text-teal-800' : 'text-rose-700'}`}
        >
          {state.message}
        </p>
      )}
    </form>
  );
}

export function Submit({ children, variant = 'primary', className = '', name, value }: {
  children: ReactNode; variant?: 'primary' | 'secondary' | 'ghost' | 'danger'; className?: string; name?: string; value?: string;
}) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" name={name} value={value} disabled={pending} className={`${btn(variant)} ${className}`}>
      {pending ? '처리 중…' : children}
    </button>
  );
}
