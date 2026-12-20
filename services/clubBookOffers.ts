// عروض منافسات النادي الجديدة + رفع نسخة الكتاب للسحابة (للأدمن) وتحميلها (للمنضم)
import { challengeService, entryMatches } from './challengeService';
import { clubFilesAPI, CLUB_FILE_MAX_BYTES } from './readingClubAPI';
import { readingClubAuth } from './readingClubAuth';
import { pdfStorage } from './pdfStorage';
import { storageService } from './storageService';
import { pushNotice } from './joinInbox';
import type { ClubBookEntry } from '../types/challenge';
import type { ReadingClub } from '../types/readingClub';

export interface BookOffer { club: ReadingClub; entry: ClubBookEntry }

export const SYNC_FILES_EVENT = 'mihrab:sync-book-files';
const DISMISS_KEY = 'mihrab_offer_dismissed';
const UNSUPPORTED_KEY = 'mihrab_club_files_unsupported';
const TRY_KEY = 'mihrab_club_file_tries';

const readJson = <T,>(k: string, d: T): T => { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } };
const writeJson = (k: string, v: unknown) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* noop */ } };

export const offerId = (clubId: string, key: string) => `${clubId}|${key}`;
export const dismissOffer = (clubId: string, key: string) => {
  const l: string[] = readJson(DISMISS_KEY, []);
  if (!l.includes(offerId(clubId, key))) writeJson(DISMISS_KEY, [...l, offerId(clubId, key)].slice(-200));
};

/** كتب منافسات في أنديتي ليست في مكتبتي ولم أنضم لها ولم أرفضها */
export async function checkBookOffers(): Promise<BookOffer[]> {
  if (!readingClubAuth.isLoggedIn()) return [];
  wakeServer();   // يُهيّأ الخادم قبل أن يضغط المستخدم «تحميل»
  const dismissed = new Set<string>(readJson(DISMISS_KEY, []));
  const joined = challengeService.getAll();
  const lib = storageService.getBooks();
  const clubs = (await challengeService.getMyClubs()).slice(0, 10);
  const out: BookOffer[] = [];
  for (const { club } of clubs) {
    let entries: ClubBookEntry[] = [];
    try { entries = await challengeService.getRegistryBooks(club._id); } catch { continue; }
    for (const e of entries) {
      if (dismissed.has(offerId(club._id, e.key))) continue;
      if (joined.some(c => c.clubId === club._id && c.bookKey === e.key)) continue;
      if (lib.some(b => entryMatches(e, b.title, (b as any).contentHash))) continue;
      out.push({ club, entry: e });
    }
  }
  return out;
}


/** يوقظ الخادم (Render ينام عند الخمول) دون الاهتمام بالنتيجة */
let _lastWake = 0;
export async function wakeServer(): Promise<void> {
  if (Date.now() - _lastWake < 4 * 60 * 1000) return;
  _lastWake = Date.now();
  try {
    const c = new AbortController();
    const t = setTimeout(() => c.abort(), 15000);
    await fetch(`${readingClubAuth.API_BASE}/health`, { signal: c.signal }).catch(() => {});
    clearTimeout(t);
  } catch { /* noop */ }
}

