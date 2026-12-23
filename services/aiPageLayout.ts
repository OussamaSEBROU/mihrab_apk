// بنية الصفحة قبل الترجمة: رأس الصفحة ورقمها [[R]] · العناوين [[H]] · الفقرات · الحواشي [[N]] (كتلة لكل سطر)
interface Item { str: string; x: number; y: number; w: number; h: number; rtl: boolean }
interface Line { items: Item[]; y: number; size: number; x0: number; x1: number; text: string; rtl: boolean; notes: string[] }

export const BLOCK_TAG = /^\s*\[\[(R|H|N)\]\]\s*/;
/** متن الصفحة فقط (لوصل السياق بين صفحتين دون الرأس والحواشي) */
export const bodyOnly = (t: string) => t.split('\n').filter(l => !/^\s*\[\[(R|N)\]\]/.test(l)).join('\n');

const joinItems = (items: Item[]) => items.reduce((s, it, i) => {
  if (!i) return it.str;
  const p = items[i - 1];
  const gap = it.rtl ? p.x - (it.x + it.w) : it.x - (p.x + p.w);
  return s + (gap > Math.min(p.h, it.h) * 0.15 ? ' ' : '') + it.str;
}, '').replace(/\s{2,}/g, ' ').trim();

/** أكثر قيمة تكراراً مرجّحة */
const mode = (pairs: [number, number][]) => {
  const m = new Map<number, number>();
  for (const [v, w] of pairs) m.set(v, (m.get(v) || 0) + w);
  return [...m.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 0;
};

function toLines(raw: any[]): Line[] {
  const groups: Item[][] = [];
  let cur: Item[] = [], y = 0, h = 0;
  for (const r of raw) {
    if (!r.str || !r.str.trim()) continue;
    const it: Item = { str: r.str, x: r.transform[4], y: r.transform[5], w: r.width || 0, h: Math.hypot(r.transform[2], r.transform[3]) || r.height || 10, rtl: r.dir === 'rtl' };
    if (cur.length && Math.abs(it.y - y) > Math.max(it.h, h) * 0.55) { groups.push(cur); cur = []; h = 0; }
    cur.push(it);
    if (it.h >= h) { h = it.h; y = it.y; }
  }
  if (cur.length) groups.push(cur);
  return groups.map(g => {
    const rtl = g.filter(i => i.rtl).length > g.length / 2;
    const items = [...g].sort((a, b) => rtl ? b.x - a.x : a.x - b.x);
    const big = items.reduce((a, b) => (b.h > a.h ? b : a));
    // سطر حواشٍ قد يحمل حاشيتين: كل رقم مرتفع صغير يبدأ حاشية جديدة
    const parts: Item[][] = [[]];
    for (const it of items) {
      if (/^\s*(\d{1,3}|\*)\s*$/.test(it.str) && it.h < big.h * 0.85 && it.y > big.y + big.h * 0.15 && parts[parts.length - 1].length) parts.push([]);
      parts[parts.length - 1].push(it);
    }
    return { items, y: big.y, size: Math.round(big.h * 2) / 2, x0: Math.min(...items.map(i => i.x)), x1: Math.max(...items.map(i => i.x + i.w)), text: joinItems(items), rtl, notes: parts.map(joinItems).filter(Boolean) };
  });
}

/** ضمّ سطرين، مع وصل الكلمة المقطوعة بشرطة */
const glue = (a: string, b: string) => (/\p{L}-$/u.test(a) && /^\p{Ll}/u.test(b) ? a.slice(0, -1) + b : `${a} ${b}`);

export function structurePage(rawItems: any[], view: number[]): string {
  const lines = toLines(rawItems);
  if (!lines.length) return '';
  const H = view[3] - view[1] || 1;
  const fromTop = (l: Line) => (view[3] - l.y) / H;
  const body = mode(lines.map(l => [l.size, l.text.length]));
  const byY = [...lines].sort((a, b) => b.y - a.y);

  // رأس الصفحة وتذييلها
  const running: Line[] = [];
  for (let i = 0; i < Math.min(2, byY.length); i++) {
    const l = byY[i], next = byY[i + 1];
    const numbered = /^(\d{1,4}|[ivxlc]{1,6})\b|\b(\d{1,4}|[ivxlc]{1,6})$/i.test(l.text);
    if (fromTop(l) < 0.12 && l.text.length < 110 && next && (numbered || l.y - next.y > body * 1.8 || l.size < body * 0.92)) running.push(l); else break;
  }
  const foot = byY[byY.length - 1];
  if (byY.length > 1 && fromTop(foot) > 0.88 && /^[\[\(\-–— ]*(\d{1,4}|[ivxlc]{1,6})[\]\)\-–— ]*$/i.test(foot.text)) running.push(foot);

  // الحواشي: أسطر أصغر من المتن متصلة في أسفل الصفحة
  const notes = new Set<Line>();
  for (let i = byY.length - 1; i >= 0; i--) {
    const l = byY[i];
    if (running.includes(l)) continue;
    if (l.size < body * 0.93 && fromTop(l) > 0.4) notes.add(l); else break;
  }

  const main = lines.filter(l => !running.includes(l) && !notes.has(l));
  const left = mode(main.map(l => [Math.round(l.x0), 1]));
  const right = Math.max(...main.map(l => l.x1), 0);
  const gaps = main.slice(1).map((l, i) => main[i].y - l.y).filter(g => g > 0).sort((a, b) => a - b);
  const step = gaps[Math.floor(gaps.length / 2)] || body * 1.3;

  const out: string[] = [];
  if (running.length) out.push(`[[R]] ${running.map(l => l.text).join(' · ')}`);
  let para = '', prev: Line | null = null;
  const flush = () => { if (para) out.push(para); para = ''; prev = null; };
  for (const l of main) {
    if (l.size > body * 1.12 && l.text.length < 140) {
      flush();
      const last = out.length - 1;
      out.push(`[[H]] ${l.text}`);
      if (last >= 0 && out[last].startsWith('[[H]]')) out.splice(last, 2, `${out[last]} ${l.text}`);
      continue;
    }
    const brk = prev && (
      (prev.y - l.y) > step * 1.6 || (prev.y - l.y) < 0 ||
      (!l.rtl && l.x0 > left + body * 0.8 && l.x0 < left + body * 6 && prev.x0 <= left + body * 6) ||
      (!l.rtl && prev.x1 < right - body * 3 && /[.!?:؟"”’)\]]\d{0,3}$/.test(prev.text))
    );
    if (brk) flush();
    para = para ? glue(para, l.text) : l.text;
    prev = l;
  }
  flush();

  const noteBlocks: string[] = [];
  for (const l of byY.filter(x => notes.has(x))) {
    l.notes.forEach(n => {
      if (/^(\d{1,3}|\*|†)(?=[\s.\)\p{L}])/u.test(n) || !noteBlocks.length) noteBlocks.push(n);
      else noteBlocks[noteBlocks.length - 1] = glue(noteBlocks[noteBlocks.length - 1], n);
    });
  }
  return [...out, ...noteBlocks.map(n => `[[N]] ${n}`)].join('\n').trim();
}
