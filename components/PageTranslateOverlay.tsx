import React, { useEffect, useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { Languages, X, Copy, Check, RefreshCw, Loader2, ChevronDown } from 'lucide-react';
import { AI_LANGS, type AiMark } from '../services/aiTranslate';
import type { UserMark } from '../services/aiEmphasis';
import { BLOCK_TAG } from '../services/aiPageLayout';

const MotionDiv = motion.div as any;
const WIDE_QUERY = '(orientation: landscape) and (max-height: 600px)';   // هاتف مقلوب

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
  userMarks?: UserMark[];     // ما حدّده القارئ في الصفحة، بمقابله في الترجمة
  onClose: () => void;
  onRetry: () => void;
  onPick: (code: string) => void;
  onTogglePicker: () => void;
}



/** طبقة الترجمة فوق الصفحة: واضحة في الوضعين، والمصطلحات المحورية مظلّلة مع أصلها بلغة الكتاب */
export default function PageTranslateOverlay({ state, page, isNight, appLang, targetLang, picking, showTip, userMarks, onClose, onRetry, onPick, onTogglePicker }: Props) {
  const isRTL = appLang === 'ar';
  const [copied, setCopied] = useState(false);
  const T = (ar: string, en: string) => (isRTL ? ar : en);
  const [wide, setWide] = useState(() => !!window.matchMedia?.(WIDE_QUERY).matches);
  useEffect(() => {
    const mq = window.matchMedia?.(WIDE_QUERY);
    if (!mq) return;
    const on = () => setWide(mq.matches);
    mq.addEventListener?.('change', on);
    return () => mq.removeEventListener?.('change', on);
  }, []);
  const lang = AI_LANGS.find(l => l.code === targetLang);
  const textRtl = !!lang?.rtl;

  // زجاج مصنفر بألوان الهوية: الصفحة تبقى محسوسة خلفه، وورقة داخلية أعتم قليلاً لوضوح القراءة
  const shell = isNight ? 'border-white/[0.14] text-white/90' : 'border-white/70 text-neutral-900';
  const glass: React.CSSProperties = {
    background: isNight
      ? 'linear-gradient(155deg, rgba(255,255,255,0.10), rgba(0,10,0,0.55) 30%, rgba(0,10,0,0.60) 72%, rgba(220,38,38,0.14))'
      : 'linear-gradient(155deg, rgba(255,255,255,0.82), rgba(250,248,243,0.66) 45%, rgba(250,248,243,0.62) 75%, rgba(220,38,38,0.10))',
    backdropFilter: 'blur(22px) saturate(160%)', WebkitBackdropFilter: 'blur(22px) saturate(160%)',
    boxShadow: `inset 0 1px 0 rgba(255,255,255,${isNight ? 0.16 : 0.9}), 0 24px 60px rgba(0,0,0,0.55)`,
  };
  const sheet = isNight ? 'bg-black/30 border-white/[0.08]' : 'bg-white/55 border-white/80';
  const sub = isNight ? 'text-white/45' : 'text-black/45';
  const line = isNight ? 'border-white/[0.09]' : 'border-black/[0.08]';
  const skel = isNight ? 'bg-white/[0.09]' : 'bg-black/[0.07]';
  const markCls = isNight ? 'text-amber-300 border-b border-amber-400/50' : 'text-red-800 border-b border-red-700/40';
  const srcCls = isNight ? 'text-white/35' : 'text-black/40';
  const iconBtn = `w-8 h-8 shrink-0 rounded-full border flex items-center justify-center transition-colors ${isNight ? 'bg-white/[0.07] border-white/10 text-white/70 active:bg-white/20' : 'bg-white/60 border-white/80 text-black/60 active:bg-white'}`;

  const copy = async () => {
    if (!state.text) return;
    try { await navigator.clipboard.writeText(state.text.split('\n').map(l => l.replace(BLOCK_TAG, '')).join('\n\n')); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch { /* noop */ }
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

  const line_ = line;
  // تحديدات القارئ بلونها أولاً، ثم المصطلحات المحورية مع أصلها (مرة واحدة لكل مصطلح)
  const rendered = useMemo(() => {
    const full = state.text || '';
    type Span = { s: number; e: number; color?: string; src?: string };
    const spans: Span[] = [];
    const free = (s: number, e: number) => spans.every(x => e <= x.s || s >= x.e);
    for (const u of userMarks || []) {
      const s = full.indexOf(u.tgt);
      if (s >= 0 && free(s, s + u.tgt.length)) spans.push({ s, e: s + u.tgt.length, color: u.color });
    }
    const tagged = new Set<string>();
    const marks = (state.marks || []).filter(m => m.tgt && m.src).sort((a, b) => b.tgt.length - a.tgt.length);
    for (const m of marks) {
      for (let s = full.indexOf(m.tgt); s >= 0; s = full.indexOf(m.tgt, s + m.tgt.length)) {
        if (!free(s, s + m.tgt.length)) continue;
        spans.push({ s, e: s + m.tgt.length, src: tagged.has(m.tgt) ? '' : m.src }); tagged.add(m.tgt);
      }
    }
    spans.sort((a, b) => a.s - b.s);
    let from = 0;
    let noted = false;
    return full.split('\n').map((line, i) => {
      const tag = line.match(BLOCK_TAG);
      const start = from + (tag ? tag[0].length : 0), end = from + line.length; from = end + 1;
      if (!full.slice(start, end).trim()) return null;
      const out: React.ReactNode[] = [];
      let at = start;
      for (const sp of spans) {
        const s = Math.max(sp.s, start), e = Math.min(sp.e, end);
        if (e <= s) continue;
        if (s > at) out.push(full.slice(at, s));
        out.push(sp.color ? (
          <mark key={s} className="rounded-[3px] font-bold text-inherit" style={{ backgroundColor: `${sp.color}40`, boxShadow: `inset 0 -2px 0 ${sp.color}` }}>{full.slice(s, e)}</mark>
        ) : (
          <span key={s}>
            <span className={`${markCls} rounded-[3px] font-bold`}>{full.slice(s, e)}</span>
            {sp.src && e === sp.e && <bdi dir="auto" className={`${srcCls} text-[10px] font-bold mx-1`}>({sp.src})</bdi>}
          </span>
        ));
        at = e;
      }
      if (at < end) out.push(full.slice(at, end));
      // كل كتلة في موضعها كما في الكتاب
      switch (tag?.[1]) {
        case 'R': return <div key={i} dir="auto" className={`text-center text-[10px] font-bold tracking-wide pb-2 border-b ${line_} ${sub}`}>{out}</div>;
        case 'H': return <h3 key={i} dir="auto" className="text-center text-sm font-black leading-7 py-1">{out}</h3>;
        case 'N': {
          const first = !noted; noted = true;
          return (
            <React.Fragment key={i}>
              {first && <div className="pt-2"><div className="w-16 h-px bg-red-600/60" /></div>}
              <p dir="auto" className={`!mt-1.5 text-[11px] leading-6 text-start ${isNight ? 'text-white/55' : 'text-black/60'}`}>{out}</p>
            </React.Fragment>
          );
        }
        default: return <p key={i} dir="auto" className="text-start indent-4">{out}</p>;
      }
    });
  }, [state.text, state.marks, userMarks, markCls, srcCls, sub, line_, isNight]);

  return (
    <>
    {/* ضغطة خارج اللوحة (على صفحة القراءة) تعيدك للقراءة؛ تبتلع اللمسة فلا ترسم تحديداً. تبقى تحت الشريط العلوي (1100) */}
    <div className="fixed inset-0 z-[1050]" onPointerDown={(e) => e.stopPropagation()} onTouchStart={(e) => e.stopPropagation()} onClick={(e) => { e.stopPropagation(); onClose(); }} />
    <MotionDiv
      initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 16 }} transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
      onPointerDown={(e: any) => e.stopPropagation()} onTouchStart={(e: any) => e.stopPropagation()}
      style={glass}
      className={`fixed inset-x-3 mx-auto ${wide ? 'z-[2050] top-2 bottom-2 max-w-[640px] rounded-2xl' : 'z-[1500] top-[76px] bottom-[132px] max-w-[680px] rounded-3xl'} border flex flex-col overflow-hidden ${shell}`}
      dir={isRTL ? 'rtl' : 'ltr'}
    >
      <div className={`flex items-center gap-1.5 ps-5 pe-3 ${wide ? 'py-1.5' : 'py-2.5'}`}>
        <span className="w-[3px] h-6 rounded-full bg-red-600 shadow-[0_0_10px_rgba(220,38,38,0.8)] shrink-0 me-1.5" />
        <div className="min-w-0 flex-1">
          <div className="text-xs font-black truncate">{T('ترجمة سياقية', 'Contextual translation')}</div>
          <div className={`text-[10px] font-bold truncate ${sub}`}>{T(`الصفحة ${page + 1}`, `Page ${page + 1}`)}{wide && typeof state.remaining === 'number' ? ` · ${T(`متبقٍ اليوم ${state.remaining}`, `${state.remaining} left today`)}` : ''}</div>
        </div>
        <button onClick={onTogglePicker} className={`h-8 px-3 rounded-full border flex items-center gap-1 text-[10px] font-black ${picking ? 'text-white bg-red-600 border-red-500' : isNight ? 'bg-white/[0.07] border-white/10 text-white/70' : 'bg-white/60 border-white/80 text-black/60'}`}>
          {lang?.name || T('اللغة', 'Language')}<ChevronDown size={12} className={`transition-transform ${picking ? 'rotate-180' : ''}`} />
        </button>
        {state.text && !picking && <button onClick={copy} aria-label={T('نسخ', 'Copy')} className={iconBtn}>{copied ? <Check size={15} className="text-emerald-500" /> : <Copy size={15} />}</button>}
        <button onClick={onClose} aria-label={T('إغلاق', 'Close')} className={iconBtn}><X size={16} /></button>
      </div>

      <div className={`flex-1 min-h-0 overflow-y-auto overscroll-contain mx-2 rounded-2xl border ${sheet} ${state.text && !picking && !state.loading && !wide && (showTip || typeof state.remaining === 'number') ? '' : 'mb-2'} ${wide ? 'px-6 py-3' : 'px-4 py-4'}`}>
        {picking ? (
          <div>
            <p className={`text-[10px] font-black mb-1 ${sub}`}>{T('ترجم إلى', 'Translate into')}</p>
            <div className={`grid gap-x-5 ${wide ? 'grid-cols-4' : 'grid-cols-2'}`}>
              {AI_LANGS.map(l => (
                <button key={l.code} onClick={() => onPick(l.code)}
                  className={`h-11 border-b flex items-center justify-between text-xs font-bold ${line} ${targetLang === l.code ? 'text-red-500' : ''}`}>
                  <bdi>{l.name}</bdi>{targetLang === l.code && <Check size={14} />}
                </button>
              ))}
            </div>
          </div>
        ) : state.loading ? (
          <div className="space-y-6">
            <div className={`flex items-center gap-2 text-[10px] font-bold ${sub}`}><Loader2 size={12} className="animate-spin text-red-500" />{T('جارٍ إعداد الترجمة…', 'Preparing the translation…')}</div>
            {[[100, 94, 98, 62], [96, 100, 90, 97, 48]].map((group, g) => (
              <div key={g} className="space-y-3.5">
                {group.map((w, i) => <div key={i} className={`h-2 rounded-full animate-pulse ${skel}`} style={{ width: `${w}%` }} />)}
              </div>
            ))}
          </div>
        ) : state.error ? (
          <div className="h-full flex flex-col items-center justify-center text-center gap-4 px-4">
            <p className="text-xs font-bold leading-7 text-amber-500">{errMsg}</p>
            {canRetry && <button onClick={onRetry} className="h-9 px-5 rounded-full bg-red-600 text-white text-[10px] font-black flex items-center gap-2"><RefreshCw size={12} />{T('إعادة المحاولة', 'Retry')}</button>}
          </div>
        ) : state.empty ? (
          <p className={`h-full flex items-center justify-center text-center text-xs font-bold leading-7 ${sub}`}>{T('لا يوجد نص قابل للترجمة في هذه الصفحة.', 'There is no translatable text on this page.')}</p>
        ) : (
          <div className="space-y-3 text-[13px] leading-8 font-medium select-text" dir={textRtl ? 'rtl' : 'ltr'}>{rendered}</div>
        )}
      </div>

      {!wide && !picking && !state.loading && state.text && (showTip || typeof state.remaining === 'number') && (
        <div className={`px-5 py-2 flex items-center justify-between gap-3 text-[10px] font-bold ${sub}`}>
          <span className="truncate">{showTip ? T('اضغط خارج اللوحة للعودة إلى القراءة', 'Tap outside to return to reading') : ''}</span>
          {typeof state.remaining === 'number' && <span className="shrink-0 tabular-nums">{T(`متبقٍ اليوم ${state.remaining}`, `${state.remaining} left today`)}</span>}
        </div>
      )}
    </MotionDiv>
    </>
  );
}
