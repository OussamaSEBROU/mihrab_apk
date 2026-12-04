// لوحة المنظّم: كل ما أديره من أندية ومنافسات، مع تفاصيل المتنافسين وفريق الإشراف وتصدير CSV.
import React, { useEffect, useState, useCallback } from 'react';
import { Loader2, Download, RefreshCw, ChevronDown, ChevronUp, Trophy, Users, Clock, BookOpen } from 'lucide-react';
import {
  buildOrganizerReport, toCsv, exportCsv, OrganizerReport,
  COMPETITION_COLS, PARTICIPANT_COLS, MEMBER_COLS,
} from '../../services/organizerReport';

const ROLE_AR: Record<string, string> = {
  owner: 'مالك', full_admin: 'مشرف أول', content_admin: 'مشرف محتوى', member_admin: 'مشرف أعضاء',
  discussion_mod: 'مشرف نقاش', admin: 'مشرف', member: 'عضو', readonly: 'قراءة فقط',
};

const Stat: React.FC<{ icon: React.ReactNode; value: React.ReactNode; label: string }> = ({ icon, value, label }) => (
  <div className="bg-white/[0.03] border border-white/10 rounded-xl p-3 text-center">
    <div className="flex justify-center text-red-500 mb-1">{icon}</div>
    <div className="text-lg font-black text-white tabular-nums">{value}</div>
    <div className="text-[9px] font-bold text-white/40">{label}</div>
  </div>
);

const OrganizerDashboard: React.FC<{ lang: 'ar' | 'en' }> = () => {
  const [rep, setRep] = useState<OrganizerReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState<string | null>(null);
  const [msg, setMsg] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try { setRep(await buildOrganizerReport()); } catch { setRep(null); }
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
        <Stat icon={<Trophy size={14} />} value={rep.competitions.length} label="منافسة" />
        <Stat icon={<BookOpen size={14} />} value={books} label="كتاب" />
        <Stat icon={<Users size={14} />} value={totalPeople} label="متنافس" />
        <Stat icon={<Clock size={14} />} value={totalMin} label="دقيقة قراءة" />
      </div>

      <div className="flex gap-2">
        {([['competitions', 'المنافسات'], ['participants', 'المتنافسون'], ['members', 'المشرفون/الأعضاء']] as const).map(([k, l]) => (
          <button key={k} onClick={() => doExport(k)}
            className="flex-1 py-2.5 rounded-xl bg-red-900/20 border border-red-500/25 text-[10px] font-black text-red-300 flex items-center justify-center gap-1.5">
            <Download size={12} />CSV {l}
          </button>
        ))}
      </div>
      {msg && <p className="text-xs text-amber-400 font-bold text-center">{msg}</p>}

      <section className="space-y-3">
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
                    <span>👥 {c.participants}</span>
                    <span>⏱ {c.totalMinutes} د</span>
                    <span>📈 {c.avgPercent}%</span>
                    <span>✅ {c.finished}</span>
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
                        <span>⭐ {p.stars}</span>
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
