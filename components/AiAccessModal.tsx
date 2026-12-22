import React, { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { X, Languages, Loader2, Check, Clock, RefreshCw, PauseCircle, MailCheck } from 'lucide-react';
import { AI_STATE_EVENT, getAiConfig, getAiState, refreshAiStatus, requestAiAccess, sendEmailCode, type AiState } from '../services/aiTranslate';

const MotionDiv = motion.div as any;

/** الترجمة السياقية بالذكاء الاصطناعي: قائمة الانتظار (بريد مؤكَّد برمز) → قرار من فريق التطبيق → تفعيل */
export default function AiAccessModal({ lang, onClose }: { lang: 'ar' | 'en'; onClose: () => void }) {
  const isRTL = lang === 'ar';
  const T = (ar: string, en: string) => (isRTL ? ar : en);
  const [st, setSt] = useState<AiState>(getAiState());
  const [verify, setVerify] = useState<boolean | null>(null);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [note, setNote] = useState('');
  const [code, setCode] = useState('');
  const [step, setStep] = useState<'form' | 'code'>('form');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [wait, setWait] = useState(0);
  const timer = useRef<number | undefined>(undefined);

  useEffect(() => {
    const on = (e: any) => setSt(e.detail as AiState);
    window.addEventListener(AI_STATE_EVENT, on);
    refreshAiStatus();
    getAiConfig().then(c => setVerify(c.verify));
    return () => { window.removeEventListener(AI_STATE_EVENT, on); window.clearInterval(timer.current); };
  }, []);

  const startWait = (sec: number) => {
    setWait(sec); window.clearInterval(timer.current);
    timer.current = window.setInterval(() => setWait(w => { if (w <= 1) { window.clearInterval(timer.current); return 0; } return w - 1; }), 1000);
  };

  const input = 'w-full bg-black/40 border border-white/10 rounded-xl px-4 py-3 text-white placeholder-white/30 focus:outline-none focus:border-amber-500/50 transition-all text-sm font-bold';
  const em = email.trim().toLowerCase();
  const validEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(em);
  const formOk = name.trim().length >= 2 && validEmail;

  const netErr = (e?: string) => e === 'NETWORK' ? T('تعذّر الاتصال بالخادم، حاول بعد قليل', 'Could not reach the server, try again shortly') : T('تعذّر إكمال العملية، حاول مرة أخرى', 'Could not complete the request, try again');

  const sendCode = async () => {
    if (busy || !formOk || wait > 0) return;
    setBusy(true); setErr('');
    const r = await sendEmailCode(name.trim(), em);
    setBusy(false);
    if (r.ok) { setStep('code'); setCode(''); startWait(60); return; }
    if (r.error === 'WAIT') { startWait(r.retryAfterSec || 60); setStep('code'); return; }
    setErr(r.error === 'MAIL_FAILED' ? T('تعذّر إرسال الرمز إلى هذا البريد. تأكد من كتابته بدقة.', 'We could not send a code to this address. Please check it is correct.') : netErr(r.error));
  };

  const submit = async () => {
    if (busy || !formOk || (verify && code.trim().length !== 6)) return;
    setBusy(true); setErr('');
    const r = await requestAiAccess(name.trim(), em, note.trim(), code.trim());
    setBusy(false);
    if (r.ok) return;
    if (r.error === 'BAD_CODE') setErr(T('الرمز غير صحيح. تأكد منه وأعد المحاولة.', 'The code is not correct. Please check it and try again.'));
    else if (r.error === 'CODE_LOCKED') { setErr(T('تجاوزت عدد المحاولات. اطلب رمزاً جديداً.', 'Too many attempts. Please request a new code.')); setStep('form'); }
    else if (r.error === 'CODE_REQUIRED') { setErr(T('انتهت صلاحية الرمز. اطلب رمزاً جديداً.', 'The code has expired. Please request a new one.')); setStep('form'); }
    else setErr(netErr(r.error));
  };
  const recheck = async () => { setBusy(true); await refreshAiStatus(); setBusy(false); };

  const waiting = st.status === 'pending' || st.status === 'later';
  const reasonText: Record<string, [string, string]> = {
    heavy: ['استهلاك مرتفع مقارنة بالحصّة المشتركة', 'very high usage compared with the shared allowance'],
    capacity: ['ضغط مؤقت على الخدمة', 'temporary pressure on the service'],
    policy: ['استعمال لا يتوافق مع الغرض من الخدمة', 'usage that does not match the intended use'],
    maintenance: ['صيانة الخدمة', 'service maintenance'],
    other: ['أسباب تشغيلية', 'operational reasons'],
  };

  return (
    <div className="fixed inset-0 z-[13500] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4" dir={isRTL ? 'rtl' : 'ltr'}>
      <MotionDiv initial={{ opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }}
        className="w-full max-w-sm max-h-[90vh] overflow-y-auto bg-[#050a05] border border-white/10 rounded-2xl p-5 space-y-4 shadow-2xl">
        <div className="flex items-start gap-3">
          <div className="w-9 h-9 rounded-xl bg-red-600/15 border border-red-600/30 flex items-center justify-center shrink-0"><Languages size={16} className="text-red-500" /></div>
          <div className="min-w-0 flex-1">
            <div className="text-white font-black text-sm leading-snug">{T('الترجمة السياقية بالذكاء الاصطناعي', 'Contextual AI Translation')}</div>
            <div className="text-white/40 text-[10px] font-bold">{T('تُترجم الصفحة بحسب سياق الكتاب ومصطلحاته', 'Pages translated in the context of the book and its terminology')}</div>
          </div>
          <button onClick={onClose} className="p-2 rounded-full bg-white/5 text-white/50"><X size={14} /></button>
        </div>

        {st.status === 'approved' ? (
          <div className="space-y-3">
            <div className="flex items-center gap-2 text-emerald-400 text-xs font-black"><Check size={14} />{T('الخدمة مفعّلة لك', 'The service is active for you')}</div>
            <p className="text-white/60 text-[11px] font-bold leading-relaxed">{T('افتح أي كتاب أجنبي واضغط أيقونة الترجمة أعلى القارئ، واختر لغتك مرة واحدة.', 'Open any foreign-language book, tap the translate icon at the top of the reader and pick your language once.')}</p>
            {typeof st.remaining === 'number' && <p className="text-white/30 text-[10px] font-bold">{T(`المتبقي اليوم: ${st.remaining} من ${st.limit ?? ''} صفحة`, `Left today: ${st.remaining} of ${st.limit ?? ''} pages`)}</p>}
          </div>
        ) : st.status === 'suspended' ? (
          <div className="space-y-3">
            <div className="flex items-center gap-2 text-amber-400 text-xs font-black"><PauseCircle size={14} />{T('الخدمة موقوفة لحسابك', 'The service is paused on your account')}</div>
            <p className="text-white/60 text-[11px] font-bold leading-relaxed">
              {st.until
                ? T(`ستُستأنف تلقائياً بعد ${new Date(st.until).toLocaleString('ar', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })}.`, `It will resume automatically after ${new Date(st.until).toLocaleString('en', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })}.`)
                : T('أُوقفت الخدمة لحسابك.', 'The service has been stopped on your account.')}
              {' '}{T('السبب: ', 'Reason: ')}{(reasonText[st.reason || 'other'] || reasonText.other)[isRTL ? 0 : 1]}. {T('أرسلنا التفاصيل إلى بريدك.', 'We emailed you the details.')}
            </p>
            <button onClick={recheck} disabled={busy} className="h-9 px-4 rounded-xl bg-white/5 border border-white/10 text-white/70 text-[11px] font-black flex items-center gap-2 disabled:opacity-50">
              {busy ? <Loader2 size={13} className="animate-spin" /> : <RefreshCw size={13} />}{T('تحقق الآن', 'Check now')}
            </button>
          </div>
        ) : waiting ? (
          <div className="space-y-3">
            <div className="flex items-center gap-2 text-amber-400 text-xs font-black"><Clock size={14} />{T('طلبك في قائمة الانتظار', 'Your request is on the waiting list')}</div>
            <p className="text-white/60 text-[11px] font-bold leading-relaxed">{T('نراجع الطلبات تباعاً لحماية الخدمة من الضغط. سيصلك إشعار هنا ورسالة على بريدك فور القرار.', 'We review requests in turn to keep the service stable. You will be notified here and by email as soon as there is a decision.')}</p>
            <button onClick={recheck} disabled={busy} className="h-9 px-4 rounded-xl bg-white/5 border border-white/10 text-white/70 text-[11px] font-black flex items-center gap-2 disabled:opacity-50">
              {busy ? <Loader2 size={13} className="animate-spin" /> : <RefreshCw size={13} />}{T('تحقق الآن', 'Check now')}
            </button>
          </div>
        ) : step === 'code' ? (
          <div className="space-y-3">
            <div className="flex items-center gap-2 text-white text-xs font-black"><MailCheck size={14} className="text-emerald-400" />{T('أدخل رمز التأكيد', 'Enter the confirmation code')}</div>
            <p className="text-white/50 text-[11px] font-bold leading-relaxed">{T('أرسلنا رمزاً من 6 أرقام إلى', 'We sent a 6-digit code to')} <span dir="ltr" className="text-white/80">{em}</span></p>
            <input className={`${input} text-center tracking-[0.5em] text-lg`} value={code} onChange={e => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} inputMode="numeric" maxLength={6} placeholder="••••••" dir="ltr" autoFocus />
            {err && <p className="text-red-400 text-[11px] font-bold">{err}</p>}
            <button onClick={submit} disabled={busy || code.length !== 6} className="w-full h-11 rounded-xl bg-red-600 text-white text-xs font-black flex items-center justify-center gap-2 disabled:opacity-40">
              {busy && <Loader2 size={14} className="animate-spin" />}{T('تأكيد وإرسال الطلب', 'Confirm and send request')}
            </button>
            <div className="flex items-center justify-between text-[10px] font-bold">
              <button onClick={() => { setStep('form'); setErr(''); }} className="text-white/40 underline underline-offset-4">{T('تغيير البريد', 'Change email')}</button>
              <button onClick={sendCode} disabled={busy || wait > 0} className="text-amber-400 disabled:text-white/25">{wait > 0 ? T(`إعادة الإرسال بعد ${wait} ث`, `Resend in ${wait}s`) : T('إعادة إرسال الرمز', 'Resend code')}</button>
            </div>
          </div>
        ) : (
          <div className="space-y-2.5">
            {st.status === 'rejected' && <p className="text-red-400 text-[11px] font-bold">{T('لم يُقبل طلبك السابق. يمكنك إرسال طلب جديد.', 'Your previous request was not accepted. You can send a new one.')}</p>}
            <p className="text-white/50 text-[11px] font-bold leading-relaxed">{T('الخدمة تجريبية ومحدودة المقاعد. أرسل طلبك وسنُعلمك بالقرار على بريدك.', 'The service is in limited preview. Send your request and we will email you the decision.')}</p>
            <input className={input} value={name} onChange={e => setName(e.target.value)} placeholder={T('اسمك', 'Your name')} />
            <input className={input} value={email} onChange={e => setEmail(e.target.value)} placeholder={T('بريدك الإلكتروني', 'Your email')} inputMode="email" autoCapitalize="none" autoCorrect="off" dir="ltr" />
            {email.length > 3 && !validEmail && <p className="text-amber-400 text-[10px] font-bold">{T('اكتب البريد بصيغة صحيحة مثل name@example.com', 'Enter a valid address such as name@example.com')}</p>}
            <input className={input} value={note} onChange={e => setNote(e.target.value)} placeholder={T('لماذا تحتاجها؟ (اختياري)', 'Why do you need it? (optional)')} maxLength={300} />
            {err && <p className="text-red-400 text-[11px] font-bold">{err}</p>}
            {verify === null ? (
              <div className="h-11 flex items-center justify-center"><Loader2 size={16} className="animate-spin text-white/40" /></div>
            ) : (
              <button onClick={verify ? sendCode : submit} disabled={busy || !formOk}
                className="w-full h-11 rounded-xl bg-red-600 text-white text-xs font-black flex items-center justify-center gap-2 disabled:opacity-40">
                {busy && <Loader2 size={14} className="animate-spin" />}{verify ? T('إرسال رمز التأكيد إلى بريدي', 'Send a confirmation code to my email') : T('إرسال الطلب', 'Send request')}
              </button>
            )}
          </div>
        )}
      </MotionDiv>
    </div>
  );
}