interface UploadOutcome { ok: boolean; url?: string; error?: string; message?: string; fatal?: boolean }
/** رفع مع إعادة محاولة بعد إيقاظ الخادم، وعند الفشل تشخيص السبب برفع ملف صغير جداً (الحجم؟ المسار؟ الوصول؟) */
async function uploadSmart(clubId: string, file: File, hash?: string): Promise<UploadOutcome> {
  await wakeServer();
  if (hash) { const ex = await clubFilesAPI.byHash(clubId, hash); if (ex) return { ok: true, url: ex.url }; }   // مرفوع سابقاً: نتخطّى الرفع
  const q = await clubFilesAPI.quota(clubId, file.size);
  if (!q.ok) {
    const msg: Record<string, string> = {
      CLUB_MAX_FILES: 'بلغ النادي الحدّ الأقصى لعدد النسخ السحابية: احذف كتاباً قديماً ثم أعد المحاولة',
      CLUB_QUOTA: 'تجاوزت نسخ هذا النادي حصّتها من المساحة: احذف كتاباً قديماً ثم أعد المحاولة',
      STORAGE_FULL: 'مساحة السحابة ممتلئة حالياً: سيختار المنضمون ملف الكتاب من أجهزتهم',
      FILE_TOO_LARGE: 'حجم الكتاب أكبر من 100 ميغابايت',
    };
    return { ok: false, error: q.reason, message: msg[q.reason || ''] || 'لا تتّسع السحابة لهذا الملف', fatal: q.reason === 'STORAGE_FULL' };
  }
  let r = await clubFilesAPI.upload(clubId, file, undefined, hash);
  if (!r.ok && (r.error === 'NETWORK' || r.error === 'TIMEOUT')) { await wakeServer(); r = await clubFilesAPI.upload(clubId, file, undefined, hash); }
  if (r.ok && r.url) return r;
  const mb = Math.max(1, Math.round(file.size / 1048576));
  if (r.error === 'NOT_SUPPORTED') return { ...r, fatal: true, message: 'الخادم لا يدعم رفع الملفات (المسار /groups/:id/files غير موجود)' };
  if (r.error === 'NETWORK' || r.error === 'TIMEOUT') {
    const probe = new File(['%PDF-1.4\n%%EOF\n'], 'probe.pdf', { type: 'application/pdf' });
    const p = await clubFilesAPI.upload(clubId, probe);
    if (p.ok) return { ...r, message: `الخادم يقبل الرفع لكنه يقطع الملف الكبير (${mb} ميغابايت): حدّ الحجم في الخادم أو الاستضافة` };
    if (p.error === 'NOT_SUPPORTED') return { ...r, fatal: true, message: 'الخادم لا يدعم رفع الملفات (المسار غير موجود)' };
    if (p.error === 'NETWORK' || p.error === 'TIMEOUT') return { ...r, fatal: true, message: 'مسار رفع الملفات غير جاهز في الخادم: حتى الملف الصغير يُقطع (المسار غير موجود أو بلا CORS). التفاصيل: docs/server/clubFiles.route.js' };
    return { ...r, message: `الخادم يرفض الرفع: ${p.error}` };
  }
  if (r.error === 'FILE_TOO_LARGE') return { ...r, message: 'حجم الكتاب أكبر من 100 ميغابايت' };
  if (r.error === 'NO_URL') return { ...r, message: 'ردّ الخادم بلا رابط للملف' };
  return { ...r, message: `فشل الرفع: ${r.error || 'غير معروف'}` };
}

let _syncing = false;
/** الأدمن: يرفع نسخة كل كتاب منافسة لسحابة النادي (مرة واحدة) ويسجّل رابطه في سجل النادي */
export async function syncBookFiles(): Promise<void> {
  if (_syncing || !readingClubAuth.isLoggedIn()) return;
  const bad = readJson<number>(UNSUPPORTED_KEY, 0);
  if (bad && Date.now() - bad < 6 * 3600 * 1000) return;   // الخادم لا يدعم الملفات: لا نكرّر المحاولة كل دقيقة
  _syncing = true;
  try {
    const tries: Record<string, number> = readJson(TRY_KEY, {});
    const lib = storageService.getBooks();
    const clubs = (await challengeService.getMyClubs()).filter(c => c.canManage);
    for (const { club } of clubs) {
      const entries = await challengeService.getRegistryBooks(club._id).catch(() => [] as ClubBookEntry[]);
      for (const e of entries) {
        if (e.fileUrl) continue;
        const id = offerId(club._id, e.key);
        if (tries[id] && Date.now() - tries[id] < 30 * 60 * 1000) continue;
        const book: any = lib.find(b => entryMatches(e, b.title, (b as any).contentHash));
        if (!book) continue;
        const buf = await pdfStorage.getFile(book.id);
        if (!buf || buf.byteLength === 0 || buf.byteLength > CLUB_FILE_MAX_BYTES) continue;
        tries[id] = Date.now(); writeJson(TRY_KEY, tries);
        const file = new File([buf], `${(e.title || 'book').replace(/[\\/:*?"<>|]+/g, ' ').trim()}.pdf`, { type: 'application/pdf' });
        const r = await uploadSmart(club._id, file, book.contentHash);
        if (!r.ok || !r.url) {
          if (r.error === 'NOT_SUPPORTED') {
            writeJson(UNSUPPORTED_KEY, Date.now());
            pushNotice({ kind: 'accepted', title: 'الخادم لا يدعم رفع الملفات بعد', sub: 'سيختار المنضمون ملف الكتاب من أجهزتهم' });
            return;
          }
          pushNotice({ kind: 'accepted', title: 'تعذّر رفع نسخة الكتاب للسحابة', sub: r.message || r.error || '' });
          // خلل في الخادم نفسه (لا في هذا الكتاب): نتوقف 6 ساعات بدل تكرار المحاولات والإشعارات لكل كتاب
          if (r.fatal) { writeJson(UNSUPPORTED_KEY, Date.now()); return; }
          continue;
        }
        pushNotice({ kind: 'accepted', title: 'رُفعت نسخة الكتاب لسحابة النادي', sub: e.title });
        await challengeService.setClubBookFile(club._id, e.key, { fileUrl: r.url, fileSize: buf.byteLength, hash: book.contentHash });
        delete tries[id]; writeJson(TRY_KEY, tries);
      }
    }
  } catch { /* غير حاجب */ } finally { _syncing = false; }
}

