// زر تنزيل QR الدعوة + ملاحظة بسيطة بجانبه (يُستعمل عند إنشاء النادي/المنافسة وفي الصدارة)
import React, { useState, useCallback } from 'react';
import { QrCode, Loader2 } from 'lucide-react';
import { saveAndShareQr, QrKind } from '../services/inviteQr';

interface Props {
  isRTL: boolean;
  getLink: () => Promise<string | null>;
  title: string;
  subtitle?: string;
  className?: string;
  kind?: QrKind;
}

export const InviteQrButton: React.FC<Props> = ({ isRTL, getLink, title, subtitle, className, kind }) => {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(false);
  const run = useCallback(async () => {
    if (busy) return;
    setBusy(true); setErr(false);
    try {
      const link = await getLink();
      if (!link) { setErr(true); return; }
      await saveAndShareQr(link, title, subtitle, kind);
    } catch { setErr(true); }
    finally { setBusy(false); }
  }, [busy, getLink, title, subtitle, kind]);

  return (
    <div className={`flex items-center gap-2 ${className || ''}`}>
      <button
        onClick={run}
        disabled={busy}
        aria-label="Download QR"
        className="flex items-center gap-2 px-4 h-10 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-400 hover:bg-amber-500/20 transition-all active:scale-95 disabled:opacity-60 whitespace-nowrap shrink-0"
      >
        {busy ? <Loader2 size={13} className="animate-spin" /> : <QrCode size={13} />}
        <span dir="ltr" className="text-[11px] font-black tracking-wide">Download QR</span>
      </button>
      <span className={`text-[9px] font-bold leading-snug min-w-0 ${err ? 'text-red-400' : 'text-white/40'}`}>
        {err
          ? (isRTL ? 'تعذّر إنشاء الصورة — تحقق من الاتصال' : 'Could not create the image — check your connection')
          : (isRTL ? 'صورة تحمل رابط الدعوة: أرسلها ليرفعها المنضم عند الانضمام' : 'An image with the invite link: send it so the new member can upload it to join')}
      </span>
    </div>
  );
};
