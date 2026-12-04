// تذكيرات الانضمام العابرة:
//  • المنضمّ: عند «قيد المراجعة» نسجّل الطلب محلياً، وحين يظهر النادي في أنديتي نُعلمه «قُبل طلبك».
//  • الأدمن: إشعار «انضمّ فلان» (من challengeService.checkNewJoiners).
// تُعرض عبر حدث نافذة واحد `mihrab:notice` فتظهر ثم تختفي وحدها.
import { clubGroupsAPI } from './readingClubAPI';

export const NOTICE_EVENT = 'mihrab:notice';
export interface NoticeDetail { kind: 'joined' | 'accepted'; title: string; sub?: string }

export const pushNotice = (d: NoticeDetail) => {
  try { window.dispatchEvent(new CustomEvent(NOTICE_EVENT, { detail: d })); } catch {}
};

const KEY = 'mihrab_pending_joins';
interface Pending { token: string; name: string; at: number }
const read = (): Pending[] => { try { return JSON.parse(localStorage.getItem(KEY) || '[]'); } catch { return []; } };
const write = (l: Pending[]) => { try { localStorage.setItem(KEY, JSON.stringify(l.slice(-20))); } catch {} };

export const addPendingJoin = (token: string, name: string) => {
  if (!token) return;
  write([...read().filter(p => p.token !== token), { token, name, at: Date.now() }]);
};

/** يعيد أسماء الأندية التي قُبل طلبي فيها منذ آخر فحص */
export async function checkAcceptedJoins(): Promise<string[]> {
  const pend = read();
  if (!pend.length) return [];
  try {
    const res: any = await clubGroupsAPI.getMyGroups();
    if (!res?.ok || !Array.isArray(res.data)) return [];
    const mine: any[] = res.data;
    const accepted: string[] = [];
    const left: Pending[] = [];
    for (const p of pend) {
      const hit = mine.find(c => (c.inviteCode || '').toLowerCase() === p.token.toLowerCase())
        || (p.name ? mine.find(c => c.name === p.name) : undefined);
      if (hit) accepted.push(hit.name || p.name);
      else if (Date.now() - p.at < 14 * 86400000) left.push(p);   // نترك الطلب أسبوعين ثم نتجاهله
    }
    write(left);
    return accepted;
  } catch { return []; }
}