/** تحميل نسخة الكتاب من السحابة مع نسبة التقدّم */
export async function downloadClubBookFile(url: string, onProgress?: (pct: number) => void): Promise<ArrayBuffer> {
  const token = readingClubAuth.getToken();
  const chunks: Uint8Array[] = [];
  let got = 0, total = 0, useAuth = true, lastErr: any = null;
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      const headers: Record<string, string> = {};
      if (useAuth && token) headers.Authorization = `Bearer ${token}`;
      if (got > 0) headers.Range = `bytes=${got}-`;     // استئناف من حيث انقطع
      const r = await fetch(url, { headers });
      if (!r.ok && !(r.status === 206 && got > 0)) {
        if (useAuth && attempt === 0 && got === 0) { useAuth = false; continue; }
        throw new Error(`HTTP ${r.status}`);
      }
      if (got > 0 && r.status === 200) { chunks.length = 0; got = 0; }   // الخادم تجاهل Range: نبدأ من جديد
      const len = Number(r.headers.get('content-length')) || 0;
      if (!total && len) total = got + len;
      if (!r.body || !total) { const b = await r.arrayBuffer(); onProgress?.(100); return b; }
      const reader = r.body.getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) { chunks.push(value); got += value.length; onProgress?.(Math.min(99, Math.round((got / total) * 100))); }
      }
      if (got >= total) break;
      lastErr = new Error('INCOMPLETE');
    } catch (e) {
      lastErr = e;
      await new Promise(res => setTimeout(res, 1200 * (attempt + 1)));
      if (attempt === 0) wakeServer();
    }
  }
  if (!total || got < total) throw lastErr || new Error('DOWNLOAD_FAILED');
  const out = new Uint8Array(got);
  let off = 0;
  for (const c of chunks) { out.set(c, off); off += c.length; }
  onProgress?.(100);
  return out.buffer;
}

/** رفع يدوي فوري لنسخة كتاب منافسة (للأدمن) مع نتيجة صريحة بدل الصمت */
export async function forceUploadBook(clubId: string, entry: ClubBookEntry): Promise<{ ok: boolean; error?: string }> {
  const lib: any = storageService.getBooks().find(b => entryMatches(entry, b.title, (b as any).contentHash));
  if (!lib) return { ok: false, error: 'الكتاب ليس في مكتبتك' };
  const buf = await pdfStorage.getFile(lib.id);
  if (!buf || !buf.byteLength) return { ok: false, error: 'تعذّرت قراءة ملف الكتاب من جهازك' };
  if (buf.byteLength > CLUB_FILE_MAX_BYTES) return { ok: false, error: 'حجم الكتاب أكبر من 100 ميغابايت' };
  const file = new File([buf], `${(entry.title || 'book').replace(/[\\/:*?"<>|]+/g, ' ').trim()}.pdf`, { type: 'application/pdf' });
  const r = await uploadSmart(clubId, file, lib.contentHash);
  if (!r.ok || !r.url) return { ok: false, error: r.message || r.error };
  await challengeService.setClubBookFile(clubId, entry.key, { fileUrl: r.url, fileSize: buf.byteLength, hash: lib.contentHash });
  return { ok: true };
}
