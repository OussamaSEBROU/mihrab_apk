// إبراز ما حدّده القارئ (تسطير/تظليل/إطار) داخل الترجمة: نستخرج النص الأصلي تحت التحديد ثم يحدد الخادم مقابله في الترجمة
import { readingClubAuth } from './readingClubAuth';
import type { Annotation } from '../types';

export interface UserMark { tgt: string; color: string }
const CACHE_KEY = 'mihrab_ai_emphasis';
const inflight = new Map<string, Promise<UserMark[]>>();

/** التحديدات النصية فقط (الملاحظة النقطية لا تغطي نصاً) */
export const emphasisAnnos = (list: Annotation[]) => list.filter(a => a.type !== 'note' && (a.width || 0) > 0.5).slice(0, 8);
export const emphasisSignature = (list: Annotation[]) => emphasisAnnos(list).map(a => [a.type, a.x.toFixed(1), a.y.toFixed(1), (a.width || 0).toFixed(1), (a.height || 0).toFixed(1), a.color].join(':')).join(';');

const loadImage = (src: string) => new Promise<HTMLImageElement>((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('img')); i.src = src; });

interface Box { x0: number; y0: number; x1: number; y1: number }   // كسور من صورة الصفحة (0..1)

/** إحداثيات التحديد منسوبة للإطار؛ الصورة داخله object-contain فنزيل الهوامش */
function toImageBox(a: Annotation, fw: number, fh: number, iw: number, ih: number): Box {
  const s = Math.min(fw / iw, fh / ih), dw = iw * s, dh = ih * s, ox = (fw - dw) / 2, oy = (fh - dh) / 2;
  const cl = (v: number) => Math.max(0, Math.min(1, v));
  return {
    x0: cl((a.x / 100 * fw - ox) / dw), x1: cl(((a.x + (a.width || 0)) / 100 * fw - ox) / dw),
    y0: cl((a.y / 100 * fh - oy) / dh), y1: cl(((a.y + (a.height || 0)) / 100 * fh - oy) / dh),
  };
}

function textUnder(items: any[], viewport: any, box: Box, underline: boolean): string {
  const X0 = box.x0 * viewport.width, X1 = box.x1 * viewport.width, Y0 = box.y0 * viewport.height, Y1 = box.y1 * viewport.height;
  let hits = items.filter(it => it.str && it.str.trim()).map(it => {
    const [x, base] = viewport.convertToViewportPoint(it.transform[4], it.transform[5]);
    const h = Math.hypot(it.transform[2], it.transform[3]) || it.height || 10;
    return { it, x, base, h, w: it.width || 0 };
  }).filter(r => r.w > 0 && r.x < X1 && r.x + r.w > X0 && (underline
    ? r.base > Y0 - r.h * 1.1 && r.base < Y0 + r.h * 0.6                        // السطر الواقع فوق الخط مباشرة
    : r.base - r.h * 0.35 > Y0 - r.h * 0.2 && r.base - r.h * 0.35 < Y1 + r.h * 0.2));
  if (underline && hits.length) {
    const best = hits.reduce((a, b) => Math.abs(a.base - (Y0 - a.h * 0.15)) <= Math.abs(b.base - (Y0 - b.h * 0.15)) ? a : b);
    hits = hits.filter(r => Math.abs(r.base - best.base) < best.h * 0.4);
  }
  hits.sort((a, b) => Math.abs(a.base - b.base) < a.h * 0.4 ? a.x - b.x : a.base - b.base);
  return hits.map(({ it, x, w }) => {
    const str: string = it.str;
    let a = (X0 - x) / w * str.length, b = (X1 - x) / w * str.length;
    if (it.dir === 'rtl') [a, b] = [str.length - b, str.length - a];
    // الكلمة تدخل إن كان منتصفها داخل التحديد
    return [...str.matchAll(/\S+/g)].filter(m => { const mid = (m.index || 0) + m[0].length / 2; return mid >= a && mid <= b; }).map(m => m[0]).join(' ');
  }).filter(Boolean).join(' ').trim();
}

