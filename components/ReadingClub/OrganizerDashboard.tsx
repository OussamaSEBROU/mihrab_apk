// لوحة المنظّم: كل ما أديره من أندية ومنافسات، مع تفاصيل المتنافسين وفريق الإشراف وتصدير CSV.
import React, { useEffect, useState, useCallback } from 'react';
import { Loader2, Download, RefreshCw, ChevronDown, ChevronUp, Trophy, Users, Clock, BookOpen, TrendingUp, CheckCircle2, Star, Landmark } from 'lucide-react';
import {
  buildOrganizerReport, getCachedOrganizerReport, toCsv, exportCsv, OrganizerReport,
  COMPETITION_COLS, PARTICIPANT_COLS, MEMBER_COLS,
} from '../../services/organizerReport';

const ROLE_AR: Record<string, string> = {
  owner: 'مالك', full_admin: 'مشرف أول', content_admin: 'مشرف محتوى', member_admin: 'مشرف أعضاء',
  discussion_mod: 'مشرف نقاش', admin: 'مشرف', member: 'عضو', readonly: 'قراءة فقط',
};

const Stat: React.FC<{ icon: React.ReactNode; value: React.ReactNode; label: string; onClick: () => void }> = ({ icon, value, label, onClick }) => (
  <button onClick={onClick} className="bg-white/[0.03] border border-white/10 rounded-xl p-3 text-center active:bg-white/[0.08]">
    <div className="flex justify-center text-red-500 mb-1">{icon}</div>
    <div className="text-lg font-black text-white tabular-nums">{value}</div>
    <div className="text-[9px] font-bold text-white/40">{label}</div>
  </button>
);

type Detail = 'books' | 'people' | 'minutes' | null;

