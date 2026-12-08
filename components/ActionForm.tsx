'use client';
// 서버 액션 폼: 제출 중 버튼 상태와 결과(성공/오류)를 표시한다. toast를 켜면 결과를 토스트로 띄운다.
import { motion } from 'framer-motion';
import { AlertCircle, ArrowRight, CheckCircle2, LoaderCircle } from 'lucide-react';
import Link from 'next/link';
import { useActionState, useEffect, type ReactNode } from 'react';
import { useFormStatus } from 'react-dom';
import { toast as notify } from 'sonner';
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
  toast,
}: {
  action: Action;
  children: ReactNode;
  className?: string;
  /** 성공하면 폼을 숨기고 결과 메시지(와 다음 행동 링크)만 보여준다 */
  hideOnSuccess?: boolean;
  successHref?: string;
  successLabel?: string;
  compact?: boolean;
  /** 결과를 폼 아래 대신 토스트로 알린다(사장님 화면의 작은 버튼용) */
  toast?: boolean;
}) {
  const [state, formAction] = useActionState(action, null);
  useEffect(() => {
    if (!toast || !state) return;
    if (state.ok) notify.success(state.message);
    else notify.error(state.message);
  }, [state, toast]);

  if (state?.ok && hideOnSuccess) {
    return (
      <motion.div
        role="status"
        initial={{ opacity: 0, y: 8, filter: 'blur(4px)' }}
        animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
        transition={{ duration: 0.3, ease: 'easeOut' }}
        className="flex flex-col items-center rounded-2xl bg-teal-50 px-5 py-6 text-center ring-1 ring-teal-100"
      >
        <motion.span initial={{ scale: 0.6, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ type: 'spring', stiffness: 420, damping: 18, delay: 0.05 }}>
          <CheckCircle2 className="size-11 text-teal-600" strokeWidth={1.75} aria-hidden />
        </motion.span>
        <p className="mt-3 text-[15px] font-semibold text-pretty text-teal-950">{state.message}</p>
        {successHref && (
          <Link href={successHref} className={`${btn('primary')} mt-4 gap-1.5`}>
            {successLabel ?? '확인'}
            <ArrowRight className="size-4" aria-hidden />
          </Link>
        )}
      </motion.div>
    );
  }
  return (
    <form action={formAction} className={className}>
      {children}
      {state && !toast && (
        <motion.p
          key={state.message}
          initial={{ opacity: 0, y: -4 }}
          animate={{ opacity: 1, y: 0 }}
          role={state.ok ? 'status' : 'alert'}
          className={`flex items-start gap-1.5 text-pretty ${compact ? 'mt-1 text-xs' : 'mt-3 text-sm'} ${state.ok ? 'text-teal-800' : 'text-rose-700'}`}
        >
          {state.ok ? <CheckCircle2 className="mt-0.5 size-4 shrink-0" aria-hidden /> : <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden />}
          <span>{state.message}</span>
        </motion.p>
      )}
    </form>
  );
}

export function Submit({ children, variant = 'primary', className = '', name, value }: {
  children: ReactNode; variant?: 'primary' | 'secondary' | 'ghost' | 'danger'; className?: string; name?: string; value?: string;
}) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" name={name} value={value} disabled={pending} aria-busy={pending} className={`${btn(variant)} gap-1.5 ${className}`}>
      {pending && <LoaderCircle className="size-4 animate-spin" aria-hidden />}
      {pending ? '처리 중…' : children}
    </button>
  );
}
