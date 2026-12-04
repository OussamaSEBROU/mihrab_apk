// تذكيرات عابرة داخل المحراب: «انضمّ فلان إلى منافستك» (للأدمن) و«قُبل طلبك في نادي …» (للمنضمّ).
// تظهر شريطاً صغيراً أعلى الشاشة ثم تختفي وحدها (5 ثوانٍ) دون أن تحجب الواجهة.
// الفحص عند الفتح ثم كل دقيقتين والتطبيق ظاهر؛ لا إشعار نظام والتطبيق مغلق.
import React, { useEffect, useRef, useState } from 'react';
import { UserPlus, CheckCircle2 } from 'lucide-react';
import { AnimatePresence, motion } from 'framer-motion';
import { challengeService } from '../services/challengeService';
import { NOTICE_EVENT, NoticeDetail, pushNotice, checkAcceptedJoins } from '../services/joinInbox';

const MotionDiv = motion.div as any;
const SHOW_MS = 5000;

const JoinNotice: React.FC<{ lang: 'ar' | 'en' }> = ({ lang }) => {
  const isRTL = lang === 'ar';
  const [queue, setQueue] = useState<NoticeDetail[]>([]);
  const busy = useRef(false);

  useEffect(() => {
    const h = (e: Event) => setQueue(q => [...q, (e as CustomEvent<NoticeDetail>).detail]);
    window.addEventListener(NOTICE_EVENT, h);
    return () => window.removeEventListener(NOTICE_EVENT, h);
  }, []);

  useEffect(() => {
    let alive = true;
    const run = async () => {
      if (busy.current || document.hidden) return;
      busy.current = true;
      try {
        const accepted = await checkAcceptedJoins();
        for (const name of accepted) {
          if (!alive) return;
          pushNotice({ kind: 'accepted', title: isRTL ? 'قُبل طلب انضمامك' : 'Your join request was accepted', sub: name });
        }
        const found = await challengeService.checkNewJoiners();
        for (const f of found) {
          if (!alive) return;
          const who = f.names.length > 2 ? `${f.names.slice(0, 2).join('، ')} +${f.names.length - 2}` : f.names.join(isRTL ? ' و ' : ' & ');
          pushNotice({
            kind: 'joined',
            title: isRTL ? `انضمّ ${who} إلى منافستك` : `${who} joined your competition`,
            sub: `${f.clubName ? f.clubName + ' · ' : ''}${f.bookTitle}`,
          });
        }
      } catch {} finally { busy.current = false; }
    };
    const first = setTimeout(run, 6000);
    const iv = setInterval(run, 120000);
    return () => { alive = false; clearTimeout(first); clearInterval(iv); };
  }, [isRTL]);

  // كل تذكير يُعرض 5 ثوانٍ ثم يُزال، والتالي بعده
  const head = queue[0];
  useEffect(() => {
    if (!head) return;
    const t = setTimeout(() => setQueue(q => q.slice(1)), SHOW_MS);
    return () => clearTimeout(t);
  }, [head]);

  return (
    <div className="fixed left-0 right-0 z-[13000] flex justify-center px-4 pointer-events-none"
      style={{ top: 'calc(env(safe-area-inset-top, 0px) + 12px)' }} dir={isRTL ? 'rtl' : 'ltr'}>
      <AnimatePresence mode="wait">
        {head && (
          <MotionDiv
            key={queue.length + head.title + (head.sub || '')}
            initial={{ opacity: 0, y: -24, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -16 }}
            transition={{ duration: 0.25 }}
            className="pointer-events-auto max-w-sm w-full bg-black/85 backdrop-blur-xl border border-emerald-500/25 px-3 py-2.5 rounded-2xl shadow-xl flex items-center gap-3"
            onClick={() => setQueue(q => q.slice(1))}
          >
            <div className="bg-emerald-600/20 p-1.5 rounded-full shrink-0">
              {head.kind === 'accepted' ? <CheckCircle2 size={16} className="text-emerald-400" /> : <UserPlus size={16} className="text-emerald-400" />}
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-white font-black text-xs truncate">{head.title}</div>
              {head.sub && <div className="text-white/50 text-[10px] truncate">{head.sub}</div>}
            </div>
            {queue.length > 1 && <span className="text-emerald-400/70 text-[10px] font-bold shrink-0">+{queue.length - 1}</span>}
          </MotionDiv>
        )}
      </AnimatePresence>
    </div>
  );
};

export default JoinNotice;
