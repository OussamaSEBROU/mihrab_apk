// عرض «أضاف النادي منافسة جديدة» للمنضم: نعم → اختيار الرف → تحميل الكتاب من سحابة النادي
// → يُضاف لمحرابه بنفس اسم الأدمن → ينضم للمنافسة → يُفتح الكتاب على لوحة الصدارة.
// إن لم تتوفر نسخة سحابية (أو فشل التحميل) يختار المنضم الملف نفسه من جهازه ويُتحقَّق من مطابقته.
import React, { useEffect, useRef, useState, useCallback } from 'react';
import { Trophy, Download, Loader2, X, FileUp } from 'lucide-react';
import { AnimatePresence, motion } from 'framer-motion';
import type { Book, ShelfData } from '../types';
import { challengeService } from '../services/challengeService';
import { readingClubAuth } from '../services/readingClubAuth';
import { computeFileHash } from '../services/pdfStorage';
import {
  BookOffer, checkBookOffers, dismissOffer, syncBookFiles, downloadClubBookFile, SYNC_FILES_EVENT,
} from '../services/clubBookOffers';
import { COUNTRIES } from './ChallengeModal';

const MotionDiv = motion.div as any;

export interface ClubBookImportResult { ok: boolean; book?: Book; error?: string }
interface Props {
  lang: 'ar' | 'en';
  shelves: ShelfData[];
  onImport: (data: ArrayBuffer, entry: BookOffer['entry'], shelfId: string, newShelfName?: string) => Promise<ClubBookImportResult>;
  onOpenBook: (book: Book) => void;
  /** true حين يكون المستخدم في الرف (لا قارئ مفتوح): الرفع للسحابة الثقيل لا يجري أثناء القراءة */
  idle: boolean;
}