const OrganizerDashboard: React.FC<{ lang: 'ar' | 'en' }> = () => {
  const [rep, setRep] = useState<OrganizerReport | null>(() => getCachedOrganizerReport());
  const [loading, setLoading] = useState(() => !getCachedOrganizerReport());
  const [open, setOpen] = useState<string | null>(null);
  const [msg, setMsg] = useState('');
  const [detail, setDetail] = useState<Detail>(null);
  const [openKey, setOpenKey] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!getCachedOrganizerReport()) setLoading(true);
    try { setRep(await buildOrganizerReport()); } catch { /* نُبقي آخر تقرير معروض */ }
    setLoading(false);
  }, []);
  useEffect(() => { load(); }, [load]);

  const flash = (m: string) => { setMsg(m); setTimeout(() => setMsg(''), 2500); };
  const stamp = () => new Date().toISOString().slice(0, 10);
  const doExport = async (kind: 'competitions' | 'participants' | 'members') => {
    if (!rep) return;
    try {
      const csv = kind === 'competitions' ? toCsv(rep.competitions, COMPETITION_COLS)
        : kind === 'participants' ? toCsv(rep.participants, PARTICIPANT_COLS)
        : toCsv(rep.members, MEMBER_COLS);
      await exportCsv(`mihrab_${kind}_${stamp()}.csv`, csv);
    } catch { flash('تعذّر تصدير الملف'); }
  };

  if (loading) return <div className="h-full flex items-center justify-center"><Loader2 className="animate-spin text-red-600" size={36} /></div>;
  if (!rep || (!rep.competitions.length && !rep.members.length)) {
    return (
      <div className="h-full flex flex-col items-center justify-center text-center p-8 normal-case tracking-normal">
        <Trophy className="text-gray-600 mb-3" size={40} />
        <p className="text-sm font-bold text-white/60">لا توجد منافسات تديرها حالياً.</p>
        <button onClick={load} className="mt-4 px-4 py-2 rounded-lg bg-white/5 border border-white/10 text-xs font-black">تحديث</button>
      </div>
    );
  }

  // ── تجميعات التفاصيل ──
  const peopleMap = new Map<string, { name: string; country: string; minutes: number; stars: number; clubs: Set<string>; memberOnly: Set<string>; books: typeof rep.participants }>();
  for (const p of rep.participants) {
    const e = peopleMap.get(p.name) || { name: p.name, country: p.country, minutes: 0, stars: 0, clubs: new Set<string>(), memberOnly: new Set<string>(), books: [] as typeof rep.participants };
    e.minutes += p.minutes; e.stars += p.stars; e.clubs.add(p.club); e.books.push(p);
    peopleMap.set(p.name, e);
  }
  for (const m of rep.members) {
    if (!m.name) continue;
    const e = peopleMap.get(m.name) || { name: m.name, country: '', minutes: 0, stars: 0, clubs: new Set<string>(), memberOnly: new Set<string>(), books: [] as typeof rep.participants };
    e.clubs.add(m.club);
    if (!e.books.some(b => b.club === m.club)) e.memberOnly.add(m.club);
    peopleMap.set(m.name, e);
  }
  const people = Array.from(peopleMap.values()).sort((a, b) => b.minutes - a.minutes);

  const bookMap = new Map<string, { book: string; author: string; clubs: Set<string>; people: number; minutes: number; pct: number }>();
  for (const c of rep.competitions.filter(c => c.book)) {
    const k = `${c.book}|${c.author}`;
    const e = bookMap.get(k) || { book: c.book, author: c.author, clubs: new Set<string>(), people: 0, minutes: 0, pct: 0 };
    e.clubs.add(c.club); e.people += c.participants; e.minutes += c.totalMinutes; e.pct = Math.max(e.pct, c.avgPercent);
    bookMap.set(k, e);
  }
  const bookList = Array.from(bookMap.values()).sort((a, b) => b.minutes - a.minutes);

  if (detail) {
    const title = detail === 'books' ? 'الكتب' : detail === 'people' ? 'المتنافسون والأعضاء' : 'دقائق القراءة';
    return (
      <div className="h-full overflow-y-auto p-4 pb-24 space-y-3 normal-case tracking-normal" dir="rtl">
        <button onClick={() => setDetail(null)} className="text-xs font-bold text-red-400">← لوحة المنظّم</button>
        <h2 className="text-base font-black text-red-500">{title}</h2>

        {detail === 'books' && bookList.map(b => (
          <div key={b.book + b.author} className="bg-black/40 border border-white/10 rounded-xl p-3 text-[10px] font-bold text-white/50">
            <div className="text-sm font-black text-white">{b.book}</div>
            <div>{b.author}</div>
            <div className="mt-1 text-red-400/80">{Array.from(b.clubs).join('، ')}</div>
            <div className="mt-1 flex gap-3"><span className="inline-flex items-center gap-1"><Users size={11} />{b.people}</span><span className="inline-flex items-center gap-1"><Clock size={11} />{b.minutes} د</span><span className="inline-flex items-center gap-1"><TrendingUp size={11} />{b.pct}%</span></div>
          </div>
        ))}

        {detail === 'minutes' && (
          <>
            <h3 className="text-xs font-black text-white/60">حسب المنافسة</h3>
            {[...rep.competitions].filter(c => c.book).sort((a, b) => b.totalMinutes - a.totalMinutes).map((c, i) => (
              <div key={i} className="flex items-center justify-between gap-3 bg-black/40 border border-white/10 rounded-xl px-3 py-2 text-[10px] font-bold text-white/50">
                <span className="min-w-0"><span className="block text-xs font-black text-white truncate">{c.book}</span><span className="block truncate">{c.club}</span></span>
                <span className="text-amber-400 shrink-0">{c.totalMinutes} د</span>
              </div>
            ))}
            <h3 className="text-xs font-black text-white/60 pt-2">حسب المتنافس</h3>
            {people.filter(p => p.minutes > 0).map(p => (
              <div key={p.name} className="flex items-center justify-between gap-3 bg-black/40 border border-white/10 rounded-xl px-3 py-2 text-xs font-black text-white">
                <span className="truncate">{p.name}</span><span className="text-amber-400 text-[10px] shrink-0">{p.minutes} د</span>
              </div>
            ))}
          </>
        )}

        {detail === 'people' && people.map(p => {
          const isOpen = openKey === p.name;
          return (
            <div key={p.name} className="bg-black/40 border border-white/10 rounded-xl overflow-hidden">
              <button onClick={() => setOpenKey(isOpen ? null : p.name)} className="w-full p-3 text-start flex items-center gap-3">
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-black text-white truncate">{p.name} <span className="text-white/30 text-[10px]">{p.country}</span></div>
                  <div className="text-[10px] font-bold text-white/50 mt-1 flex flex-wrap gap-x-3">
                    <span className="inline-flex items-center gap-1"><BookOpen size={11} />{p.books.length} كتاب</span><span className="inline-flex items-center gap-1"><Clock size={11} />{p.minutes} د</span><span className="inline-flex items-center gap-1"><Star size={11} />{p.stars}</span><span className="inline-flex items-center gap-1"><Landmark size={11} />{p.clubs.size} نادٍ</span>
                  </div>
                </div>
                {isOpen ? <ChevronUp size={16} className="text-white/30 shrink-0" /> : <ChevronDown size={16} className="text-white/30 shrink-0" />}
              </button>
              {isOpen && (
                <div className="border-t border-white/10 p-3 space-y-2 text-[10px] font-bold text-white/50">
                  {p.books.map((b, i) => (
                    <div key={i} className="bg-white/[0.03] rounded-lg p-2">
                      <div className="text-xs font-black text-white truncate">{b.book}</div>
                      <div className="truncate">{b.club}</div>
                      <div className="mt-1 flex flex-wrap gap-x-3"><span>ص {b.currentPage}/{b.totalPages || '?'}</span><span>{b.percent}%</span><span>{b.minutes} د</span><span className="text-white/30">{b.lastUpdated}</span></div>
                    </div>
                  ))}
                  {p.memberOnly.size > 0 && (
                    <div className="text-amber-400/80">عضو في: {Array.from(p.memberOnly).join('، ')} — لم ينضم لأي منافسة هناك بعد.</div>
                  )}
                  {p.books.length === 0 && p.memberOnly.size === 0 && <div>لا نشاط.</div>}
                </div>
              )}
            </div>
          );
        })}
        {detail === 'people' && (
          <p className="text-[10px] text-white/30 leading-relaxed">تظهر هنا النوادي والمنافسات التي تديرها أنت فقط؛ نشاط الشخص في نوادٍ أخرى لا تديرها غير متاح.</p>
        )}
      </div>
    );
  }

  const totalMin = rep.competitions.reduce((s, c) => s + c.totalMinutes, 0);
  const totalPeople = rep.participants.length;
  const books = new Set(rep.competitions.map(c => c.book).filter(Boolean)).size;

  return (
    <div className="h-full overflow-y-auto p-4 pb-24 space-y-5 normal-case tracking-normal" dir="rtl">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-base font-black text-red-500">لوحة المنظّم</h2>
          <p className="text-[10px] text-white/30 font-bold">آخر تحديث {rep.generatedAt}</p>
        </div>
        <button onClick={load} className="p-2 rounded-full bg-white/5 text-white/60"><RefreshCw size={16} /></button>
      </div>

      <div className="grid grid-cols-4 gap-2">
        <Stat icon={<Trophy size={14} />} value={rep.competitions.length} label="منافسة"
          onClick={() => { setDetail(null); document.getElementById('org-competitions')?.scrollIntoView({ behavior: 'smooth' }); }} />
        <Stat icon={<BookOpen size={14} />} value={books} label="كتاب" onClick={() => { setOpenKey(null); setDetail('books'); }} />
        <Stat icon={<Users size={14} />} value={totalPeople} label="متنافس" onClick={() => { setOpenKey(null); setDetail('people'); }} />
        <Stat icon={<Clock size={14} />} value={totalMin} label="دقيقة قراءة" onClick={() => { setOpenKey(null); setDetail('minutes'); }} />
      </div>
      <p className="text-[10px] text-white/30 font-bold -mt-2">اضغط أي رقم لعرض تفاصيله.</p>

      <div className="flex gap-2">
        {([['competitions', 'المنافسات'], ['participants', 'المتنافسون'], ['members', 'المشرفون/الأعضاء']] as const).map(([k, l]) => (
          <button key={k} onClick={() => doExport(k)}
            className="flex-1 py-2.5 rounded-xl bg-red-900/20 border border-red-500/25 text-[10px] font-black text-red-300 flex items-center justify-center gap-1.5">
            <Download size={12} />CSV {l}
          </button>
        ))}
      </div>
      {msg && <p className="text-xs text-amber-400 font-bold text-center">{msg}</p>}

      <section id="org-competitions" className="space-y-3">
        <h3 className="text-xs font-black text-white/60">المنافسات التي أديرها</h3>
        {rep.competitions.map((c, i) => {
          const id = `${c.clubId}|${c.book}|${i}`;
          const people = rep.participants.filter(p => p.club === c.club && p.book === c.book);
          const isOpen = open === id;
          return (
            <div key={id} className="bg-black/40 border border-white/10 rounded-xl overflow-hidden">
              <button onClick={() => setOpen(isOpen ? null : id)} className="w-full p-3 text-start flex items-start gap-3">
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-black text-white truncate">{c.book || 'بلا كتاب بعد'}</div>
                  <div className="text-[10px] text-white/40 font-bold truncate">{c.author}</div>
                  <div className="text-[10px] text-red-400/80 font-bold mt-1 truncate">
                    {c.club} · {c.kind === 'club' ? 'نادٍ' : 'منافسة مستقلة'} · دوري: {ROLE_AR[c.myRole] || c.myRole || 'منظّم'}
                  </div>
                  <div className="flex flex-wrap gap-x-3 gap-y-1 mt-2 text-[10px] font-bold text-white/50">
                    <span className="inline-flex items-center gap-1"><Users size={11} />{c.participants}</span>
                    <span className="inline-flex items-center gap-1"><Clock size={11} />{c.totalMinutes} د</span>
                    <span className="inline-flex items-center gap-1"><TrendingUp size={11} />{c.avgPercent}%</span>
                    <span className="inline-flex items-center gap-1"><CheckCircle2 size={11} />{c.finished}</span>
                  </div>
                </div>
                {isOpen ? <ChevronUp size={16} className="text-white/30 shrink-0" /> : <ChevronDown size={16} className="text-white/30 shrink-0" />}
              </button>
              {isOpen && (
                <div className="border-t border-white/10 p-3 space-y-2">
                  <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-[10px] font-bold text-white/50">
                    <span>تاريخ الإنشاء: {c.clubCreatedAt || '—'}</span>
                    <span>آخر نشاط: {c.lastActivity || '—'}</span>
                    <span>أعضاء النادي: {c.memberCount || '—'}</span>
                    <span>المتصدر: {c.topName || '—'}{c.topScore ? ` (${c.topScore})` : ''}</span>
                  </div>
                  {people.length === 0 && <p className="text-[10px] text-white/30">لا متنافسين بعد.</p>}
                  {people.map((p, j) => (
                    <div key={j} className="bg-white/[0.03] rounded-lg p-2 text-[10px] font-bold text-white/60">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-black text-white truncate">{p.name}</span>
                        {p.isAdmin === 'نعم' && <span className="px-1 rounded bg-emerald-500/15 border border-emerald-500/25 text-emerald-400 text-[8px]">أدمن</span>}
                        <span className="text-white/30">{p.country}</span>
                      </div>
                      <div className="mt-1 flex flex-wrap gap-x-3">
                        <span>ص {p.currentPage}/{p.totalPages || '?'}</span>
                        <span>{p.percent}%</span>
                        <span>{p.minutes} د</span>
                        <span className="inline-flex items-center gap-1"><Star size={11} />{p.stars}</span>
                        <span className="text-white/30">{p.lastUpdated}</span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </section>

      {rep.members.length > 0 && (
        <section className="space-y-2">
          <h3 className="text-xs font-black text-white/60">فريق الإشراف والأعضاء</h3>
          {rep.members.filter(m => m.role !== 'member' && m.role !== 'readonly').map((m, i) => (
            <div key={i} className="bg-black/40 border border-white/10 rounded-xl p-3 text-[10px] font-bold text-white/50">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-black text-white truncate">{m.name}</span>
                <span className="text-amber-400 shrink-0">{ROLE_AR[m.role] || m.role}</span>
              </div>
              <div className="mt-1 truncate">{m.club} · انضمّ {m.joinedAt || '—'} · آخر ظهور {m.lastSeenAt || '—'}</div>
              <div className="mt-1 text-white/30">
                صلاحيات {Object.keys(m).filter(k => typeof m[k] === 'number' && m[k] === 1).length}/19
              </div>
            </div>
          ))}
          <p className="text-[10px] text-white/30">عدد الأعضاء الكلي المحمَّل: {rep.members.length}. تفاصيل كل صلاحية داخل ملف CSV.</p>
        </section>
      )}
    </div>
  );
};

export default OrganizerDashboard;
