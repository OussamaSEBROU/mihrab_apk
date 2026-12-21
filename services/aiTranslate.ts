// الترجمة الذكية السياقية: قائمة الانتظار + ترجمة صفحة واحدة عند الطلب. المفتاح لا يوجد هنا أبداً (يبقى في الخادم)
import { readingClubAuth } from './readingClubAuth';
import { pushNotice } from './joinInbox';
import { wakeServer } from './clubBookOffers';

export type AiStatus = 'none' | 'pending' | 'approved' | 'rejected' | 'later';
export interface AiState { status: AiStatus; limit?: number; remaining?: number; at: number }
export const AI_STATE_EVENT = 'mihrab:ai-state';
const STATE_KEY = 'mihrab_ai_state';
const PAGES_KEY = 'mihrab_ai_pages';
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
  const r = await call<{ status: AiStatus; limit?: number; remaining?: number }>('/ai/status');
  if (!r.ok || !r.data) return getAiState();
  const s = setAiState({ status: r.data.status, limit: r.data.limit, remaining: r.data.remaining });
  if (before !== 'approved' && s.status === 'approved') {
    pushNotice({ kind: 'accepted', title: 'تم تفعيل الترجمة الذكية', sub: 'ستجد أيقونة الترجمة داخل القارئ' });
  }
  return s;
}

/** طلب الانضمام لقائمة الانتظار (ينشئ هوية النادي تلقائياً إن لم تكن موجودة) */
export async function requestAiAccess(name: string, email: string, note: string): Promise<{ ok: boolean; error?: string }> {
  if (!readingClubAuth.isLoggedIn()) {
    const reg = await readingClubAuth.register(name.slice(0, 30), 0);
    if (!reg.success) return { ok: false, error: reg.error || 'REGISTER_FAILED' };
  }
  await wakeServer();
  const r = await call<{ status: AiStatus }>('/ai/request', { method: 'POST', body: JSON.stringify({ name, email, note }) });
  if (!r.ok) return { ok: false, error: r.error || (r.status === 0 ? 'NETWORK' : `HTTP ${r.status}`) };
  setAiState({ status: r.data?.status || 'pending' });
  return { ok: true };
}

// ── ذاكرة محلية للترجمات (صفحات شوهدت سابقاً بلا أي طلب) ──
type PageCache = { k: string; t: string }[];
const localKey = (bookKey: string, page: number, lang: string) => `${bookKey}|${page}|${lang}`;
export const peekTranslation = (bookKey: string, page: number, lang: string): string | null => {
  const k = localKey(bookKey, page, lang);
  return readJson<PageCache>(PAGES_KEY, []).find(e => e.k === k)?.t ?? null;
};
const storeTranslation = (bookKey: string, page: number, lang: string, text: string) => {
  const k = localKey(bookKey, page, lang);
  const list = readJson<PageCache>(PAGES_KEY, []).filter(e => e.k !== k);
  list.push({ k, t: text });
  writeJson(PAGES_KEY, list.slice(-150));
};

async function pageText(pdfDoc: any, page: number): Promise<string> {
  try {
    const p = await pdfDoc.getPage(page + 1);
    const tc = await p.getTextContent();
    let out = '';
    for (const it of tc.items as any[]) out += (it.str || '') + (it.hasEOL ? '\n' : ' ');
    return out.replace(/[ \t]+\n/g, '\n').replace(/[ \t]{2,}/g, ' ').trim();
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

export interface TranslateResult { ok: boolean; text?: string; empty?: boolean; cached?: boolean; remaining?: number; error?: 'BUSY' | 'USER_QUOTA' | 'NOT_APPROVED' | 'NOT_CONFIGURED' | 'NETWORK' | 'FAILED'; retryAfterSec?: number }
const inflight = new Map<string, Promise<TranslateResult>>();

export function translatePage(opts: {
  book: { id: string; title: string; author?: string; contentHash?: string };
  page: number; totalPages: number; lang: string; pdfDoc: any; pageImageUrl?: string;
}): Promise<TranslateResult> {
  const { book, page, totalPages, lang, pdfDoc, pageImageUrl } = opts;
  const bookKey = book.contentHash || String(book.id);
  const k = localKey(bookKey, page, lang);
  const local = peekTranslation(bookKey, page, lang);
  if (local) return Promise.resolve({ ok: true, text: local, cached: true, remaining: getAiState().remaining });
  const running = inflight.get(k);
  if (running) return running;

  const job = (async (): Promise<TranslateResult> => {
    let text = pdfDoc ? await pageText(pdfDoc, page) : '';
    let image = '';
    if (text.length < 40) {
      text = '';
      try { if (pageImageUrl) image = await pageImage(pageImageUrl); } catch { /* noop */ }
      if (!image) return { ok: true, empty: true };
    }
    await wakeServer();
    const prevTail = peekTranslation(bookKey, page - 1, lang)?.slice(-500) || '';
    const r = await call<{ text: string; empty?: boolean; cached?: boolean; remaining?: number; retryAfterSec?: number }>('/ai/translate', {
      method: 'POST',
      body: JSON.stringify({ bookKey, title: book.title, author: book.author, page, totalPages, lang, text, image, prevTail }),
    }, 90000);
    if (r.ok && r.data) {
      if (typeof r.data.remaining === 'number') setAiState({ remaining: r.data.remaining });
      if (r.data.text) storeTranslation(bookKey, page, lang, r.data.text);
      return { ok: true, text: r.data.text, empty: r.data.empty || !r.data.text, cached: r.data.cached, remaining: r.data.remaining };
    }
    if (r.status === 403) { refreshAiStatus(); return { ok: false, error: 'NOT_APPROVED' }; }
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
