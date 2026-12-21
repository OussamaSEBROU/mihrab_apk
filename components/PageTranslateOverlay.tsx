import React, { useState } from 'react';
import { motion } from 'framer-motion';
import { Languages, X, Copy, Check, RefreshCw, Loader2 } from 'lucide-react';

const MotionDiv = motion.div as any;

export interface OverlayState { loading: boolean; text?: string; error?: string; empty?: boolean; retryAfterSec?: number; remaining?: number }

interface Props {
  state: OverlayState;
  page: number;            // 0-based
  isNight: boolean;
  appLang: 'ar' | 'en';    // لغة الواجهة (= لغة الترجمة)
  showTip: boolean;
  onClose: () => void;
  onRetry: () => void;
}

/** طبقة الترجمة فوق الصفحة: واضحة في الوضعين الليلي والنهاري ومتناسقة مع هوية التطبيق */
export default function PageTranslateOverlay({ state, page, isNight, appLang, showTip, onClose, onRetry }: Props) {
  const isRTL = appLang === 'ar';
  const [copied, setCopied] = useState(false);
  const T = (ar: string, en: string) => (isRTL ? ar : en);

  const shell = isNight
    ? 'bg-black/90 border-white/10 text-white/90'
    : 'bg-white/95 border-black/10 text-neutral-900';
  const sub = isNight ? 'text-white/40' : 'text-black/45';
  const line = isNight ? 'border-white/10' : 'border-black/10';
  const skel = isNight ? 'bg-white/10' : 'bg-black/10';

  const copy = async () => {
    if (!state.text) return;
    try { await navigator.clipboard.writeText(state.text); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch { /* noop */ }
  };

  const errMsg = (() => {
    switch (state.error) {
      case 'BUSY': {
        const mins = Math.max(1, Math.round((state.retryAfterSec || 120) / 60));
        return mins >= 60
          ? T('الخدمة مزدحمة الآن. عد إليها بعد ساعتين تقريباً.', 'The service is busy right now. Please come back in about 2 hours.')
          : T(`الخدمة مشغولة لحظياً. حاول بعد ${mins} دقيقة.`, `The service is briefly busy. Try again in ${mins} min.`);
      }
      case 'USER_QUOTA': return T('استهلكت حصّتك اليوم. تتجدد غداً.', 'You have used today\'s quota. It renews tomorrow.');
      case 'NOT_APPROVED': return T('الترجمة الذكية غير مفعّلة لحسابك بعد.', 'Smart translation is not active on your account yet.');
      case 'NOT_CONFIGURED': return T('الخدمة قيد الإعداد. حاول لاحقاً.', 'The service is being set up. Try later.');
      case 'NETWORK': return T('تعذّر الاتصال. تحقق من الإنترنت وحاول ثانية.', 'Connection failed. Check your internet and retry.');
      default: return T('تعذّرت الترجمة. حاول مرة أخرى.', 'Translation failed. Please retry.');
    }
  })();
  const canRetry = state.error && state.error !== 'USER_QUOTA' && state.error !== 'NOT_APPROVED' && state.error !== 'NOT_CONFIGURED';

  const paras = (state.text || '').split(/\n{2,}|\n/).map(s => s.trim()).filter(Boolean);

  return (
    <MotionDiv
      initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 12 }} transition={{ duration: 0.18 }}
      onPointerDown={(e: any) => e.stopPropagation()} onTouchStart={(e: any) => e.stopPropagation()}
      className={`fixed z-[1500] inset-x-3 top-[76px] bottom-[132px] md:inset-x-auto md:left-1/2 md:-translate-x-1/2 md:w-[min(760px,92vw)] rounded-2xl border backdrop-blur-xl shadow-[0_10px_40px_rgba(0,0,0,0.5)] flex flex-col overflow-hidden ${shell}`}
      dir={isRTL ? 'rtl' : 'ltr'}
    >
      <div className={`flex items-center gap-2.5 px-3.5 py-2.5 border-b ${line}`}>
        <div className="w-7 h-7 rounded-lg bg-red-600/15 border border-red-600/30 flex items-center justify-center shrink-0"><Languages size={14} className="text-red-500" /></div>
        <div className="min-w-0 flex-1">
          <div className="text-[11px] font-black tracking-normal">{T('ترجمة سياقية', 'Contextual translation')}</div>
          <div className={`text-[9px] font-bold ${sub}`}>{T(`الصفحة ${page + 1}`, `Page ${page + 1}`)}{typeof state.remaining === 'number' ? ` · ${T(`متبقٍ اليوم ${state.remaining}`, `${state.remaining} left today`)}` : ''}</div>
        </div>
        {state.text && <button onClick={copy} className={`w-8 h-8 rounded-full flex items-center justify-center border ${line} ${sub}`}>{copied ? <Check size={14} className="text-emerald-500" /> : <Copy size={14} />}</button>}
        <button onClick={onClose} className={`w-8 h-8 rounded-full flex items-center justify-center border ${line} ${sub}`}><X size={14} /></button>
      </div>

      <div className="flex-1 overflow-y-auto px-4 py-3">
        {state.loading ? (
          <div className="space-y-2.5">
            <div className={`flex items-center gap-2 text-[11px] font-bold ${sub}`}><Loader2 size={13} className="animate-spin text-red-500" />{T('جارٍ الترجمة بحسب سياق الكتاب…', 'Translating in the context of the book…')}</div>
            {[92, 100, 85, 96, 70, 100, 88, 60].map((w, i) => <div key={i} className={`h-2.5 rounded-full animate-pulse ${skel}`} style={{ width: `${w}%` }} />)}
          </div>
        ) : state.error ? (
          <div className="space-y-3 pt-2">
            <p className="text-[12px] font-bold leading-7 text-amber-500">{errMsg}</p>
            {canRetry && <button onClick={onRetry} className="h-9 px-4 rounded-xl bg-red-600 text-white text-[11px] font-black flex items-center gap-2"><RefreshCw size={13} />{T('إعادة المحاولة', 'Retry')}</button>}
          </div>
        ) : state.empty ? (
          <p className={`text-[12px] font-bold leading-7 pt-2 ${sub}`}>{T('لا يوجد نص قابل للترجمة في هذه الصفحة.', 'There is no translatable text on this page.')}</p>
        ) : (
          <div className="space-y-3 text-[13px] leading-7 font-medium">
            {paras.map((p, i) => <p key={i}>{p}</p>)}
          </div>
        )}
      </div>

      {showTip && !state.loading && state.text && (
        <div className={`px-3.5 py-2 border-t text-[9px] font-bold ${line} ${sub}`}>{T('اضغط أيقونة الترجمة مرة أخرى لإخفاء الطبقة.', 'Tap the translate icon again to hide this layer.')}</div>
      )}
    </MotionDiv>
  );
}
