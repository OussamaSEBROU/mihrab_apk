import React, { useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { Languages, X, Copy, Check, RefreshCw, Loader2, ChevronDown } from 'lucide-react';
import { AI_LANGS, type AiMark } from '../services/aiTranslate';

const MotionDiv = motion.div as any;

export interface OverlayState {
  loading: boolean; text?: string; marks?: AiMark[]; error?: string; empty?: boolean;
  retryAfterSec?: number; remaining?: number; until?: string | null; reason?: string;
}

interface Props {
  state: OverlayState;
  page: number;               // 0-based
  isNight: boolean;
  appLang: 'ar' | 'en';       // لغة واجهة التطبيق
  targetLang: string | null;  // لغة الترجمة التي اختارها المستخدم
  picking: boolean;
  showTip: boolean;
  onClose: () => void;
  onRetry: () => void;
  onPick: (code: string) => void;
  onTogglePicker: () => void;
}

const escRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** طبقة الترجمة فوق الصفحة: واضحة في الوضعين، والمصطلحات المحورية مظلّلة مع أصلها بلغة الكتاب */
export default function PageTranslateOverlay({ state, page, isNight, appLang, targetLang, picking, showTip, onClose, onRetry, onPick, onTogglePicker }: Props) {
  const isRTL = appLang === 'ar';
  const [copied, setCopied] = useState(false);
  const T = (ar: string, en: string) => (isRTL ? ar : en);
  const lang = AI_LANGS.find(l => l.code === targetLang);
  const textRtl = !!lang?.rtl;

  const shell = isNight ? 'bg-black/90 border-white/10 text-white/90' : 'bg-white/95 border-black/10 text-neutral-900';
  const sub = isNight ? 'text-white/40' : 'text-black/45';
  const line = isNight ? 'border-white/10' : 'border-black/10';
  const skel = isNight ? 'bg-white/10' : 'bg-black/10';
  const markCls = isNight ? 'text-amber-300 bg-amber-400/10 border-b border-amber-400/60' : 'text-red-700 bg-red-600/10 border-b border-red-500/50';
  const srcCls = isNight ? 'text-amber-200/60' : 'text-red-800/60';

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
      case 'NOT_APPROVED': return T('الترجمة السياقية غير مفعّلة لحسابك بعد.', 'Contextual translation is not active on your account yet.');
      case 'SUSPENDED': {
        const d = state.until ? new Date(state.until).toLocaleDateString(isRTL ? 'ar' : 'en', { day: 'numeric', month: 'long' }) : '';
        return state.until
          ? T(`أُوقفت الترجمة مؤقتاً حتى ${d}. السبب أُرسل إلى بريدك.`, `Translation is paused until ${d}. The reason was sent to your email.`)
          : T('أُوقفت الترجمة لحسابك. السبب أُرسل إلى بريدك.', 'Translation has been stopped for your account. The reason was sent to your email.');
      }
      case 'NOT_CONFIGURED': return T('الخدمة قيد الإعداد. حاول لاحقاً.', 'The service is being set up. Try later.');
      case 'NETWORK': return T('تعذّر الاتصال. تحقق من الإنترنت وحاول ثانية.', 'Connection failed. Check your internet and retry.');
      default: return T('تعذّرت الترجمة. حاول مرة أخرى.', 'Translation failed. Please retry.');
    }
  })();
  const canRetry = state.error && ['BUSY', 'NETWORK', 'FAILED', 'UPSTREAM'].includes(state.error) || (state.error && !['USER_QUOTA', 'NOT_APPROVED', 'SUSPENDED', 'NOT_CONFIGURED', 'BUSY'].includes(state.error));

  // تظليل المصطلحات المحورية + وسم أصلها (مرة واحدة لكل مصطلح في الصفحة)
  const rendered = useMemo(() => {
    const paras = (state.text || '').split(/\n{2,}|\n/).map(s => s.trim()).filter(Boolean);
    const marks = (state.marks || []).filter(m => m.tgt && m.src);
    if (!marks.length) return paras.map((p, i) => <p key={i}>{p}</p>);
    const map = new Map(marks.map(m => [m.tgt, m.src]));
    const re = new RegExp(`(${[...map.keys()].sort((a, b) => b.length - a.length).map(escRe).join('|')})`, 'g');
    const tagged = new Set<string>();
    return paras.map((p, i) => (
      <p key={i}>
        {p.split(re).map((part, j) => {
          const src = map.get(part);
          if (!src) return <React.Fragment key={j}>{part}</React.Fragment>;
          const first = !tagged.has(part); tagged.add(part);
          return (
            <span key={j}>
              <span className={`${markCls} rounded-[3px] px-0.5 font-bold`}>{part}</span>
              {first && <bdi dir="auto" className={`${srcCls} text-[10px] font-bold mx-1`}>({src})</bdi>}
            </span>
          );
        })}
      </p>
    ));
  }, [state.text, state.marks, markCls, srcCls]);

  return (
    <MotionDiv
      initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 12 }} transition={{ duration: 0.18 }}
      onPointerDown={(e: any) => e.stopPropagation()} onTouchStart={(e: any) => e.stopPropagation()}
      className={`fixed z-[1500] inset-x-3 top-[76px] bottom-[132px] md:inset-x-auto md:left-1/2 md:-translate-x-1/2 md:w-[min(760px,92vw)] rounded-2xl border backdrop-blur-xl shadow-[0_10px_40px_rgba(0,0,0,0.5)] flex flex-col overflow-hidden ${shell}`}
      dir={isRTL ? 'rtl' : 'ltr'}
    >
      <div className={`flex items-center gap-2 px-3.5 py-2.5 border-b ${line}`}>
        <div className="w-7 h-7 rounded-lg bg-red-600/15 border border-red-600/30 flex items-center justify-center shrink-0"><Languages size={14} className="text-red-500" /></div>
        <div className="min-w-0 flex-1">
          <div className="text-[11px] font-black tracking-normal truncate">{T('ترجمة سياقية', 'Contextual translation')}</div>
          <div className={`text-[9px] font-bold truncate ${sub}`}>{T(`الصفحة ${page + 1}`, `Page ${page + 1}`)}{typeof state.remaining === 'number' ? ` · ${T(`متبقٍ اليوم ${state.remaining}`, `${state.remaining} left today`)}` : ''}</div>
        </div>
        <button onClick={onTogglePicker} className={`h-7 px-2.5 rounded-full border flex items-center gap-1 text-[10px] font-black ${picking ? 'border-red-500/60 text-red-500' : `${line} ${sub}`}`}>
          {lang?.name || T('اللغة', 'Language')}<ChevronDown size={11} className={picking ? 'rotate-180' : ''} />
        </button>
        {state.text && !picking && <button onClick={copy} className={`w-8 h-8 rounded-full flex items-center justify-center border ${line} ${sub}`}>{copied ? <Check size={14} className="text-emerald-500" /> : <Copy size={14} />}</button>}
        <button onClick={onClose} className={`w-8 h-8 rounded-full flex items-center justify-center border ${line} ${sub}`}><X size={14} /></button>
      </div>

      <div className="flex-1 overflow-y-auto px-4 py-3">
        {picking ? (
          <div className="space-y-3">
            <p className={`text-[11px] font-bold ${sub}`}>{T('ترجم إلى:', 'Translate into:')}</p>
            <div className="grid grid-cols-2 gap-2">
              {AI_LANGS.map(l => (
                <button key={l.code} onClick={() => onPick(l.code)}
                  className={`h-10 rounded-xl border text-[12px] font-black transition-all ${targetLang === l.code ? 'border-red-500/70 bg-red-600/15 text-red-500' : `${line} ${isNight ? 'text-white/70 hover:bg-white/5' : 'text-black/70 hover:bg-black/5'}`}`}>
                  {l.name}
                </button>
              ))}
            </div>
          </div>
        ) : state.loading ? (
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
          <div className="space-y-3 text-[13px] leading-7 font-medium" dir={textRtl ? 'rtl' : 'ltr'}>{rendered}</div>
        )}
      </div>

      {showTip && !picking && !state.loading && state.text && (
        <div className={`px-3.5 py-2 border-t text-[9px] font-bold ${line} ${sub}`}>{T('اضغط أيقونة الترجمة مرة أخرى لإخفاء الطبقة. المصطلحات المظلّلة مرفقة بأصلها.', 'Tap the translate icon again to hide this layer. Highlighted terms show their original.')}</div>
      )}
    </MotionDiv>
  );
}

