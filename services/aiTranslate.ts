// الترجمة السياقية بالذكاء الاصطناعي: قائمة الانتظار + ترجمة صفحة واحدة عند الطلب. المفتاح لا يوجد هنا أبداً (يبقى في الخادم)
import { readingClubAuth } from './readingClubAuth';
import { pushNotice } from './joinInbox';
import { wakeServer } from './clubBookOffers';
import { structurePage, bodyOnly, BLOCK_TAG } from './aiPageLayout';

export type AiStatus = 'none' | 'pending' | 'approved' | 'rejected' | 'later' | 'suspended';
export interface AiState { status: AiStatus; limit?: number; remaining?: number; until?: string | null; reason?: string; at: number }
export interface AiMark { tgt: string; src: string }

/** لغات الترجمة (اسمها بلغتها الأصلية) */
export const AI_LANGS: { code: string; name: string; rtl?: boolean }[] = [
  { code: 'ar', name: 'العربية', rtl: true }, { code: 'en', name: 'English' }, { code: 'fr', name: 'Français' },
  { code: 'es', name: 'Español' }, { code: 'de', name: 'Deutsch' }, { code: 'it', name: 'Italiano' },
  { code: 'pt', name: 'Português' }, { code: 'ru', name: 'Русский' }, { code: 'tr', name: 'Türkçe' },
  { code: 'fa', name: 'فارسی', rtl: true }, { code: 'ur', name: 'اردو', rtl: true }, { code: 'zh', name: '中文' },
  { code: 'ja', name: '日本語' }, { code: 'id', name: 'Indonesia' },
];
const LANG_KEY = 'mihrab_ai_target';
export const getTargetLang = (): string | null => { try { const v = localStorage.getItem(LANG_KEY); return v && AI_LANGS.some(l => l.code === v) ? v : null; } catch { return null; } };
export const setTargetLang = (c: string) => { try { localStorage.setItem(LANG_KEY, c); } catch { /* noop */ } };
export const AI_STATE_EVENT = 'mihrab:ai-state';
const STATE_KEY = 'mihrab_ai_state';
const PAGES_KEY = 'mihrab_ai_pages_v3';   // v3: تجاهل ما حُفظ محلياً بلغته الأصلية
const TIP_KEY = 'mihrab_ai_tip_seen';

const readJson = <T,>(k: string, d: T): T => { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } };
const writeJson = (k: string, v: unknown) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* noop */ } };

export const getAiState = (): AiState => readJson<AiState>(STATE_KEY, { status: 'none', at: 0 });
const setAiState = (s: Partial<AiState>) => {
  const next = { ...getAiState(), ...s, at: Date.now() };
  writeJson(STATE_KEY, next);
  try { window.dispatchEvent(new CustomEvent(AI_STATE_EVENT, { detail: next })); } catch { /* noop */ }
  return next;
};
export const aiTipSeen = () => { try { return !!localStorage.getItem(TIP_KEY); } catch { return true; } };
export const markAiTipSeen = () => { try { localStorage.setItem(TIP_KEY, '1'); } catch { /* noop */ } };

async function call<T = any>(path: string, init?: RequestInit, timeoutMs = 60000): Promise<{ ok: boolean; status: number; data?: T; error?: string }> {
  const token = readingClubAuth.getToken();
  const c = new AbortController();
  const t = setTimeout(() => c.abort(), timeoutMs);
  try {
    const r = await fetch(`${readingClubAuth.API_BASE}${path}`, {
      ...init, signal: c.signal,
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    });
    let data: any = null;
    try { data = await r.json(); } catch { /* noop */ }
    return { ok: r.ok, status: r.status, data, error: data?.error };
  } catch { return { ok: false, status: 0, error: 'NETWORK' }; }
  finally { clearTimeout(t); }
}

