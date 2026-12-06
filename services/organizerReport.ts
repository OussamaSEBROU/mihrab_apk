// تقرير المنظّم/الأدمن: المنافسات التي أديرها، متنافسوها، وفريق الإشراف — مع تصدير CSV منظّم للتحليل لاحقاً.
import { Filesystem, Directory } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { challengeService } from './challengeService';
import { clubMembersAPI } from './readingClubAPI';
import type { ChallengeParticipant } from '../types/challenge';

export interface CompetitionRow {
  clubId: string; club: string; kind: 'club' | 'standalone'; myRole: string;
  book: string; author: string; participants: number; totalMinutes: number;
  avgPercent: number; finished: number; topName: string; topScore: number;
  clubCreatedAt: string; lastActivity: string; memberCount: number;
}
export interface ParticipantRow {
  club: string; book: string; name: string; country: string; isAdmin: string;
  currentPage: number; totalPages: number; percent: number; minutes: number; stars: number; lastUpdated: string;
}
export interface MemberRow {
  club: string; name: string; role: string; status: string; joinedAt: string; lastSeenAt: string;
  [perm: string]: string | number;
}
export interface OrganizerReport {
  generatedAt: string;
  competitions: CompetitionRow[];
  participants: ParticipantRow[];
  members: MemberRow[];
}

export const PERMISSION_KEYS = [
  'manage_group_info', 'manage_members', 'manage_admins', 'manage_invite_links', 'post_messages', 'delete_messages',
  'edit_others_messages', 'pin_messages', 'manage_discussions', 'manage_stages', 'manage_spoilers', 'manage_shared_book',
  'manage_book_access', 'manage_quotes', 'manage_notifications', 'view_member_list', 'view_member_reading_status',
  'archive_group', 'delete_group',
] as const;

const iso = (v?: number | string | null) => {
  if (!v) return '';
  const d = new Date(v);
  return isNaN(d.getTime()) ? '' : d.toISOString().slice(0, 16).replace('T', ' ');
};

const summarize = (list: ChallengeParticipant[]) => {
  const n = list.length;
  const top = [...list].sort((a, b) => (b.score || 0) - (a.score || 0))[0];
  return {
    n,
    minutes: list.reduce((s, p) => s + (p.readingMinutes || 0), 0),
    avg: n ? Math.round(list.reduce((s, p) => s + (p.percentComplete || 0), 0) / n) : 0,
    finished: list.filter(p => (p.percentComplete || 0) >= 99).length,
    last: list.reduce((m, p) => Math.max(m, p.lastUpdated || 0), 0),
    top,
  };
};

let _lastReport: OrganizerReport | null = null;
/** آخر تقرير جاهز: يُعرض فوراً عند فتح اللوحة ثم يُحدَّث في الخلفية */
export const getCachedOrganizerReport = () => _lastReport;

export async function buildOrganizerReport(): Promise<OrganizerReport> {
  const r = await buildOrganizerReportInner();
  _lastReport = r;
  return r;
}

