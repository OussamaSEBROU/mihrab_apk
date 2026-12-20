// QR الدعوة: توليد صورة PNG من رابط الدعوة (للمالك) وقراءة الرابط من صورة QR مرفوعة (للمنضم)
import { Filesystem, Directory } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';

/** يولّد QR كـ dataURL (PNG) من النص */
export async function makeQrDataUrl(text: string): Promise<string> {
  const mod: any = await import('qrcode');
  const QR = mod.default || mod;
  return QR.toDataURL(text, { errorCorrectionLevel: 'M', margin: 2, width: 640, color: { dark: '#000000', light: '#ffffff' } });
}

/** بطاقة QR بهوية المحراب: خلفية سوداء، خط أحمر، عنوان، والرمز على لوح أبيض (التباين الكامل يضمن سهولة المسح) */
export type QrKind = 'club' | 'competition';
export async function makeBrandedQrDataUrl(link: string, title: string, subtitle?: string, kind: QrKind = 'competition'): Promise<string> {
  const qr = await makeQrDataUrl(link);
  const img: HTMLImageElement = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('qr')); i.src = qr; });
  const W = 720, H = 960;
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d')!;
  const family = (typeof getComputedStyle === 'function' ? getComputedStyle(document.body).fontFamily : '') || 'sans-serif';
  g.fillStyle = '#000a00'; g.fillRect(0, 0, W, H);
  g.fillStyle = '#dc2626'; g.fillRect(0, 0, W, 8);
  g.direction = 'rtl'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillStyle = '#ef4444'; g.font = `900 34px ${family}`;
  g.fillText('المحراب', W / 2, 70);
  const fit = (text: string, size: number, weight: number, maxW: number) => {
    let sz = size;
    g.font = `${weight} ${sz}px ${family}`;
    while (g.measureText(text).width > maxW && sz > 18) { sz -= 2; g.font = `${weight} ${sz}px ${family}`; }
  };
  g.fillStyle = '#ffffff'; fit(title, 38, 900, W - 80);
  g.fillText(title, W / 2, 140);
  if (subtitle) { g.fillStyle = 'rgba(255,255,255,0.5)'; fit(subtitle, 26, 700, W - 80); g.fillText(subtitle, W / 2, 190); }
  const box = 480, bx = (W - box) / 2, by = 240;
  g.fillStyle = '#ffffff';
  g.beginPath(); (g as any).roundRect ? (g as any).roundRect(bx - 24, by - 24, box + 48, box + 48, 28) : g.rect(bx - 24, by - 24, box + 48, box + 48); g.fill();
  g.drawImage(img, bx, by, box, box);
  const cap = kind === 'club' ? 'ارفع هذه الصورة في المحراب للانضمام إلى النادي' : 'ارفع هذه الصورة في المحراب للانضمام إلى المنافسة';
  g.fillStyle = 'rgba(255,255,255,0.75)'; fit(cap, 26, 700, W - 80);
  g.fillText(cap, W / 2, by + box + 90);
  g.fillStyle = 'rgba(255,255,255,0.35)'; g.font = `700 22px ${family}`;
  g.fillText('زر «رفع QR» في نافذة الانضمام', W / 2, by + box + 135);
  return c.toDataURL('image/png');
}

/** يحفظ صورة QR في المستندات ثم يفتح المشاركة (أو ينزّلها في المتصفح) */
export async function saveAndShareQr(link: string, title = 'المحراب', subtitle?: string, kind: QrKind = 'competition', filename = 'mihrab-invite-qr.png'): Promise<void> {
  const dataUrl = await makeBrandedQrDataUrl(link, title, subtitle, kind);
  const b64 = dataUrl.split(',')[1];
  try {
    const written = await Filesystem.writeFile({ path: filename, data: b64, directory: Directory.Documents, recursive: true });
    await Share.share({ title: filename, url: written.uri, dialogTitle: filename });
  } catch {
    // احتياطي للمتصفح
    const a = document.createElement('a');
    a.href = dataUrl; a.download = filename;
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
  }
}

/** يقرأ رابط/رمز الدعوة من ملف صورة QR. يعيد null إن لم يُعثر على QR */
let _jsqrP: Promise<any> | null = null;
/** تحميل مكتبة القراءة مسبقاً (مع إعادة المحاولة): أول استدعاء كان يفشل أحياناً أثناء تحميل الوحدة */
export function preloadQrReader(): Promise<any> {
  if (!_jsqrP) {
    _jsqrP = (async () => {
      let lastErr: unknown;
      for (let i = 0; i < 3; i++) {
        try { const mod: any = await import('jsqr'); return mod.default || mod; }
        catch (e) { lastErr = e; await new Promise(r => setTimeout(r, 400 * (i + 1))); }
      }
      throw lastErr;
    })().catch(e => { _jsqrP = null; throw e; });
  }
  return _jsqrP;
}

export async function decodeQrFromFile(file: File): Promise<string | null> {
  try { return await decodeOnce(file); }
  catch { await new Promise(r => setTimeout(r, 300)); return decodeOnce(file); }   // محاولة ثانية تلقائية
}

async function decodeOnce(file: File): Promise<string | null> {
  const jsQR = await preloadQrReader();
  const url = URL.createObjectURL(file);
  try {
    const img: HTMLImageElement = await new Promise((res, rej) => {
      const i = new Image();
      i.onload = () => res(i);
      i.onerror = () => rej(new Error('image'));
      i.src = url;
    });
    for (const maxSide of [1024, 1600, 600]) {
      const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
      const w = Math.max(1, Math.round(img.width * scale));
      const h = Math.max(1, Math.round(img.height * scale));
      const canvas = document.createElement('canvas');
      canvas.width = w; canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) return null;
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h);
      ctx.drawImage(img, 0, 0, w, h);
      const data = ctx.getImageData(0, 0, w, h);
      const r = jsQR(data.data, w, h, { inversionAttempts: 'attemptBoth' });
      if (r?.data) return String(r.data).trim();
    }
    return null;
  } finally {
    URL.revokeObjectURL(url);
  }
}