/** يتحقق من حالتي ويُحدّث الحصّة المتبقية؛ يُنبّه عند القبول */
export async function refreshAiStatus(): Promise<AiState> {
  if (!readingClubAuth.isLoggedIn()) return getAiState();
  const before = getAiState().status;
  const r = await call<{ status: AiStatus; limit?: number; remaining?: number; until?: string | null; reason?: string }>('/ai/status');
  if (!r.ok || !r.data) return getAiState();
  const s = setAiState({ status: r.data.status, limit: r.data.limit, remaining: r.data.remaining, until: r.data.until ?? null, reason: r.data.reason || '' });
  if (before !== 'approved' && s.status === 'approved') {
    pushNotice({ kind: 'accepted', title: 'تم تفعيل الترجمة السياقية', sub: 'ستجد أيقونة الترجمة داخل القارئ' });
  } else if (before === 'approved' && s.status === 'suspended') {
    pushNotice({ kind: 'accepted', title: 'أُوقفت الترجمة السياقية مؤقتاً', sub: 'التفاصيل في قائمة الترجمة' });
  }
  return s;
}

let _cfg: { verify: boolean; userDaily?: number } | null = null;
/** هل يتطلب الخادم تأكيد البريد برمز؟ (حسب إعداد البريد في الخادم) */
export async function getAiConfig(): Promise<{ verify: boolean; userDaily?: number }> {
  if (_cfg) return _cfg;
  await wakeServer();
  const r = await call<{ verify: boolean; userDaily?: number }>('/ai/config');
  if (r.ok && r.data) _cfg = r.data;
  return _cfg || { verify: false };
}

async function ensureIdentity(name: string): Promise<{ ok: boolean; error?: string }> {
  if (readingClubAuth.isLoggedIn()) return { ok: true };
  const reg = await readingClubAuth.register(name.slice(0, 30), 0);
  return reg.success ? { ok: true } : { ok: false, error: reg.error || 'REGISTER_FAILED' };
}

/** يرسل رمز تأكيد إلى البريد (إن كان الخادم يتطلبه) */
export async function sendEmailCode(name: string, email: string): Promise<{ ok: boolean; verify?: boolean; error?: string; retryAfterSec?: number }> {
  const id = await ensureIdentity(name); if (!id.ok) return { ok: false, error: id.error };
  const r = await call<{ verify: boolean; retryAfterSec?: number }>('/ai/verify-email', { method: 'POST', body: JSON.stringify({ name, email }) });
  if (r.ok) return { ok: true, verify: !!r.data?.verify };
  return { ok: false, error: r.error || (r.status === 0 ? 'NETWORK' : `HTTP ${r.status}`), retryAfterSec: r.data?.retryAfterSec };
}

/** طلب الانضمام لقائمة الانتظار (ينشئ هوية النادي تلقائياً إن لم تكن موجودة) */
export async function requestAiAccess(name: string, email: string, note: string, code = ''): Promise<{ ok: boolean; error?: string }> {
  const id = await ensureIdentity(name); if (!id.ok) return { ok: false, error: id.error };
  await wakeServer();
  const r = await call<{ status: AiStatus }>('/ai/request', { method: 'POST', body: JSON.stringify({ name, email, note, code }) });
  if (!r.ok) return { ok: false, error: r.error || (r.status === 0 ? 'NETWORK' : `HTTP ${r.status}`) };
  setAiState({ status: r.data?.status || 'pending' });
  return { ok: true };
}

// ── ذاكرة محلية للترجمات (صفحات شوهدت سابقاً بلا أي طلب) ──
type PageCache = { k: string; t: string; m?: AiMark[] }[];
const localKey = (bookKey: string, page: number, lang: string) => `${bookKey}|${page}|${lang}`;
export const peekTranslationFull = (bookKey: string, page: number, lang: string): { t: string; m: AiMark[] } | null => {
  const k = localKey(bookKey, page, lang);
  const e = readJson<PageCache>(PAGES_KEY, []).find(x => x.k === k);
  return e ? { t: e.t, m: e.m || [] } : null;
};
export const peekTranslation = (bookKey: string, page: number, lang: string): string | null => peekTranslationFull(bookKey, page, lang)?.t ?? null;
const storeTranslation = (bookKey: string, page: number, lang: string, text: string, marks: AiMark[]) => {
  const k = localKey(bookKey, page, lang);
  const list = readJson<PageCache>(PAGES_KEY, []).filter(e => e.k !== k);
  list.push({ k, t: text, m: marks });
  writeJson(PAGES_KEY, list.slice(-150));
};

