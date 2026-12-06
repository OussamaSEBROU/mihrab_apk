// QR الدعوة: توليد صورة PNG من رابط الدعوة (للمالك) وقراءة الرابط من صورة QR مرفوعة (للمنضم)
import { Filesystem, Directory } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';

/** يولّد QR كـ dataURL (PNG) من النص */
export async function makeQrDataUrl(text: string): Promise<string> {
  const mod: any = await import('qrcode');
  const QR = mod.default || mod;
  return QR.toDataURL(text, { errorCorrectionLevel: 'M', margin: 2, width: 640, color: { dark: '#000000', light: '#ffffff' } });
}

/** يحفظ صورة QR في المستندات ثم يفتح المشاركة (أو ينزّلها في المتصفح) */
export async function saveAndShareQr(link: string, filename = 'mihrab-invite-qr.png'): Promise<void> {
  const dataUrl = await makeQrDataUrl(link);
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
export async function decodeQrFromFile(file: File): Promise<string | null> {
  const mod: any = await import('jsqr');
  const jsQR = mod.default || mod;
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