function crop(img: HTMLImageElement, box: Box, underline: boolean): string {
  const y0 = underline ? Math.max(0, box.y0 - 0.032) : box.y0;
  const y1 = underline ? Math.min(1, box.y0 + 0.006) : box.y1;
  const sx = box.x0 * img.naturalWidth, sy = y0 * img.naturalHeight;
  const sw = Math.max(1, (box.x1 - box.x0) * img.naturalWidth), sh = Math.max(1, (y1 - y0) * img.naturalHeight);
  const k = Math.min(1, 900 / Math.max(sw, sh));
  const cv = document.createElement('canvas'); cv.width = Math.max(1, Math.round(sw * k)); cv.height = Math.max(1, Math.round(sh * k));
  const ctx = cv.getContext('2d'); if (!ctx) return '';
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, cv.width, cv.height);
  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, cv.width, cv.height);
  return cv.toDataURL('image/jpeg', 0.75).split(',')[1] || '';
}

export function locateEmphasis(opts: {
  bookKey: string; page: number; lang: string; translation: string; annos: Annotation[];
  pdfDoc: any; pageImageUrl?: string; frame: { w: number; h: number };
}): Promise<UserMark[]> {
  const { bookKey, page, lang, translation, pdfDoc, pageImageUrl, frame } = opts;
  const annos = emphasisAnnos(opts.annos);
  if (!annos.length || !pageImageUrl || !frame.w || !frame.h) return Promise.resolve([]);
  const key = `${bookKey}|${page}|${lang}|${translation.length}|${emphasisSignature(annos)}`;
  let cache: { k: string; m: UserMark[] }[] = [];
  try { cache = JSON.parse(localStorage.getItem(CACHE_KEY) || '[]'); } catch { /* noop */ }
  const hit = cache.find(c => c.k === key);
  if (hit) return Promise.resolve(hit.m);
  const running = inflight.get(key);
  if (running) return running;

  const job = (async (): Promise<UserMark[]> => {
    const img = await loadImage(pageImageUrl);
    let items: any[] = [], viewport: any = null;
    try {
      const p = await pdfDoc.getPage(page + 1);
      viewport = p.getViewport({ scale: 1 });
      items = (await p.getTextContent()).items as any[];
    } catch { /* صفحة ممسوحة أو بلا طبقة نص */ }
    const sources: { text?: string; image?: string }[] = [], colors: string[] = [];
    for (const a of annos) {
      const box = toImageBox(a, frame.w, frame.h, img.naturalWidth, img.naturalHeight);
      const underline = a.type === 'underline';
      const text = viewport ? textUnder(items, viewport, box, underline) : '';
      const src = text.length >= 2 ? { text: text.slice(0, 500) } : { image: crop(img, box, underline) };
      if (src.text || src.image) { sources.push(src); colors.push(a.color); }
    }
    if (!sources.length) return [];
    const token = readingClubAuth.getToken();
    const c = new AbortController(); const t = setTimeout(() => c.abort(), 60000);
    try {
      const r = await fetch(`${readingClubAuth.API_BASE}/ai/locate`, {
        method: 'POST', signal: c.signal,
        headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: JSON.stringify({ lang, translation, sources }),
      });
      if (!r.ok) return [];
      const data: { items?: { i: number; tgt: string }[] } = await r.json();
      const marks = (data.items || []).filter(x => x.tgt && colors[x.i]).map(x => ({ tgt: x.tgt, color: colors[x.i] }));
      try { localStorage.setItem(CACHE_KEY, JSON.stringify([...cache, { k: key, m: marks }].slice(-60))); } catch { /* noop */ }
      return marks;
    } finally { clearTimeout(t); }
  })().catch(() => [] as UserMark[]).finally(() => inflight.delete(key));
  inflight.set(key, job);
  return job;
}