async function buildOrganizerReportInner(): Promise<OrganizerReport> {
  const rep: OrganizerReport = { generatedAt: iso(Date.now()), competitions: [], participants: [], members: [] };
  const done = new Set<string>();   // clubId|bookKey لمنع التكرار

  const addMembers = async (clubId: string, clubName: string): Promise<MemberRow[]> => {
    const rows: MemberRow[] = [];
    try {
      const res: any = await clubMembersAPI.list(clubId);
      for (const m of (res?.ok && Array.isArray(res.data) ? res.data : [])) {
        const u = m.userId && typeof m.userId === 'object' ? m.userId : null;
        const row: MemberRow = {
          club: clubName,
          name: m.nickname || u?.nickname || '',
          role: m.role || '', status: m.status || '',
          joinedAt: iso(m.joinedAt), lastSeenAt: iso(m.lastSeenAt),
        };
        for (const k of PERMISSION_KEYS) row[k] = m.permissions?.[k] ? 1 : 0;
        rows.push(row);
      }
    } catch {}
    return rows;
  };

  const addBoard = (
    clubId: string, club: string, kind: 'club' | 'standalone', myRole: string,
    book: string, author: string, list: ChallengeParticipant[], created: string, memberCount: number
  ) => {
    const s = summarize(list);
    rep.competitions.push({
      clubId, club, kind, myRole, book, author, participants: s.n, totalMinutes: s.minutes,
      avgPercent: s.avg, finished: s.finished, topName: s.top?.name || '', topScore: s.top ? Math.round(s.top.score || 0) : 0,
      clubCreatedAt: created, lastActivity: iso(s.last), memberCount,
    });
    for (const p of list) rep.participants.push({
      club, book, name: p.name, country: p.country, isAdmin: p.isAdmin ? 'نعم' : 'لا',
      currentPage: p.currentPage, totalPages: p.totalPages, percent: Math.round(p.percentComplete || 0),
      minutes: p.readingMinutes, stars: p.stars, lastUpdated: iso(p.lastUpdated),
    });
  };

  // 1) أنديتي التي أديرها (من السيرفر) — بالتوازي: كان التتابع سبب ثقل اللوحة
  const clubs = (await challengeService.getMyClubs()).filter(c => c.canManage);
  const perClub = await Promise.all(clubs.map(async ({ club }) => {
    const [books, members] = await Promise.all([
      challengeService.getClubBooks(club._id, club).catch(() => [] as any[]),
      addMembers(club._id, club.name),
    ]);
    const boards = books.length ? await challengeService.fetchClubBoards(club._id, books.map((b: any) => b.key)).catch(() => ({} as Record<string, ChallengeParticipant[]>)) : {};
    return { club, books, boards, members };
  }));
  for (const { club, books, boards, members } of perClub) {
    for (const b of books) {
      done.add(`${club._id}|${b.key}`);
      addBoard(club._id, club.name, 'club', club.myRole || (club.ownerId ? 'owner' : ''), b.title, b.author, boards[b.key] || [], iso(club.createdAt), club.memberCount || 0);
    }
    if (!books.length) addBoard(club._id, club.name, 'club', club.myRole || '', '', '', [], iso(club.createdAt), club.memberCount || 0);
    rep.members.push(...members);
  }

  // 2) منافسات أنظّمها محلياً ولم تظهر أعلاه (مستقلة، أو نادٍ لا يظهر في قائمتي)
  const extra = challengeService.getAll().filter(x => x.isOwner).filter(c => {
    const k = `${c.id}|${c.bookKey || ''}`;
    if (done.has(k) || (c.clubId && clubs.some(x => x.club._id === c.clubId) && done.has(`${c.clubId}|${c.bookKey}`))) return false;
    done.add(k);
    return true;
  });
  const extras = await Promise.all(extra.map(async c => {
    let list: ChallengeParticipant[] = [];
    try { list = await challengeService.fetchLeaderboard(c.bookId); } catch { list = c.participants || []; }
    const members = clubs.some(x => x.club._id === c.id) ? [] : await addMembers(c.id, c.clubName || c.bookTitle);
    return { c, list, members };
  }));
  for (const { c, list, members } of extras) {
    addBoard(c.id, c.clubName || c.bookTitle, c.clubId ? 'club' : 'standalone', 'منظّم', c.bookTitle, c.bookAuthor, list, iso(c.createdAt), list.length);
    rep.members.push(...members);
  }
  return rep;
}

const esc = (v: unknown) => {
  const s = v == null ? '' : String(v);
  return /[",\n\r;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** CSV يفتحه Excel بالعربية مباشرة (BOM + UTF-8) */
export function toCsv<T extends Record<string, any>>(rows: T[], columns: { key: string; label: string }[]): string {
  const head = columns.map(c => esc(c.label)).join(',');
  const body = rows.map(r => columns.map(c => esc(r[c.key])).join(',')).join('\r\n');
  return '﻿' + head + '\r\n' + body;
}

export async function exportCsv(filename: string, csv: string): Promise<void> {
  const bytes = new TextEncoder().encode(csv);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  const written = await Filesystem.writeFile({ path: filename, data: btoa(bin), directory: Directory.Documents, recursive: true });
  await Share.share({ title: filename, url: written.uri, dialogTitle: filename });
}

export const COMPETITION_COLS = [
  { key: 'club', label: 'النادي/المنافسة' }, { key: 'kind', label: 'النوع' }, { key: 'myRole', label: 'دوري' },
  { key: 'book', label: 'الكتاب' }, { key: 'author', label: 'المؤلف' }, { key: 'memberCount', label: 'عدد الأعضاء' },
  { key: 'participants', label: 'المتنافسون' }, { key: 'totalMinutes', label: 'مجموع دقائق القراءة' },
  { key: 'avgPercent', label: 'متوسط الإنجاز %' }, { key: 'finished', label: 'أتمّوا الكتاب' },
  { key: 'topName', label: 'المتصدر' }, { key: 'topScore', label: 'نقاط المتصدر' },
  { key: 'clubCreatedAt', label: 'تاريخ الإنشاء' }, { key: 'lastActivity', label: 'آخر نشاط' },
];
export const PARTICIPANT_COLS = [
  { key: 'club', label: 'النادي/المنافسة' }, { key: 'book', label: 'الكتاب' }, { key: 'name', label: 'الاسم' },
  { key: 'country', label: 'البلد' }, { key: 'isAdmin', label: 'أدمن' }, { key: 'currentPage', label: 'الصفحة' },
  { key: 'totalPages', label: 'عدد الصفحات' }, { key: 'percent', label: 'الإنجاز %' }, { key: 'minutes', label: 'دقائق القراءة' },
  { key: 'stars', label: 'النجوم' }, { key: 'lastUpdated', label: 'آخر تحديث' },
];
export const MEMBER_COLS = [
  { key: 'club', label: 'النادي' }, { key: 'name', label: 'الاسم' }, { key: 'role', label: 'الرتبة' },
  { key: 'status', label: 'الحالة' }, { key: 'joinedAt', label: 'تاريخ الانضمام' }, { key: 'lastSeenAt', label: 'آخر ظهور' },
  ...PERMISSION_KEYS.map(k => ({ key: k, label: k })),
];
