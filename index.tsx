
import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { NotificationProvider } from './components/NotificationProvider';

// حدّ أخطاء عام: أي استثناء أثناء الرسم كان يُسقط الواجهة كلها (شاشة سوداء بلا تفسير).
// الآن تظهر رسالة الخطأ نفسها مع زر إعادة المحاولة، ويُحفظ آخر خطأ في localStorage لتشخيصه.
class RootBoundary extends React.Component<{ children: React.ReactNode }, { err: any }> {
  state = { err: null as any };
  static getDerivedStateFromError(err: any) { return { err }; }
  componentDidCatch(err: any, info: any) {
    try { localStorage.setItem('mihrab_last_crash', JSON.stringify({ at: Date.now(), msg: String(err?.message || err), stack: String(err?.stack || '').slice(0, 1500), comp: String(info?.componentStack || '').slice(0, 800) })); } catch { /* noop */ }
    console.error('Root crash', err);
  }
  render() {
    const err = (this as any).state.err;
    if (!err) return (this as any).props.children;
    return (
      <div dir="rtl" style={{ minHeight: '100vh', background: '#000a00', color: '#fff', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: 24, gap: 12, textAlign: 'center' }}>
        <div style={{ fontWeight: 900, fontSize: 14 }}>حدث خطأ غير متوقع في المحراب</div>
        <div dir="ltr" style={{ fontSize: 10, opacity: 0.6, maxWidth: 320, wordBreak: 'break-word' }}>{String(err?.message || err).slice(0, 300)}</div>
        <button onClick={() => location.reload()} style={{ padding: '10px 24px', borderRadius: 12, background: '#dc2626', color: '#fff', fontWeight: 900, fontSize: 12, border: 'none' }}>إعادة المحاولة</button>
      </div>
    );
  }
}

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error("Could not find root element to mount to");
}

const root = ReactDOM.createRoot(rootElement);
root.render(
  <React.StrictMode>
    <RootBoundary>
      <NotificationProvider>
        <App />
      </NotificationProvider>
    </RootBoundary>
  </React.StrictMode>
);
