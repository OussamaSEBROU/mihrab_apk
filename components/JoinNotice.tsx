// إشعار داخل التطبيق للأدمن/المنظّم فقط: «انضمّ فلان إلى منافستك».
// يفحص منافساتي التي أنظّمها عند الفتح ثم كل دقيقتين (والتطبيق ظاهر). لا يرسل إشعار نظام والتطبيق مغلق.
import React, { useEffect, useRef, useState } from 'react';
import { UserPlus, X } from 'lucide-react';
import { challengeService } from '../services/challengeService';

interface Notice { id: string; names: string[]; bookTitle: string; clubName: string }

const JoinNotice: React.FC<{ lang: 'ar' | 'en' }> = ({ lang }) => {
  const isRTL = lang === 'ar';
  const [items, setItems] = useState<Notice[]>([]);
  const busy = useRef(false);

  useEffect(() => {
    let alive = true;
    const run = async () => {
      if (busy.current || document.hidden) return;
      busy.current = true;
      try {
        const found = await challengeService.checkNewJoiners();
        if (alive && found.length) {
          setItems(prev => [...prev, ...found.map(f => ({ ...f, id: Math.random().toString(36).slice(2) }))]);
        }
      } catch {} finally { busy.current = false; }
    };
    const first = setTimeout(run, 6000);
    const iv = setInterval(run, 120000);
    return () => { alive = false; clearTimeout(first); clearInterval(iv); };
  }, []);

  if (!items.length) return null;
  const n = items[0];
  const who = n.names.length > 2 ? `${n.names.slice(0, 2).join('، ')} +${n.names.length - 2}` : n.names.join(isRTL ? ' و ' : ' & ');
  const close = () => setItems(prev => prev.slice(1));

  return (
    <div
      dir={isRTL ? 'rtl' : 'ltr'}
      className="fixed left-4 right-4 z-[13000] bg-black/90 backdrop-blur-xl border border-emerald-500/25 p-4 rounded-2xl shadow-2xl flex items-start gap-3"
      style={{ top: 'calc(env(safe-area-inset-top, 0px) + 16px)' }}
    >
      <div className="bg-emerald-600/20 p-2 rounded-full shrink-0"><UserPlus size={18} className="text-emerald-400" /></div>
      <div className="flex-1 min-w-0">
        <h4 className="text-white font-black text-sm truncate">{isRTL ? `انضمّ ${who} إلى منافستك` : `${who} joined your competition`}</h4>
        <p className="text-white/50 text-xs mt-0.5 truncate">{n.clubName ? `${n.clubName} · ` : ''}{n.bookTitle}</p>
        {items.length > 1 && <p className="text-emerald-400/70 text-[10px] font-bold mt-1">+{items.length - 1}</p>}
      </div>
      <button onClick={close} className="text-white/40 shrink-0" aria-label="close"><X size={16} /></button>
    </div>
  );
};

export default JoinNotice;