async function pageText(pdfDoc: any, page: number): Promise<string> {
  try {
    const p = await pdfDoc.getPage(page + 1);
    const tc = await p.getTextContent();
    return structurePage(tc.items as any[], p.view);
  } catch { return ''; }
}

async function pageImage(dataUrl: string): Promise<string> {
  const img = new Image();
  await new Promise<void>((res, rej) => { img.onload = () => res(); img.onerror = () => rej(new Error('img')); img.src = dataUrl; });
  const max = 1400;
  const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
  const w = Math.max(1, Math.round(img.naturalWidth * k)), h = Math.max(1, Math.round(img.naturalHeight * k));
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
  const ctx = cv.getContext('2d'); if (!ctx) throw new Error('ctx');
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h); ctx.drawImage(img, 0, 0, w, h);
  return cv.toDataURL('image/jpeg', 0.72).split(',')[1] || '';
}

export interface TranslateResult { ok: boolean; text?: string; marks?: AiMark[]; empty?: boolean; cached?: boolean; remaining?: number; error?: 'BUSY' | 'USER_QUOTA' | 'NOT_APPROVED' | 'SUSPENDED' | 'NOT_CONFIGURED' | 'NETWORK' | 'FAILED'; retryAfterSec?: number; until?: string | null; reason?: string }
const inflight = new Map<string, Promise<TranslateResult>>();

export function translatePage(opts: {
  book: { id: string; title: string; author?: string; contentHash?: string };
  page: number; totalPages: number; lang: string; pdfDoc: any; pageImageUrl?: string;
}): Promise<TranslateResult> {
  const { book, page, totalPages, lang, pdfDoc, pageImageUrl } = opts;
  const bookKey = book.contentHash || String(book.id);
  const k = localKey(bookKey, page, lang);
  const local = peekTranslationFull(bookKey, page, lang);
  if (local) return Promise.resolve({ ok: true, text: local.t, marks: local.m, cached: true, remaining: getAiState().remaining });
  const running = inflight.get(k);
  if (running) return running;

  const job = (async (): Promise<TranslateResult> => {
    let text = pdfDoc ? await pageText(pdfDoc, page) : '';
    let image = '';
    if (text.replace(new RegExp(BLOCK_TAG.source, 'gm'), '').length < 40) {
      text = '';
      try { if (pageImageUrl) image = await pageImage(pageImageUrl); } catch { /* noop */ }
      if (!image) return { ok: true, empty: true };
    }
    await wakeServer();
    const prevTail = bodyOnly(peekTranslation(bookKey, page - 1, lang) || '').slice(-500);
    const r = await call<{ text: string; marks?: AiMark[]; empty?: boolean; cached?: boolean; remaining?: number; retryAfterSec?: number; until?: string | null; reason?: string }>('/ai/translate', {
      method: 'POST',
      body: JSON.stringify({ bookKey, title: book.title, author: book.author, page, totalPages, lang, text, image, prevTail, fmt: 2 }),
    }, 90000);
    if (r.ok && r.data) {
      if (typeof r.data.remaining === 'number') setAiState({ remaining: r.data.remaining });
      if (r.data.text) storeTranslation(bookKey, page, lang, r.data.text, r.data.marks || []);
      return { ok: true, text: r.data.text, marks: r.data.marks || [], empty: r.data.empty || !r.data.text, cached: r.data.cached, remaining: r.data.remaining };
    }
    if (r.status === 403) {
      refreshAiStatus();
      if (r.error === 'SUSPENDED') return { ok: false, error: 'SUSPENDED', until: r.data?.until, reason: r.data?.reason };
      return { ok: false, error: 'NOT_APPROVED' };
    }
    if (r.status === 429) {
      if (r.error === 'USER_QUOTA') { setAiState({ remaining: 0 }); return { ok: false, error: 'USER_QUOTA' }; }
      return { ok: false, error: 'BUSY', retryAfterSec: r.data?.retryAfterSec || 120 };
    }
    if (r.status === 503) return { ok: false, error: 'NOT_CONFIGURED' };
    return { ok: false, error: r.status === 0 ? 'NETWORK' : 'FAILED' };
  })().finally(() => inflight.delete(k));
  inflight.set(k, job);
  return job;
}
