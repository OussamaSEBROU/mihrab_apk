import React, { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { X, Languages, Loader2, Check, Clock, RefreshCw } from 'lucide-react';
import { AI_STATE_EVENT, getAiState, refreshAiStatus, requestAiAccess, type AiState } from '../services/aiTranslate';

const MotionDiv = motion.div as any;

/** قائمة الانتظار للترجمة الذكية: نموذج قصير → إيميل لفريق التطبيق → تفعيل بزر منه */
export default function AiAccessModal({ lang, onClose }: { lang: 'ar' | 'en'; onClose: () => void }) {
  const isRTL = lang === 'ar';
  const [st, setSt] = useState<AiState>(getAiState());
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  useEffect(() => {
    const on = (e: any) => setSt(e.detail as AiState);
    window.addEventListener(AI_STATE_EVENT, on);
    refreshAiStatus();
    return () => window.removeEventListener(AI_STATE_EVENT, on);
  }, []);

  const T = (ar: string, en: string) => (isRTL ? ar : en);
  const input = 'w-full bg-black/40 border border-white/10 rounded-xl px-4 py-3 text-white placeholder-white/30 focus:outline-none focus:border-amber-500/50 transition-all text-sm font-bold';
  const validEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());

  const submit = async () => {
    if (busy || name.trim().length < 2 || !validEmail) return;
    setBusy(true); setErr('');
    const r = await requestAiAccess(name.trim(), email.trim(), note.trim());
    setBusy(false);
    if (!r.ok) setErr(r.error === 'NETWORK'
      ? T('تعذّر الاتصال بالخادم، حاول بعد قليل', 'Could not reach the server, try again shortly')
      : T('تعذّر إرسال الطلب، حاول مرة أخرى', 'Could not send the request, try again'));
  };
  const recheck = async () => { setBusy(true); await refreshAiStatus(); setBusy(false); };

  const waiting = st.status === 'pending' || st.status === 'later';

  return (
    <div className="fixed inset-0 z-[13500] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4" dir={isRTL ? 'rtl' : 'ltr'}>
      <MotionDiv initial={{ opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }}
        className="w-full max-w-sm max-h-[90vh] overflow-y-auto bg-[#050a05] border border-white/10 rounded-2xl p-5 space-y-4 shadow-2xl">
        <div className="flex items-start gap-3">
          <div className="w-9 h-9 rounded-xl bg-red-600/15 border border-red-600/30 flex items-center justify-center shrink-0"><Languages size={16} className="text-red-500" /></div>
          <div className="min-w-0 flex-1">
            <div className="text-white font-black text-sm">{T('الترجمة الذكية', 'Smart Translation')}</div>
            <div className="text-white/40 text-[10px] font-bold">{T('ترجمة سياقية لصفحات كتبك الأجنبية', 'Contextual translation for your foreign-language books')}</div>
          </div>
          <button onClick={onClose} className="p-2 rounded-full bg-white/5 text-white/50"><X size={14} /></button>
        </div>

        {st.status === 'approved' ? (
          <div className="space-y-3">
            <div className="flex items-center gap-2 text-emerald-400 text-xs font-black"><Check size={14} />{T('الترجمة الذكية مفعّلة لك', 'Smart translation is active for you')}</div>
            <p className="text-white/60 text-[11px] font-bold leading-relaxed">{T('افتح أي كتاب أجنبي واضغط أيقونة الترجمة أعلى القارئ لترجمة الصفحة الحالية.', 'Open any foreign-language book and tap the translate icon at the top of the reader.')}</p>
            {typeof st.remaining === 'number' && <p className="text-white/30 text-[10px] font-bold">{T(`المتبقي اليوم: ${st.remaining} من ${st.limit ?? ''} صفحة`, `Left today: ${st.remaining} of ${st.limit ?? ''} pages`)}</p>}
          </div>
        ) : waiting ? (
          <div className="space-y-3">
            <div className="flex items-center gap-2 text-amber-400 text-xs font-black"><Clock size={14} />{T('طلبك في قائمة الانتظار', 'Your request is on the waiting list')}</div>
            <p className="text-white/60 text-[11px] font-bold leading-relaxed">{T('نراجع الطلبات تباعاً لحماية الخدمة من الضغط. سيصلك إشعار هنا فور التفعيل.', 'We review requests in turn to keep the service stable. You will be notified here once it is active.')}</p>
            <button onClick={recheck} disabled={busy} className="h-9 px-4 rounded-xl bg-white/5 border border-white/10 text-white/70 text-[11px] font-black flex items-center gap-2 disabled:opacity-50">
              {busy ? <Loader2 size={13} className="animate-spin" /> : <RefreshCw size={13} />}{T('تحقق الآن', 'Check now')}
            </button>
          </div>
        ) : (
          <div className="space-y-2.5">
            {st.status === 'rejected' && <p className="text-red-400 text-[11px] font-bold">{T('لم يُقبل طلبك السابق. يمكنك إرسال طلب جديد.', 'Your previous request was not accepted. You can send a new one.')}</p>}
            <p className="text-white/50 text-[11px] font-bold leading-relaxed">{T('الخدمة تجريبية ومحدودة المقاعد. أرسل طلبك وسنفعّلها لك عند توفر مقعد.', 'The service is in limited preview. Send your request and we will activate it when a seat is free.')}</p>
            <input className={input} value={name} onChange={e => setName(e.target.value)} placeholder={T('اسمك', 'Your name')} />
            <input className={input} value={email} onChange={e => setEmail(e.target.value)} placeholder={T('بريدك الإلكتروني', 'Your email')} inputMode="email" autoCapitalize="none" dir="ltr" />
            <input className={input} value={note} onChange={e => setNote(e.target.value)} placeholder={T('لماذا تحتاجها؟ (اختياري)', 'Why do you need it? (optional)')} maxLength={300} />
            {err && <p className="text-red-400 text-[11px] font-bold">{err}</p>}
            <button onClick={submit} disabled={busy || name.trim().length < 2 || !validEmail}
              className="w-full h-11 rounded-xl bg-red-600 text-white text-xs font-black flex items-center justify-center gap-2 disabled:opacity-40">
              {busy && <Loader2 size={14} className="animate-spin" />}{T('إرسال الطلب', 'Send request')}
            </button>
          </div>
        )}
      </MotionDiv>
    </div>
  );
}