const ClubBookOfferInner: React.FC<Props> = ({ lang, shelves, onImport, onOpenBook, idle }) => {
  const isRTL = lang === 'ar';
  const [queue, setQueue] = useState<BookOffer[]>([]);
  const [open, setOpen] = useState(false);              // نافذة الإعداد (بعد «نعم»)
  const [shelfId, setShelfId] = useState('default');
  const [newShelf, setNewShelf] = useState('');
  const [name, setName] = useState('');
  const [country, setCountry] = useState('');
  const [busy, setBusy] = useState(false);
  const [pct, setPct] = useState(0);
  const [err, setErr] = useState('');
  const [needFile, setNeedFile] = useState(false);
  const checking = useRef(false);
  const idleRef = useRef(idle);
  idleRef.current = idle;
  const syncPending = useRef(true);
  const trySync = useCallback(() => { if (idleRef.current && !document.hidden) { syncPending.current = false; syncBookFiles(); } else syncPending.current = true; }, []);
  useEffect(() => { if (idle && syncPending.current) { const t = setTimeout(trySync, 4000); return () => clearTimeout(t); } }, [idle, trySync]);

  const head = queue[0];
  const identity = challengeService.getIdentity();

  const run = useCallback(async () => {
    if (checking.current || document.hidden) return;
    checking.current = true;
    try {
      trySync();   // الأدمن: رفع نسخ كتب المنافسات للسحابة (فقط وهو في الرف لا أثناء القراءة)
      const found = await checkBookOffers();
      setQueue(q => (q.length && open ? q : found));
    } catch { /* غير حاجب */ } finally { checking.current = false; }
  }, [open, trySync]);

  useEffect(() => {
    const first = setTimeout(run, 8000);
    const iv = setInterval(run, 5 * 60 * 1000);
    const h = () => { trySync(); };
    window.addEventListener(SYNC_FILES_EVENT, h);
    return () => { clearTimeout(first); clearInterval(iv); window.removeEventListener(SYNC_FILES_EVENT, h); };
  }, [run, trySync]);

  useEffect(() => {
    if (!open) return;
    setShelfId(shelves.some(s => s.id === 'default') ? 'default' : (shelves[0]?.id || 'default'));
    setNewShelf(''); setErr(''); setPct(0); setNeedFile(false);
    setName(identity?.name || readingClubAuth.getLocalProfile()?.nickname || '');
    setCountry(identity?.country || '');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const close = () => { setOpen(false); setBusy(false); };
  const skip = () => { if (head) dismissOffer(head.club._id, head.entry.key); setQueue(q => q.slice(1)); close(); };

  const finish = useCallback(async (data: ArrayBuffer) => {
    if (!head) return;
    const { club, entry } = head;
    const h = await computeFileHash(data);
    if (entry.hash && h !== entry.hash) {
      setErr(isRTL ? 'هذا ليس نفس ملف كتاب المنافسة. اختر الملف ذاته الذي رفعه الأدمن.' : 'This is not the same book file as the competition. Pick the exact file the admin uploaded.');
      setNeedFile(true); setBusy(false); return;
    }
    const res = await onImport(data, entry, shelfId, newShelf.trim() || undefined);
    if (!res.ok || !res.book) { setErr(res.error || (isRTL ? 'تعذّر إضافة الكتاب' : 'Could not add the book')); setBusy(false); return; }
    const ident = { name: name.trim() || identity?.name || '', country: country || identity?.country || '' };
    const j = await challengeService.joinClubBook(ident, club as any, entry, res.book.id, res.book.title, res.book.author, false, res.book.contentHash);
    if (!j.success) {
      setErr((isRTL ? 'أُضيف الكتاب لمحرابك لكن تعذّر الانضمام: ' : 'Book added but joining failed: ') + (j.error || ''));
      setBusy(false); return;
    }
    try { sessionStorage.setItem('mihrab_open_board', res.book.id); } catch { /* noop */ }
    setQueue(q => q.slice(1));
    close();
    onOpenBook(res.book);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [head, shelfId, newShelf, name, country, isRTL, onImport, onOpenBook]);

  const canGo = !!(name.trim() && country);

  const startDownload = async () => {
    if (!head || busy) return;
    setErr(''); setBusy(true); setPct(0);
    if (!head.entry.fileUrl) { setNeedFile(true); setBusy(false); return; }
    let data: ArrayBuffer;
    try { data = await downloadClubBookFile(head.entry.fileUrl, setPct); }
    catch {
      setErr(isRTL ? 'تعذّر التحميل من السحابة. اختر الملف نفسه من جهازك.' : 'Could not download from the cloud. Pick the same file from your device.');
      setNeedFile(true); setBusy(false); return;
    }
    await finish(data);
  };

  const onPickFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (!f || busy) return;
    setErr(''); setBusy(true);
    try { await finish(await f.arrayBuffer()); }
    catch { setErr(isRTL ? 'تعذّرت قراءة الملف' : 'Could not read the file'); setBusy(false); }
    try { e.target.value = ''; } catch { /* noop */ }
  };

  if (!head) return null;
  const input = 'w-full bg-black/40 border border-white/10 rounded-xl px-4 py-3 text-white placeholder-white/30 focus:outline-none focus:border-amber-500/50 transition-all text-sm font-bold';

  return (
    <>
      {/* بطاقة العرض: تبقى حتى يجيب المستخدم، صغيرة لا تحجب الواجهة */}
      <div className="fixed left-0 right-0 z-[13000] flex justify-center px-4 pointer-events-none"
        style={{ top: 'calc(env(safe-area-inset-top, 0px) + 12px)' }} dir={isRTL ? 'rtl' : 'ltr'}>
        <AnimatePresence>
          {!open && (
            <MotionDiv key={head.club._id + head.entry.key} initial={{ opacity: 0, y: -24 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -16 }}
              className="pointer-events-auto max-w-sm w-full bg-black/90 backdrop-blur-xl border border-amber-500/25 p-3 rounded-2xl shadow-xl">
              <div className="flex items-center gap-3">
                <div className="bg-amber-600/20 p-1.5 rounded-full shrink-0"><Trophy size={16} className="text-amber-400" /></div>
                <div className="min-w-0 flex-1">
                  <div className="text-white font-black text-xs truncate">
                    {isRTL ? `أضاف «${head.club.name}» منافسة جديدة` : `"${head.club.name}" added a new competition`}
                  </div>
                  <div className="text-white/50 text-[10px] truncate">{head.entry.title}{head.entry.author ? ` · ${head.entry.author}` : ''}</div>
                </div>
                {queue.length > 1 && <span className="text-amber-400/70 text-[10px] font-bold shrink-0">+{queue.length - 1}</span>}
              </div>
              <div className="flex gap-2 mt-3">
                <button onClick={() => setOpen(true)} className="flex-[2] py-2.5 rounded-xl bg-amber-600 text-white font-black text-xs active:scale-95 transition-all">
                  {isRTL ? 'نعم، انضم للمنافسة' : 'Yes, join'}
                </button>
                <button onClick={skip} className="flex-1 py-2.5 rounded-xl bg-white/5 border border-white/10 text-white/70 font-black text-xs active:scale-95 transition-all">
                  {isRTL ? 'لا' : 'No'}
                </button>
              </div>
            </MotionDiv>
          )}
        </AnimatePresence>
      </div>

      {open && (
        <div className="fixed inset-0 z-[13500] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4" dir={isRTL ? 'rtl' : 'ltr'}>
          <MotionDiv initial={{ opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }}
            className="w-full max-w-sm max-h-[90vh] overflow-y-auto bg-[#050a05] border border-white/10 rounded-2xl p-5 space-y-4 shadow-2xl">
            <div className="flex items-start gap-3">
              <div className="min-w-0 flex-1">
                <div className="text-white font-black text-sm truncate">{head.entry.title}</div>
                <div className="text-white/40 text-[10px] font-bold truncate">{head.entry.author}{head.entry.author ? ' · ' : ''}{head.club.name}</div>
              </div>
              <button onClick={close} disabled={busy} className="p-2 rounded-full bg-white/5 text-white/50 disabled:opacity-30"><X size={14} /></button>
            </div>

            {!identity && (
              <div className="space-y-2">
                <input className={input} value={name} onChange={e => setName(e.target.value)} placeholder={isRTL ? 'اسمك الكامل' : 'Your full name'} dir={isRTL ? 'rtl' : 'ltr'} />
                <select className={`${input} appearance-none`} value={country} onChange={e => setCountry(e.target.value)} dir={isRTL ? 'rtl' : 'ltr'}>
                  <option value="" className="bg-black">{isRTL ? 'اختر بلدك' : 'Select your country'}</option>
                  {COUNTRIES.map(c => <option key={c.code} value={c.code} className="bg-black">{isRTL ? c.ar : c.en}</option>)}
                </select>
              </div>
            )}

            <div>
              <div className="text-[10px] font-black text-white/50 mb-2">{isRTL ? 'أين تضع الكتاب؟ اختر الرف' : 'Where should the book go? Pick a shelf'}</div>
              <div className="space-y-1.5">
                {shelves.map(s => (
                  <button key={s.id} disabled={busy} onClick={() => { setShelfId(s.id); setNewShelf(''); }}
                    className={`w-full text-start px-4 py-2.5 rounded-xl border text-xs font-black transition-all ${shelfId === s.id && !newShelf.trim() ? 'bg-amber-600/20 border-amber-500/40 text-amber-300' : 'bg-white/[0.03] border-white/10 text-white/70'}`}>
                    {s.name}
                  </button>
                ))}
                <input className={input} value={newShelf} disabled={busy} onChange={e => setNewShelf(e.target.value)} placeholder={isRTL ? 'أو أنشئ رفاً جديداً' : 'Or create a new shelf'} dir={isRTL ? 'rtl' : 'ltr'} />
              </div>
            </div>

            {err && <div className="text-[10px] font-bold text-red-400 leading-relaxed">{err}</div>}

            {busy && (
              <div className="space-y-1">
                <div className="h-1.5 rounded-full bg-white/10 overflow-hidden"><div className="h-full bg-amber-500 transition-all" style={{ width: `${pct}%` }} /></div>
                <div className="text-[10px] font-bold text-white/40 text-center">{isRTL ? 'جاري تحميل الكتاب…' : 'Downloading…'} {pct ? `${pct}%` : ''}</div>
              </div>
            )}

            {needFile ? (
              <label className={`w-full flex items-center justify-center gap-2 px-4 py-3 rounded-xl bg-emerald-600 text-white font-black text-xs cursor-pointer active:scale-95 transition-all ${(busy || !canGo) ? 'opacity-40 pointer-events-none' : ''}`}>
                {busy ? <Loader2 size={14} className="animate-spin" /> : <FileUp size={14} />}
                {isRTL ? 'اختر ملف الكتاب من جهازك' : 'Pick the book file from your device'}
                <input type="file" accept="application/pdf,.pdf" className="hidden" onChange={onPickFile} />
              </label>
            ) : (
              <button onClick={startDownload} disabled={busy || !canGo}
                className="w-full flex items-center justify-center gap-2 px-4 py-3 rounded-xl bg-amber-600 text-white font-black text-xs disabled:opacity-40 active:scale-95 transition-all">
                {busy ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />}
                {isRTL ? 'تحميل الكتاب والانضمام' : 'Download book & join'}
              </button>
            )}
          </MotionDiv>
        </div>
      )}
    </>
  );
};

// أي خطأ في هذا المكوّن لا يجوز أن يُسقط الواجهة كلها (شاشة سوداء): نعزله بحدّ أخطاء
class OfferBoundary extends React.Component<{ children: React.ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(e: unknown) { console.error('ClubBookOffer crashed', e); }
  render() { return (this as any).state.failed ? null : (this as any).props.children; }
}

const ClubBookOffer: React.FC<Props> = (props) => (
  <OfferBoundary><ClubBookOfferInner {...props} /></OfferBoundary>
);

export default ClubBookOffer;
